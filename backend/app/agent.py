import re
from typing import TypedDict
from uuid import uuid4

from langchain_core.runnables import RunnableConfig
from langchain_core.utils.json import parse_json_markdown, parse_partial_json
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.types import interrupt

from . import model as provider
from .prompts import GENERATE, REVIEW
from .tools import Artifact, make_artifact

ONLY_PYTHON = "Only Python code can be executed at the moment."
REPLY_LIMIT = 60000
PARAGRAPH = "\n\n"
OTHER_LANGUAGE = re.compile(
    r"\b(run|execute|compile)\s+(?:(?:this|my|some|the|in)\s+)*(?:c\+\+|java\b|javascript\b|rust\b|ruby\b|go\b|c#)", re.I)


class State(TypedDict, total=False):
    prompt: dict
    history: list
    memory: list
    plan: dict
    artifact: dict
    message: str
    request: dict
    result: dict
    repaired: bool
    branch: str


def plan_of(state: State) -> dict:
    """The learner's study plan summary, when the panel shared one."""
    return {"learner_plan": state["plan"]} if state.get("plan") else {}


def json_text(raw: str, complete: bool = True) -> str:
    """Strip prose or a ```json wrapper around the reply's JSON object.

    Fences *inside* the JSON (e.g. a ```mermaid diagram in the message) must survive,
    so only text before the first "{" and, for a finished reply, after the last "}"
    is removed.
    """
    start = raw.find("{")
    if start < 0:
        return raw
    body = repair_escapes(raw[start:])
    end = body.rfind("}")
    return body[:end + 1] if complete and end >= 0 else body


HEX4 = re.compile(r"[0-9a-fA-F]{4}")


def repair_escapes(text: str) -> str:
    r"""Keep LaTeX backslashes that a model forgot to double inside JSON strings.

    JSON allows \" \\ \/ \b \f \n \r \t and \uXXXX. Any other backslash (\( \[ \alpha
    \sum \underline) would make the reply invalid, so it is doubled. \b, \f or \r right
    before a letter is LaTeX too (\beta, \frac, \right): a model never means backspace,
    form feed or carriage return there. \n and \t are left alone (newlines and tabs).
    """
    out, i, n = [], 0, len(text)
    while i < n:
        ch = text[i]
        if ch != "\\" or i + 1 >= n:
            out.append(ch)
            i += 1
            continue
        nxt = text[i + 1]
        after = text[i + 2] if i + 2 < n else ""
        valid = (nxt in '"\\/nt' or (nxt in "bfr" and not after.isalpha())
                 or (nxt == "u" and HEX4.fullmatch(text[i + 2:i + 6]) is not None))
        out.append(("\\" if valid else "\\\\") + nxt)
        i += 2
    return "".join(out)


def parse_artifact(raw: str) -> Artifact:
    text = json_text(raw)
    try:
        return Artifact.model_validate(parse_json_markdown(text))
    except Exception:
        end = text.rfind("}")
        return Artifact.model_validate(parse_json_markdown(text[:end + 1]))


def partial_message(raw: str) -> str:
    try:
        value = parse_partial_json(json_text(raw, complete=False))
    except Exception:
        return ""
    message = value.get("message") if isinstance(value, dict) else None
    return message if isinstance(message, str) else ""


def build_graph():
    async def generate(data, emit):
        """Stream the artifact's message as it arrives; retry once on a malformed reply."""
        # A repair continues the same turn: separate its message from the first answer.
        lead = PARAGRAPH if "previous" in data else ""
        async def say(text):
            nonlocal lead
            await emit("assistant.delta", {"text": lead + text})
            lead = ""
        raw, shown = "", ""
        async for chunk in provider.model.stream(GENERATE, data):
            raw += chunk
            if len(raw) > REPLY_LIMIT + 70000:
                raise ValueError("Response exceeded the turn limit")
            message = partial_message(raw)
            if len(message) > len(shown) and message.startswith(shown):
                await say(message[len(shown):])
                shown = message
        try:
            answer = parse_artifact(raw)
        except Exception as error:
            retry = {**data, "format_error": "The previous reply was not one valid JSON object: " + str(error)[:300]}
            answer = parse_artifact(await provider.model.generate.ainvoke({"instruction": GENERATE, "data": retry}))
        final = ONLY_PYTHON if answer.language == "unsupported" else answer.message
        if final.startswith(shown):
            rest = final[len(shown):]
        elif shown:
            # The streamed reply stopped early or was unusable; the learner already saw part of it.
            rest = "\n\n---\n_The reply above was incomplete. Here is the full answer:_\n\n" + final
        else:
            rest = final
        if rest:
            await say(rest)
        return answer

    async def draft(state: State, config: RunnableConfig):
        emit = config["configurable"]["emit"]
        data = {**state["prompt"], "history": state.get("history", []),
                "learner_memory": state.get("memory", []), **plan_of(state)}
        if state.get("repaired"):
            data.update(previous=state["artifact"]["source"], observed=state["result"])
        elif data["mode"] in ("explain", "review"):
            await explain(data, emit)
            return {"branch": "done"}
        elif OTHER_LANGUAGE.search(data["text"]):
            await emit("assistant.delta", {"text": ONLY_PYTHON})
            return {"branch": "done"}
        answer = await generate(data, emit)
        if answer.remember:
            await emit("memory.saved", {"items": answer.remember})
        if signal := answer.study_signal():
            await emit("study.signal", signal)
        if answer.language != "python":
            return {"branch": "done"}
        artifact = make_artifact.invoke({"source": answer.source, "title": answer.title,
                                         "tests": [case.model_dump() for case in answer.tests]})
        request = {"run_id": uuid4().hex, "digest": artifact["digest"]}
        await emit("artifact.ready", artifact)
        await emit("run.requested", request)
        # The screenshot has been read and restated in the message; do not keep it in the
        # checkpoint or resend it on a repair.
        prompt = {k: v for k, v in state["prompt"].items() if k != "image"}
        return {"artifact": artifact, "request": request, "branch": "wait", "prompt": prompt,
                "message": answer.message[:6000]}

    def wait_for_result(state: State):
        return {"result": interrupt(state["request"])}

    async def explain(data, emit, lead=""):
        size = 0
        async for chunk in provider.model.stream(REVIEW, data):
            chunk, lead = lead + chunk, ""
            size += len(chunk)
            if size > REPLY_LIMIT:
                raise ValueError("Response exceeded the turn limit")
            await emit("explanation.delta", {"text": chunk})

    async def review(state: State, config: RunnableConfig):
        await explain({"source": state["artifact"]["source"], "observed": state["result"],
                       "question": state["prompt"]["text"], "tutor_answer": state.get("message", ""),
                       "tests": state["artifact"].get("tests", []),
                       "style": state["prompt"].get("style", "detailed"),
                       "history": state.get("history", []), "learner_memory": state.get("memory", []),
                       **plan_of(state)},
                      config["configurable"]["emit"], PARAGRAPH if state.get("repaired") else "")
        repair = state["result"]["status"] == "python_error" and not state.get("repaired")
        return {"branch": "repair" if repair else "done", "repaired": True}

    graph = StateGraph(State)
    graph.add_node("draft", draft)
    graph.add_node("wait", wait_for_result)
    graph.add_node("review", review)
    graph.add_edge(START, "draft")
    graph.add_conditional_edges("draft", lambda s: s["branch"], {"done": END, "wait": "wait"})
    graph.add_edge("wait", "review")
    graph.add_conditional_edges("review", lambda s: s["branch"], {"done": END, "repair": "draft"})
    return graph.compile(checkpointer=InMemorySaver())
