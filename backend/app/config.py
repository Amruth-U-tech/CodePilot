import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env", override=False)
MODEL = os.getenv("HF_MODEL_ID") or "Qwen/Qwen3-235B-A22B-Instruct-2507"
PROVIDER = os.getenv("HF_PROVIDER") or "auto"
# Fallback models, tried in order when Hugging Face cannot answer. Keys live only in .env.
GEMINI_MODEL = os.getenv("GEMINI_MODEL") or "gemini-2.5-flash"
OPENROUTER_MODEL = os.getenv("OPENROUTER_MODEL") or "openrouter/free"
ORIGIN = "chrome-extension://" + (os.getenv("CODEPILOT_EXTENSION_ID") or "cohjlmpfmghokgmilaoecngndjbalkck")
TTL = max(5, int(os.getenv("CODEPILOT_TTL", "1800")))


def _int(name: str, default: int) -> int:
    try:
        return max(0, int(os.getenv(name, str(default))))
    except ValueError:
        return default


# Read at call time so tests and operators can switch modes without re-importing.
def public_mode() -> bool:
    """Public mode: anyone with the extension may open a session; no pairing code."""
    return os.getenv("CODEPILOT_PUBLIC_MODE", "").strip().lower() in ("1", "true", "yes")


def pairing_secret() -> str:
    return os.getenv("CODEPILOT_PAIRING_SECRET", "")


def allowed_hosts() -> list[str]:
    raw = os.getenv("CODEPILOT_ALLOWED_HOSTS", "").strip()
    if raw:
        return [h.strip() for h in raw.split(",") if h.strip()]
    # A hosted public service sits behind the platform's proxy and health checker.
    return ["*"] if public_mode() else ["127.0.0.1", "localhost"]


def free_messages_per_client() -> int:
    """AI turns per client per UTC day answered with the server's own keys (no BYOK)."""
    return _int("CODEPILOT_FREE_MESSAGES_PER_DAY", 10)


def free_messages_global() -> int:
    """Hard daily cap across all clients, protecting the owner's keys."""
    return _int("CODEPILOT_FREE_GLOBAL_PER_DAY", 200)


def max_sessions() -> int:
    return _int("CODEPILOT_MAX_SESSIONS", 300 if public_mode() else 12)


def sessions_per_client_hour() -> int:
    return _int("CODEPILOT_SESSIONS_PER_CLIENT_HOUR", 30)
