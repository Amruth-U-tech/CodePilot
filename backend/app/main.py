import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware
from .config import MODEL, ORIGIN
from .model import configured
from .routes import router
from .sessions import purge, registry

@asynccontextmanager
async def lifespan(app):
    async def reap():
        while True:
            await asyncio.sleep(5)
            purge()
    task=asyncio.create_task(reap())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task,return_exceptions=True)
        for session in list(registry.values()):
            session.close()
        registry.clear()

app = FastAPI(title="CodePilot", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(router)
app.add_middleware(CORSMiddleware,allow_origins=[ORIGIN],allow_methods=["GET","POST","DELETE"],allow_headers=["Authorization","Content-Type"])
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

@app.get("/healthz")
def health():
    # Provider names only; keys never leave the backend.
    names = [p.name for p in configured()]
    return {"ready": True, "model_id": MODEL, "ai_available": bool(names), "providers": names}
