"""REST endpoints for the planner tab: roadmap, revision quiz and topic guide.

They use the same session (Origin check, bearer token), own-key routing and free quota as
chat turns. Request values are never echoed in errors (a syllabus may be long or private).
"""
import asyncio
import logging
from datetime import date

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from pydantic import ValidationError as BodyError

from . import model as provider
from .prompts import GUIDE, PLAN, QUIZ
from .routes import MESSAGE_LIMIT, failure_message, session_for, turn_routing
from .study import Guide, GuideRequest, PlanRequest, Quiz, QuizRequest, Roadmap, ask

router = APIRouter()
log = logging.getLogger("uvicorn.error")


async def body_of(request: Request, model: type[BaseModel]):
    raw = await request.body()
    if len(raw) > MESSAGE_LIMIT:
        raise HTTPException(413, "The request is too large. Shorten the syllabus or use a smaller image.")
    try:
        return model.model_validate_json(raw)
    except BodyError:
        raise HTTPException(422, "The planner request has a missing or invalid field.") from None


async def answer(request: Request, sid: str, model: type[BaseModel], work):
    """Check the session, then the body, then the quota; run the model call with the session's keys."""
    s = session_for(request, sid)
    body = await body_of(request, model)
    server_keys, refusal = turn_routing(s)
    if refusal:
        raise HTTPException(429, refusal)
    credentials = provider.CREDENTIALS.set(s.byok)
    keys = provider.SERVER_KEYS.set(server_keys)
    try:
        async with asyncio.timeout(150):
            result = await work(body)
        return result.model_dump()
    except Exception as exc:
        status = getattr(exc, "status_code", None)
        log.warning("Planner request failed (%s%s)", type(exc).__name__, f" {status}" if status else "")
        raise HTTPException(502, failure_message(exc)) from None
    finally:
        provider.CREDENTIALS.reset(credentials)
        provider.SERVER_KEYS.reset(keys)


@router.post("/v1/sessions/{sid}/plan")
async def plan(sid: str, request: Request):
    return await answer(request, sid, PlanRequest, lambda body: ask(PLAN, body.prompt_data(date.today()), Roadmap))


@router.post("/v1/sessions/{sid}/quiz")
async def quiz(sid: str, request: Request):
    return await answer(request, sid, QuizRequest, lambda body: ask(QUIZ, body.model_dump(), Quiz))


@router.post("/v1/sessions/{sid}/guide")
async def guide(sid: str, request: Request):
    return await answer(request, sid, GuideRequest, lambda body: ask(GUIDE, body.model_dump(), Guide))
