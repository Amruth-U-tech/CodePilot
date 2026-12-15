"""Learning aids: test cases with each program, and screenshots routed to models that read images."""
import asyncio
import json
from uuid import uuid4

import pytest
from jsonschema import ValidationError

from app import model
from app.protocol import envelope
from app.routes import failure_message
from app.tools import Artifact
from test_agent import collect, keys, scripted
from test_public import HEADERS, public, turn  # noqa: F401  (public is a fixture)

# A 1x1 PNG, the smallest real screenshot.
PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="


def test_test_cases_and_title_are_clipped_not_fatal():
    extra = [{"name": f"c{i}", "kind": "edge", "input": "1", "expected": "1", "why": ""} for i in range(10)]
    answer = Artifact.model_validate({
        "message": "m", "language": "python", "source": "print(input())", "title": "  Two   Sum  ",
        "tests": [{"name": "Example 1", "kind": "SAMPLE", "input": ["2 7 11 15", "9"], "expected": "0 1", "why": "given"},
                  {"name": "", "kind": "weird", "input": "", "expected": None, "why": "x" * 500},
                  "not a case", *extra]})
    assert answer.title == "Two Sum"
    first, second = answer.tests[:2]
    assert (first.kind, first.input) == ("sample", "2 7 11 15\n9")
    assert (second.name, second.kind, second.expected, len(second.why)) == ("Case 2", "normal", "", 300)
    assert len(answer.tests) == 8
    chat = Artifact.model_validate({"message": "hi", "language": "text", "source": "", "tests": [{"name": "x"}]})
    assert chat.tests == []


def test_screenshot_prompt_carries_the_image_but_not_inside_the_json():
    values = model.prompt_values("instruction", {"text": "solve this", "image": PNG})
    messages = model.template(values).format_messages(**values)
    text, image = messages[1].content
    assert json.loads(text["text"]) == {"text": "solve this", "image_attached": True}
    assert image == {"type": "image_url", "image_url": {"url": PNG}}
    plain = model.prompt_values("instruction", {"text": "hi"})
    assert model.template(plain) is model.PROMPT and "image" not in plain


def test_screenshots_skip_text_only_models(monkeypatch):
    keys(monkeypatch, HF_TOKEN="a", GEMINI_API_KEY="b")
    scripted(monkeypatch, {"huggingface": "from hf", "gemini": "from gemini"})
    assert collect(model.HostedModel().stream("x", {"text": "t"})) == "from hf"
    assert collect(model.HostedModel().stream("x", {"text": "t", "image": PNG})) == "from gemini"
    keys(monkeypatch, HF_TOKEN="a")
    with pytest.raises(model.NoModelAvailable) as error:
        collect(model.HostedModel().stream("x", {"text": "t", "image": PNG}))
    assert failure_message(error.value) == model.NO_VISION
    assert "read images" in model.NO_VISION


def test_own_keys_and_images():
    key = "k" * 12
    assert model.learner_provider({"provider": "gemini", "key": key}).vision
    assert not model.learner_provider({"provider": "huggingface", "key": key}).vision
    assert model.learner_provider({"provider": "huggingface", "key": key, "model": "Qwen/Qwen2.5-VL-7B-Instruct"}).vision


def test_contract_accepts_only_image_data_urls():
    payload = {"text": "t", "context": "", "source": "", "mode": "solve", "evidence": ""}
    envelope("s", "t", "turn.submit", {**payload, "image": PNG})
    for bad in ("data:image/svg+xml;base64,PHN2Zz4=", "https://example.com/a.png", "data:image/png;base64,<script>"):
        with pytest.raises(ValidationError):
            envelope("s", "t", "turn.submit", {**payload, "image": bad})


def test_test_cases_reach_the_panel_and_the_review(public):
    session = public.post("/v1/sessions", headers=HEADERS).json()
    events = turn(public, session, {"text": "give me test cases for a list sum", "image": PNG})
    assert public.fixture.seen[-1]["image"] == PNG
    ready = next(e for e in events if e["type"] == "artifact.ready")["payload"]
    assert ready["title"] == "Sum of a list"
    assert [c["kind"] for c in ready["tests"]] == ["sample", "edge", "edge", "normal"]
    request = next(e for e in events if e["type"] == "run.requested")["payload"]
    # The learner runs all cases, then shares the result; the review sees the cases and the first answer.
    path = "/v1/sessions/" + session["session_id"]
    ticket = public.post(path + "/tickets", headers={**HEADERS, "Authorization": "Bearer " + session["token"]}).json()["ticket"]
    tid = events[0]["turn_id"]
    with public.websocket_connect("ws://localhost" + path + "/events", headers=HEADERS) as ws:
        ws.send_json({"ticket": ticket})
        ws.send_json(envelope(session["session_id"], tid, "resume", {"after": events[-1]["seq"]}))
        ws.send_json(envelope(session["session_id"], tid, "run.result", {
            **request, "status": "completed", "stdout": "Case 1 · Example 1 (sample) · completed · PASS",
            "stderr": "", "duration_ms": 40, "revision": 1}))
        while ws.receive_json()["type"] != "turn.done":
            pass
    review = public.fixture.explained[-1]
    assert review["tests"] == ready["tests"] and review["tutor_answer"].startswith("### Reading the input")
    assert "image" not in review
