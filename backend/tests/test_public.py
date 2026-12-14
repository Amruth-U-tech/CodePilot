"""Public (hosted) mode: no pairing code, the learner's own key, free quota, client memory."""
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app import model as provider, quota
from app.config import ORIGIN
from app.main import app
from app.protocol import envelope
from app.routes import FREE_LIMIT
from app.sessions import registry
from fixture_api import FixtureModel

HEADERS = {"origin": ORIGIN}


@pytest.fixture
def public(monkeypatch):
    monkeypatch.setenv("CODEPILOT_PUBLIC_MODE", "1")
    monkeypatch.delenv("CODEPILOT_PAIRING_SECRET", raising=False)
    quota.reset()
    fixture = FixtureModel()
    monkeypatch.setattr(provider, "model", fixture)
    with TestClient(app, base_url="http://localhost") as client:
        client.fixture = fixture
        yield client
    quota.reset()


def turn(client, session, payload):
    """Open the socket, submit one turn and return the event types until turn.done."""
    tid = uuid4().hex
    path = "/v1/sessions/" + session["session_id"]
    with client.websocket_connect("ws://localhost" + path + "/events", headers=HEADERS) as ws:
        ws.send_json({"ticket": session["ticket"]})
        ws.send_json(envelope(session["session_id"], tid, "resume", {"after": 0}))
        ws.send_json(envelope(session["session_id"], tid, "turn.submit",
                              {"context": "", "source": "", "mode": "solve", "evidence": "", **payload}))
        events = []
        while not events or events[-1]["type"] != "turn.done":
            events.append(ws.receive_json())
    return events


def test_public_sessions_need_no_pairing_code_but_check_origin(public):
    assert public.get("/healthz").json()["pairing_required"] is False
    assert public.post("/v1/sessions").status_code == 403
    created = public.post("/v1/sessions", headers=HEADERS)
    assert created.status_code == 201 and created.json()["own_key"] is False


def test_own_key_is_kept_in_memory_only_and_never_echoed(public):
    secret = "AIzaUnitTestKey000000000000000000000"
    created = public.post("/v1/sessions", headers=HEADERS,
                          json={"byok": {"provider": "gemini", "key": secret, "model": "gemini-2.5-flash"}})
    assert created.status_code == 201 and created.json()["own_key"] is True
    assert secret not in created.text
    session = registry[created.json()["session_id"]]
    assert secret not in repr(session)
    bad = public.post("/v1/sessions", headers=HEADERS, json={"byok": {"provider": "evil", "key": secret}})
    assert bad.status_code == 422 and secret not in bad.text


def test_own_key_replaces_server_keys_for_that_turn(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "server-key-000000")
    token = provider.CREDENTIALS.set({"provider": "openrouter", "key": "sk-or-learner-0000", "model": None})
    try:
        chain = provider.configured()
        assert [p.name for p in chain] == ["byok-openrouter"]
        assert chain[0].key() == "sk-or-learner-0000" and "sk-or-learner" not in repr(chain[0])
    finally:
        provider.CREDENTIALS.reset(token)
    keys = provider.SERVER_KEYS.set(False)
    try:
        assert provider.configured() == []
    finally:
        provider.SERVER_KEYS.reset(keys)


def test_free_quota_protects_server_keys_but_not_own_keys(public, monkeypatch):
    monkeypatch.setenv("CODEPILOT_FREE_MESSAGES_PER_DAY", "1")
    session = public.post("/v1/sessions", headers=HEADERS).json()
    first = turn(public, session, {"text": "print hello"})
    assert "artifact.ready" in [e["type"] for e in first]
    session = public.post("/v1/sessions", headers=HEADERS).json()
    second = turn(public, session, {"text": "print hello again"})
    assert [e["type"] for e in second] == ["error", "turn.done"] and second[0]["payload"]["text"] == FREE_LIMIT
    own = public.post("/v1/sessions", headers=HEADERS,
                      json={"byok": {"provider": "gemini", "key": "AIzaOwnKey0000000000"}}).json()
    assert "artifact.ready" in [e["type"] for e in turn(public, own, {"text": "print hello with my key"})]


def test_client_history_memory_and_style_reach_the_model(public):
    session = public.post("/v1/sessions", headers=HEADERS).json()
    history = [{"role": "learner", "text": "what is recursion?"}, {"role": "explanation", "text": "A function calling itself."}]
    turn(public, session, {"text": "remember my goal", "history": history, "memory": ["Learns Python"], "style": "teach"})
    data = public.fixture.seen[-1]
    assert data["history"] == history and data["learner_memory"] == ["Learns Python"] and data["style"] == "teach"


def test_memory_suggestions_are_sent_to_the_panel(public):
    session = public.post("/v1/sessions", headers=HEADERS).json()
    events = turn(public, session, {"text": "please remember I am preparing for placements"})
    saved = [e for e in events if e["type"] == "memory.saved"]
    assert saved and saved[0]["payload"]["items"] == ["Preparing for a C++ placement test", "Prefers step-by-step explanations"]
