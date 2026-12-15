"""Study planner: roadmap, quiz and guide endpoints, topic signals from chat turns, plan summaries."""
import asyncio
import os
from datetime import date

import pytest
from jsonschema import ValidationError

from app import quota
from app.protocol import envelope
from app.study import Guide, PlanRequest, Quiz, Roadmap, ask
from app.prompts import GENERATE, PLAN, QUIZ
from app import model as live_model
from app.agent import parse_artifact
from app.tools import Artifact
from test_learning import PNG
from test_public import HEADERS, public, turn  # noqa: F401  (public is a fixture)

PLAN_BODY = {"goal": "Crack DSA interviews", "deadline": "2026-12-31", "hours_per_day": 1.5, "study_days": [1, 2, 3, 4, 5],
             "level": "beginner", "syllabus": "Arrays, two pointers, sliding window"}


def session(client):
    s = client.post("/v1/sessions", headers=HEADERS).json()
    return s, {**HEADERS, "Authorization": "Bearer " + s["token"]}


def test_models_clip_odd_replies_and_reject_empty_ones():
    roadmap = Roadmap.model_validate({"title": "x" * 200, "tips": ["a", "", 3], "modules": [
        {"title": "M", "topics": [{"title": "T", "minutes": "999", "kind": "WEIRD"}, {"title": ""}, "junk"]}, {"title": "Empty", "topics": []}]})
    assert len(roadmap.title) == 80 and roadmap.tips == ["a", "3"]
    assert [(t.minutes, t.kind) for t in roadmap.modules[0].topics] == [(600, "learn")] and len(roadmap.modules) == 1
    with pytest.raises(Exception):
        Roadmap.model_validate({"modules": []})
    quiz = Quiz.model_validate({"questions": [{"topic": "A", "question": "Q?", "choices": ["x", "y"], "answer": 1},
                                              {"topic": "A", "question": "Bad", "choices": ["x", "y"], "answer": 5},
                                              {"question": "No choices", "choices": [], "answer": 0}]})
    assert len(quiz.questions) == 1
    assert Guide.model_validate({"summary": "S", "questions": ["a", "", "b"]}).questions == ["a", "b"]


def test_plan_requests_compute_the_study_time_actually_available():
    body = PlanRequest.model_validate({**PLAN_BODY, "deadline": "2026-12-20", "study_days": [5, 1, 2, 3, 4]})
    data = body.prompt_data(date(2026, 12, 14))
    assert data["available_minutes"] == 5 * 90
    assert data["study_days"] == ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
    assert PlanRequest.model_validate({**PLAN_BODY, "deadline": ""}).prompt_data(date(2026, 12, 14))["available_minutes"] == 0
    for bad in ({"study_days": [7]}, {"study_days": [1, 1]}, {"hours_per_day": 0}, {"deadline": "soon"}, {"image": "https://x/y.png"}):
        with pytest.raises(Exception):
            PlanRequest.model_validate({**PLAN_BODY, **bad})


def test_the_roadmap_endpoint_answers_with_session_quota_and_no_echo(public):
    s, auth = session(public)
    path = f"/v1/sessions/{s['session_id']}"
    roadmap = public.post(path + "/plan", headers=auth, json={**PLAN_BODY, "image": PNG})
    assert roadmap.status_code == 200
    assert roadmap.json()["modules"][0]["topics"][0]["title"] == "Arrays and lists"
    seen = public.fixture.seen[-1]
    assert seen["image"] == PNG and seen["available_minutes"] > 0 and seen["syllabus"].startswith("Arrays")
    assert public.post(path + "/plan", headers={**HEADERS, "Authorization": "Bearer wrong"}, json=PLAN_BODY).status_code == 403
    bad = public.post(path + "/plan", headers=auth, json={**PLAN_BODY, "hours_per_day": 99, "syllabus": "my private notes"})
    assert bad.status_code == 422 and "private" not in bad.text
    for _ in range(9):  # 1 roadmap + 9 quizzes = the 10 free messages; the 11th is refused
        assert public.post(path + "/quiz", headers=auth, json={"topics": [{"title": "Arrays"}]}).status_code == 200
    assert public.post(path + "/plan", headers=auth, json=PLAN_BODY).status_code == 429


def test_quiz_and_guide_endpoints(public):
    s, auth = session(public)
    path = f"/v1/sessions/{s['session_id']}"
    quiz = public.post(path + "/quiz", headers=auth, json={"topics": [{"title": "Arrays"}, {"title": "Two pointers", "notes": "sorted"}], "count": 2}).json()
    assert [q["topic"] for q in quiz["questions"]] == ["Arrays", "Arrays", "Two pointers", "Two pointers"]
    assert all(q["choices"][q["answer"]] == "The correct idea" for q in quiz["questions"])
    guide = public.post(path + "/guide", headers=auth, json={"topic": "Hashing", "sources": "[Source: notes] chaining"}).json()
    assert guide["summary"].startswith("### Key ideas") and guide["questions"]
    assert public.post(path + "/quiz", headers=auth, json={"topics": []}).status_code == 422


def test_a_malformed_planner_reply_is_retried_once(public):
    s, auth = session(public)
    reply = public.post(f"/v1/sessions/{s['session_id']}/plan", headers=auth, json={**PLAN_BODY, "goal": "malformed first"})
    assert reply.status_code == 200
    assert "format_error" in public.fixture.seen[-1]


def test_answers_carry_a_topic_signal_and_flashcards():
    answer = Artifact.model_validate({"message": "m", "language": "text", "source": "",
                                      "topic": {"id": "bad id!", "name": "  Two   pointers ", "subject": "DSA", "extra": 1},
                                      "flashcards": [{"front": "Q1", "back": "A1"}, {"front": "", "back": "x"}, "junk", {"front": "Q2", "back": "A2"},
                                                     {"front": "Q3", "back": "A3"}, {"front": "Q4", "back": "A4"}]})
    assert answer.study_signal() == {"topic": {"id": "", "name": "Two pointers", "subject": "DSA"},
                                     "flashcards": [{"front": "Q1", "back": "A1"}, {"front": "Q2", "back": "A2"}, {"front": "Q3", "back": "A3"}]}
    assert Artifact.model_validate({"message": "hi", "language": "text", "source": ""}).study_signal() is None
    assert Artifact.model_validate({"message": "hi", "language": "text", "source": "", "topic": "Recursion"}).topic.name == "Recursion"


PLAN_SUMMARY = {"goal": "Crack DSA", "deadline": "2026-12-31", "days_left": 16, "today": ["Two pointers (45 min)"],
                "current_topic": "", "weak": [], "due": ["Arrays"], "topics": [{"id": "a1b2c3d4e5f6", "title": "Two pointers"}]}


def test_chat_turns_share_the_plan_and_name_its_topic(public):
    s = public.post("/v1/sessions", headers=HEADERS).json()
    events = turn(public, s, {"text": "help me with my study log problem", "plan": PLAN_SUMMARY})
    assert public.fixture.seen[-1]["learner_plan"] == PLAN_SUMMARY
    signal = next(e for e in events if e["type"] == "study.signal")["payload"]
    assert signal["topic"] == {"id": "a1b2c3d4e5f6", "name": "Two pointers", "subject": "DSA"}
    assert len(signal["flashcards"]) == 2


def test_contract_bounds_the_plan_summary():
    payload = {"text": "t", "context": "", "source": "", "mode": "solve", "evidence": ""}
    envelope("s", "t", "turn.submit", {**payload, "plan": PLAN_SUMMARY})
    for bad in ({"topics": [{"id": "has space", "title": "x"}]}, {"today": ["x"] * 9}, {"extra": 1}, {"days_left": -5}):
        with pytest.raises(ValidationError):
            envelope("s", "t", "turn.submit", {**payload, "plan": {**PLAN_SUMMARY, **bad}})
    envelope("s", "t", "study.signal", {"topic": {"id": "", "name": "x", "subject": ""}, "flashcards": []})
    with pytest.raises(ValidationError):
        envelope("s", "t", "study.signal", {"topic": {"id": "", "name": "x"}, "flashcards": []})


@pytest.mark.skipif(os.getenv("CODEPILOT_LIVE") != "1", reason="live provider check (set CODEPILOT_LIVE=1)")
def test_live_roadmap_and_quiz():
    """The configured provider chain returns a usable roadmap and quiz."""
    quota.reset()
    body = PlanRequest.model_validate({**PLAN_BODY, "deadline": ""})
    roadmap = asyncio.run(ask(PLAN, body.prompt_data(date.today()), Roadmap))
    assert len(roadmap.modules) >= 2 and sum(len(m.topics) for m in roadmap.modules) >= 4
    quiz = asyncio.run(ask(QUIZ, {"topics": [{"title": roadmap.modules[0].topics[0].title, "notes": ""}], "count": 2}, Quiz))
    assert len(quiz.questions) >= 2


@pytest.mark.skipif(os.getenv("CODEPILOT_LIVE") != "1", reason="live provider check (set CODEPILOT_LIVE=1)")
def test_live_chat_answer_names_the_plan_topic_with_tests_and_flashcards():
    """Through the real agent (with its one repair retry): plan topic id, edge-case tests, flashcards."""
    from app.agent import build_graph
    said = []
    async def emit(kind, payload):
        said.append((kind, payload))
    prompt = {"text": "Teach me how to find a pair with a given sum in a sorted array.", "context": "", "source": "",
              "mode": "solve", "evidence": "", "style": "teach"}
    asyncio.run(build_graph().ainvoke({"prompt": prompt, "history": [], "memory": [], "plan": PLAN_SUMMARY, "repaired": False},
                                      config={"configurable": {"thread_id": "live", "emit": emit}}))
    events = dict(said)
    assert "artifact.ready" in events and len(events["artifact.ready"]["tests"]) >= 3
    assert any(case["kind"] == "edge" for case in events["artifact.ready"]["tests"])
    signal = events["study.signal"]
    assert signal["topic"]["id"] == "a1b2c3d4e5f6" or "pointer" in signal["topic"]["name"].lower()
    assert 1 <= len(signal["flashcards"]) <= 3
