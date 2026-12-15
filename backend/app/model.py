"""Hosted inference through LangChain with ordered fallbacks.

Order: the learner's own key (BYOK) when given, otherwise the server's providers:
Hugging Face (primary) -> Google Gemini -> OpenRouter. Every provider exposes an
OpenAI-compatible chat-completions endpoint, so one LangChain ChatOpenAI integration
serves all of them; only the base URL, key and model differ. A provider without a key
is skipped. If no provider answers, NoModelAvailable is raised and the learner keeps
the local editor and Python runner.

Server keys are read from the backend environment (loaded from the ignored .env).
A learner's own key arrives with their session, lives only in process memory for that
session and is never logged, stored, returned to clients or sent to the Python guest.
"""
import json
import logging
import os
from contextvars import ContextVar
from dataclasses import dataclass, field

import httpx
import openai
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda
from langchain_openai import ChatOpenAI
from pydantic import SecretStr

from . import config
from .prompts import POLICY

ROUTER = "https://router.huggingface.co/v1"
GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai/"
OPENROUTER = "https://openrouter.ai/api/v1"
NO_MODEL = ("No AI model is available right now. You can still write, edit and run "
            "your own Python code in the editor, or add your own API key in Settings.")
NO_VISION = ("No available AI model can read images right now. Paste the problem text instead, "
             "or add your own Gemini or OpenRouter key in Settings.")
log = logging.getLogger("uvicorn.error")

PROMPT = ChatPromptTemplate.from_messages([
    ("system", "{policy}\n{instruction}"),
    ("human", "{data}"),
])
# The same turn with a learner's screenshot attached (a JPEG data URL made in the panel).
VISION_PROMPT = ChatPromptTemplate.from_messages([
    ("system", "{policy}\n{instruction}"),
    ("human", [{"type": "text", "text": "{data}"}, {"type": "image_url", "image_url": {"url": "{image}"}}]),
])

# Failures that move on to the next provider: HTTP errors (401/402/403/404/429/5xx),
# connection failures and timeouts. A malformed reply is handled by the agent instead.
SWITCH = (openai.APIError, httpx.HTTPError, TimeoutError)

# Per-turn routing, set by the route handler for the task that runs one agent turn.
# CREDENTIALS: the learner's own key {"provider","key","model"} or None.
# SERVER_KEYS: whether the server's own provider keys may answer this turn.
CREDENTIALS: ContextVar[dict | None] = ContextVar("codepilot_credentials", default=None)
SERVER_KEYS: ContextVar[bool] = ContextVar("codepilot_server_keys", default=True)


class NoModelAvailable(RuntimeError):
    def __init__(self, message: str = NO_MODEL, status: int | None = None):
        super().__init__(message)
        self.status_code = status


@dataclass(frozen=True)
class Provider:
    name: str
    base_url: str
    key_env: str
    model: str
    secret: str = field(default="", repr=False, compare=False)
    vision: bool = True

    def key(self) -> str:
        return self.secret or os.getenv(self.key_env, "").strip()


def hf_model_id() -> str:
    return config.MODEL if config.PROVIDER == "auto" else f"{config.MODEL}:{config.PROVIDER}"


# Providers a learner may bring a key for: name -> (base URL, default model, reads images).
# Gemini models read images; openrouter/free routes to a free model that supports the
# request; the configured Hugging Face model (Qwen3 instruct) is text-only.
BYOK = {
    "gemini": (GEMINI, lambda: config.GEMINI_MODEL, True),
    "openrouter": (OPENROUTER, lambda: config.OPENROUTER_MODEL, True),
    "huggingface": (ROUTER, hf_model_id, False),
}


def providers() -> list[Provider]:
    return [
        Provider("huggingface", ROUTER, "HF_TOKEN", hf_model_id(), vision=False),
        Provider("gemini", GEMINI, "GEMINI_API_KEY", config.GEMINI_MODEL),
        Provider("openrouter", OPENROUTER, "OPENROUTER_API_KEY", config.OPENROUTER_MODEL),
    ]


def server_configured() -> list[Provider]:
    return [p for p in providers() if p.key()]


def learner_provider(credentials: dict | None) -> Provider | None:
    if not credentials or credentials.get("provider") not in BYOK or not credentials.get("key"):
        return None
    base, default_model, vision = BYOK[credentials["provider"]]
    # A learner who names their own model chose it knowingly; let it try images too.
    return Provider("byok-" + credentials["provider"], base, "", credentials.get("model") or default_model(),
                    secret=credentials["key"], vision=vision or bool(credentials.get("model")))


def configured() -> list[Provider]:
    """Providers for the current turn, in the order they are tried."""
    own = learner_provider(CREDENTIALS.get())
    if own:
        return [own]
    return server_configured() if SERVER_KEYS.get() else []


def chat_model(provider: Provider, streaming: bool) -> ChatOpenAI:
    extra = {"default_headers": {"X-Title": "CodePilot"}} if provider.base_url == OPENROUTER else {}
    return ChatOpenAI(
        model=provider.model, base_url=provider.base_url, api_key=SecretStr(provider.key()),
        temperature=0.3, max_tokens=8192, timeout=45, max_retries=0,
        streaming=streaming, stream_usage=False, use_responses_api=False, **extra,
    )


def prompt_values(instruction: str, data: dict) -> dict:
    data = dict(data)
    image = data.pop("image", "")
    if image:
        data["image_attached"] = True
    values = {"policy": POLICY, "instruction": instruction, "data": json.dumps(data, ensure_ascii=False)}
    if image:
        values["image"] = image
    return values


def template(values: dict) -> ChatPromptTemplate:
    return VISION_PROMPT if "image" in values else PROMPT


def candidates(values: dict) -> list[Provider]:
    """Providers for this turn; a turn with an image only goes to providers that read images."""
    chain = configured()
    if "image" not in values:
        return chain
    usable = [p for p in chain if p.vision]
    if chain and not usable:
        raise NoModelAvailable(NO_VISION)
    return usable


def text_of(message) -> str:
    content = message.content
    if isinstance(content, str):
        return content
    return "".join(part.get("text", "") for part in content if isinstance(part, dict))


def note_failure(provider: Provider, error: Exception):
    status = getattr(error, "status_code", None)
    log.warning("Provider %s unavailable (%s%s); trying the next one", provider.name,
                type(error).__name__, f" {status}" if status else "")
    return status


class HostedModel:
    """A complete reply and a token stream, each falling back across providers."""

    def __init__(self):
        self.generate = RunnableLambda(self._complete)
        self.last_provider = ""

    async def _complete(self, item: dict) -> str:
        values = prompt_values(item["instruction"], item["data"])
        status = None
        for provider in candidates(values):
            try:
                reply = text_of(await (template(values) | chat_model(provider, False)).ainvoke(values))
                self.last_provider = provider.name
                return reply
            except SWITCH as error:
                status = note_failure(provider, error)
        raise NoModelAvailable(NO_MODEL, status)

    async def stream(self, instruction: str, data: dict):
        values = prompt_values(instruction, data)
        status = None
        for provider in candidates(values):
            started = False
            try:
                async for chunk in (template(values) | chat_model(provider, True)).astream(values):
                    if text := text_of(chunk):
                        started = True
                        self.last_provider = provider.name
                        yield text
                return
            except SWITCH as error:
                if started:
                    # Text already reached the learner; switching would mix two answers.
                    raise
                status = note_failure(provider, error)
        raise NoModelAvailable(NO_MODEL, status)


model = HostedModel()
