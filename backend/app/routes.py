import asyncio
import json
import logging
import os
import secrets
from time import monotonic

from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import Response
from jsonschema import ValidationError
from langgraph.types import Command
from .config import ORIGIN
from .protocol import validate
from . import model as provider
from .model import NO_MODEL, NoModelAvailable
from .sessions import Session, registry, purge

router = APIRouter()
log = logging.getLogger("uvicorn.error")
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
    if request.headers.get("origin") != ORIGIN or not authorized(request.headers.get("authorization",""),os.getenv("CODEPILOT_PAIRING_SECRET","")):
        raise HTTPException(403,"Check the extension ID and pairing code")
    if len(registry)>=12: raise HTTPException(429,"End an unused conversation")
    s=Session()
    registry[s.id]=s
    return {"session_id":s.id,"token":s.token,"ticket":s.ticket()}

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
    401: "Hugging Face rejected HF_TOKEN. Create a new token with Inference Providers permission.",
    402: "Hugging Face Inference Providers credits are used up. Add pre-paid credits or PRO on huggingface.co, then try again.",
    403: "This Hugging Face token cannot call Inference Providers. Enable that permission on the token.",
    404: "The configured model is not available through Hugging Face Inference Providers.",
    429: "Hugging Face rate limit reached. Wait a moment and try again.",
}

def failure_message(exc):
    """Learner-facing text. Never includes provider response bodies or credentials."""
    if isinstance(exc,NoModelAvailable): return NO_MODEL
    if isinstance(exc,TimeoutError): return "The model took too long to answer. Try again."
    status = getattr(exc,"status_code",None)
    if status in PROVIDER_ERRORS: return PROVIDER_ERRORS[status]
    if isinstance(status,int) and status>=500: return "The Hugging Face provider is unavailable right now. Try again later."
    return "Inference failed. Check model access, provider availability and the response format."

async def invoke(s,turn,value):
    started = monotonic()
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
        s.start_turn(turn)
        s.active=turn
        history=list(s.history)
        s.history.append({"learner":p["text"][:2048]})
        s.task=asyncio.create_task(invoke(s,turn,{"prompt":p,"history":history,"repaired":False}))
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
        if len(raw.encode())>180000: raise ValueError("Message too large")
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
