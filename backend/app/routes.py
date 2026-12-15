import asyncio
import json
import logging
import secrets
from time import monotonic
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import Response
from jsonschema import ValidationError
from langgraph.types import Command
from pydantic import BaseModel, ConfigDict, Field
from pydantic import ValidationError as BodyError
from . import config, quota
from .config import ORIGIN
from .protocol import validate
from . import model as provider
from .model import NO_MODEL, NO_VISION, NoModelAvailable
from .sessions import Session, registry, purge

router = APIRouter()
log = logging.getLogger("uvicorn.error")
# A turn may carry one screenshot (JPEG data URL ≤ 1.4 MB by contract) plus compact history.
MESSAGE_LIMIT = 1600000
FREE_LIMIT = ("You've used today's free AI messages. Add your own free API key in Settings "
              "to keep going (it takes a minute). Writing and running code still works.")


class OwnKey(BaseModel):
    model_config = ConfigDict(extra="forbid")
    provider: Literal["gemini", "openrouter", "huggingface"]
    key: str = Field(min_length=8, max_length=400, pattern=r"^[\x21-\x7e]+$")
    model: str | None = Field(default=None, max_length=120, pattern=r"^[A-Za-z0-9._:/@-]+$")


class SessionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    byok: OwnKey | None = None


def client_of(headers, peer) -> str:
    """Best-effort client address; behind a hosting proxy the first forwarded hop."""
    forwarded = headers.get("x-forwarded-for", "") if config.public_mode() else ""
    return (forwarded.split(",")[0].strip() or (peer.host if peer else "") or "unknown")[:64]


def authorized(header,secret):
    return bool(secret) and secrets.compare_digest(header.encode(),("Bearer "+secret).encode())

def session_for(request, sid):
    purge()
    s = registry.get(sid)
    if request.headers.get("origin") != ORIGIN or not s or not authorized(request.headers.get("authorization",""),s.token):
        raise HTTPException(403,"Session unavailable")
    s.touched = monotonic()
    return s

@router.post("/v1/sessions",status_code=201)
async def create(request:Request):
    purge()
    if request.headers.get("origin") != ORIGIN:
        raise HTTPException(403,"Check the extension ID")
    if not config.public_mode() and not authorized(request.headers.get("authorization",""),config.pairing_secret()):
        raise HTTPException(403,"Check the extension ID and pairing code")
    raw = await request.body()
    try:
        body = SessionRequest.model_validate_json(raw) if raw.strip() else SessionRequest()
    except BodyError:
        # Never echo the submitted values: they may contain an API key.
        raise HTTPException(422,"Invalid session settings. Check the API key provider, key and model name.") from None
    client = client_of(request.headers, request.client)
    if len(registry)>=config.max_sessions(): raise HTTPException(429,"The server is busy. Try again shortly.")
    if config.public_mode() and not quota.allow_session(client):
        raise HTTPException(429,"Too many new conversations. Try again later.")
    s=Session(client=client)
    s.byok=body.byok.model_dump() if body.byok else None
    registry[s.id]=s
    return {"session_id":s.id,"token":s.token,"ticket":s.ticket(),"own_key":bool(s.byok)}

@router.post("/v1/sessions/{sid}/tickets")
async def ticket(sid:str,request:Request):
    return {"ticket":session_for(request,sid).ticket()}

@router.delete("/v1/sessions/{sid}")
async def close(sid:str,request:Request):
    if sid in registry:
        session_for(request,sid)
        registry.pop(sid).close()
    return Response(status_code=204)

PROVIDER_ERRORS = {
    401: "The AI provider rejected the API key. Check your key in Settings (or the server's .env).",
    402: "The AI provider account has no credits left. Add credit, use a different key in Settings, or try again later.",
    403: "This API key is not allowed to use the selected model. Check the key's permissions or the model in Settings.",
    404: "The selected model is not available from this provider. Check the model name in Settings.",
    429: "The AI provider's rate limit was reached. Wait a moment and try again.",
    400: "The AI provider could not process this request. If you attached an image, try a smaller or clearer screenshot.",
}

def failure_message(exc):
    """Learner-facing text. Never includes provider response bodies or credentials."""
    if isinstance(exc,TimeoutError): return "The model took too long to answer. Try again."
    status = getattr(exc,"status_code",None)
    if status in PROVIDER_ERRORS: return PROVIDER_ERRORS[status]
    if isinstance(status,int) and status>=500: return "The AI provider is unavailable right now. Try again later."
    if isinstance(exc,NoModelAvailable): return NO_VISION if str(exc)==NO_VISION else NO_MODEL
    return "Inference failed. Check model access, provider availability and the response format."

def turn_routing(s):
    """Decide whose keys answer this turn: (server_keys_allowed, refusal_message)."""
    if s.byok:
        return False, ""
    if config.public_mode():
        return (True, "") if quota.take(s.client) else (False, FREE_LIMIT)
    return True, ""

async def invoke(s,turn,value):
    started = monotonic()
    server_keys, refusal = turn_routing(s)
    if refusal:
        await s.emit(turn,"error",{"text":refusal})
        await s.emit(turn,"turn.done",{})
        s.pending.clear()
        s.active=""
        return
    credentials = provider.CREDENTIALS.set(s.byok)
    keys = provider.SERVER_KEYS.set(server_keys)
    said = {"assistant.delta":[],"explanation.delta":[],"artifact.ready":[]}
    async def emit(kind,payload):
        if kind in said:
            said[kind].append(payload.get("text") or payload.get("source",""))
        await s.emit(turn,kind,payload)
    try:
        async with asyncio.timeout(150):
            await s.graph.ainvoke(value,config={"configurable":{"thread_id":turn,"emit":emit}})
    except Exception as exc:
        status = getattr(exc,"status_code",None)
        log.warning("Agent turn %s failed (%s%s)",turn,type(exc).__name__,f" {status}" if status else "")
        await emit("error",{"text":failure_message(exc)})
        s.pending.clear()
    finally:
        for kind,label in (("assistant.delta","assistant"),("artifact.ready","code"),("explanation.delta","explanation")):
            if text:="".join(said[kind]).strip():
                s.history.append({label:text[:2048]})
        await emit("turn.done",{})
        s.active=""
        provider.CREDENTIALS.reset(credentials)
        provider.SERVER_KEYS.reset(keys)
        log.info("Agent turn %s finished in %d ms (provider: %s)",turn,round((monotonic()-started)*1000),
                 getattr(provider.model,"last_provider","") or "none")

async def dispatch(s,event):
    kind,turn,p = event["type"],event["turn_id"],event["payload"]
    if event["event_id"] in s.seen: return
    if kind=="turn.cancel":
        if s.active==turn and s.task:
            s.task.cancel()
            await asyncio.gather(s.task,return_exceptions=True)
        if s.pending.get("turn")==turn:s.pending.clear()
    elif kind=="turn.submit":
        if turn in s.turns:return
        if s.active:
            await s.emit(turn,"error",{"text":"Another turn is active."})
            return
        if any(len(p[field].encode("utf-8"))>limit for field,limit in (("text",8192),("context",8192),("source",65536),("evidence",65536))):
            raise ValueError("UTF-8 payload limit exceeded")
        prompt={field:p[field] for field in ("text","context","source","mode","evidence")}
        prompt["style"]=p.get("style","detailed")
        if p.get("image"):
            prompt["image"]=p["image"]
        # The panel owns long-term chat history and memory; older clients rely on the server's short history.
        history=p["history"] if "history" in p else list(s.history)
        memory=p.get("memory",[])
        s.start_turn(turn)
        s.active=turn
        s.history.append({"learner":p["text"][:2048]+(" [screenshot attached]" if p.get("image") else "")})
        value={"prompt":prompt,"history":history,"memory":memory,"repaired":False}
        if p.get("plan"):
            value["plan"]=p["plan"]
        s.task=asyncio.create_task(invoke(s,turn,value))
    elif kind=="run.result":
        if p["status"] not in {"completed","python_error","timed_out","cancelled","output_limit","resource_limit","runtime_unavailable"}:
            raise ValueError("Unknown terminal status")
        if len(p["stdout"].encode())+len(p["stderr"].encode())>65536:
            raise ValueError("Output limit exceeded")
        if (s.active or turn!=s.pending.get("turn") or p["run_id"]!=s.pending.get("run_id")
            or p["digest"]!=s.pending.get("digest")):
            await s.emit(turn,"error",{"text":"This execution request is no longer current."})
            return
        s.pending.clear()
        s.active=turn
        s.task=asyncio.create_task(invoke(s,turn,Command(resume=p)))
    else:
        raise ValueError("Unsupported client message")
    s.remember(event["event_id"])

@router.websocket("/v1/sessions/{sid}/events")
async def socket(ws:WebSocket,sid:str):
    purge()
    s=registry.get(sid)
    if not s or ws.headers.get("origin")!=ORIGIN:
        await ws.close(code=1008)
        return
    await ws.accept()
    async def read():
        raw=await ws.receive_text()
        if len(raw.encode())>MESSAGE_LIMIT: raise ValueError("Message too large")
        return json.loads(raw)
    async def send_after(cursor):
        while not s.closed:
            s.changed.clear()
            if s.events and cursor<s.events[0]["seq"]-1:
                await ws.close(code=4009,reason="Replay expired")
                return
            for item in list(s.events):
                if item["seq"]>cursor:
                    await ws.send_json(item)
                    cursor=item["seq"]
            await s.changed.wait()
        await ws.close(code=4001,reason="Session ended")

    sender=None
    try:
        auth=await asyncio.wait_for(read(),5)
        if set(auth)!={"ticket"} or s.tickets.pop(auth["ticket"],0)<=monotonic():
            raise ValueError("Invalid ticket")
        resume=await asyncio.wait_for(read(),5)
        validate(resume)
        if resume["type"]!="resume" or resume["session_id"]!=sid or resume["payload"]["after"]>s.seq:
            raise ValueError("Invalid cursor")
        s.touched=monotonic()
        sender=asyncio.create_task(send_after(resume["payload"]["after"]))
        while not s.closed:
            event=await read()
            validate(event)
            if event["session_id"]!=sid or "seq" in event: raise ValueError("Invalid session")
            s.touched=monotonic()
            await dispatch(s,event)
    except WebSocketDisconnect:
        pass
    except (ValueError,TypeError,KeyError,ValidationError,TimeoutError):
        await ws.close(code=1008)
    finally:
        if sender:
            sender.cancel()
            await asyncio.gather(sender,return_exceptions=True)
