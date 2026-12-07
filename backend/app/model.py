"""Hosted inference through LangChain with ordered fallbacks.

Order: Hugging Face (primary) -> Google Gemini -> OpenRouter. Every provider exposes
an OpenAI-compatible chat-completions endpoint, so one LangChain ChatOpenAI
integration serves all three; only the base URL, key and model differ.
A provider without a key is skipped. If no provider answers, NoModelAvailable is
raised and the learner keeps the local editor and Python runner.

Keys are read from the backend environment (loaded from the ignored .env) at call
time and are never logged, returned to clients or sent to the Python guest.
"""
import json
import logging
import os
from dataclasses import dataclass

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
            "your own Python code in the editor.")
log = logging.getLogger("uvicorn.error")

PROMPT = ChatPromptTemplate.from_messages([
    ("system", "{policy}\n{instruction}"),
    ("human", "{data}"),
])

# Failures that move on to the next provider: HTTP errors (401/402/403/404/429/5xx),
# connection failures and timeouts. A malformed reply is handled by the agent instead.
SWITCH = (openai.APIError, httpx.HTTPError, TimeoutError)


class NoModelAvailable(RuntimeError):
    pass


@dataclass(frozen=True)
class Provider:
    name: str
    base_url: str
    key_env: str
    model: str

    def key(self) -> str:
        return os.getenv(self.key_env, "").strip()


def hf_model_id() -> str:
    return config.MODEL if config.PROVIDER == "auto" else f"{config.MODEL}:{config.PROVIDER}"


def providers() -> list[Provider]:
    return [
        Provider("huggingface", ROUTER, "HF_TOKEN", hf_model_id()),
        Provider("gemini", GEMINI, "GEMINI_API_KEY", config.GEMINI_MODEL),
        Provider("openrouter", OPENROUTER, "OPENROUTER_API_KEY", config.OPENROUTER_MODEL),
    ]


def configured() -> list[Provider]:
    return [p for p in providers() if p.key()]


def chat_model(provider: Provider, streaming: bool) -> ChatOpenAI:
    extra = {"default_headers": {"X-Title": "CodePilot"}} if provider.name == "openrouter" else {}
    return ChatOpenAI(
        model=provider.model, base_url=provider.base_url, api_key=SecretStr(provider.key()),
        temperature=0.2, max_tokens=2400, timeout=30, max_retries=0,
        streaming=streaming, stream_usage=False, use_responses_api=False, **extra,
    )


def prompt_values(instruction: str, data: dict) -> dict:
    return {"policy": POLICY, "instruction": instruction, "data": json.dumps(data, ensure_ascii=False)}


def text_of(message) -> str:
    content = message.content
    if isinstance(content, str):
        return content
    return "".join(part.get("text", "") for part in content if isinstance(part, dict))


def note_failure(provider: Provider, error: Exception):
    status = getattr(error, "status_code", None)
    log.warning("Provider %s unavailable (%s%s); trying the next one", provider.name,
                type(error).__name__, f" {status}" if status else "")


class HostedModel:
    """A complete reply and a token stream, each falling back across providers."""

    def __init__(self):
        self.generate = RunnableLambda(self._complete)
        self.last_provider = ""

    async def _complete(self, item: dict) -> str:
        values = prompt_values(item["instruction"], item["data"])
        for provider in configured():
            try:
                reply = text_of(await (PROMPT | chat_model(provider, False)).ainvoke(values))
                self.last_provider = provider.name
                return reply
            except SWITCH as error:
                note_failure(provider, error)
        raise NoModelAvailable(NO_MODEL)

    async def stream(self, instruction: str, data: dict):
        values = prompt_values(instruction, data)
        for provider in configured():
            started = False
            try:
                async for chunk in (PROMPT | chat_model(provider, True)).astream(values):
                    if text := text_of(chunk):
                        started = True
                        self.last_provider = provider.name
                        yield text
                return
            except SWITCH as error:
                if started:
                    # Text already reached the learner; switching would mix two answers.
                    raise
                note_failure(provider, error)
        raise NoModelAvailable(NO_MODEL)


model = HostedModel()
