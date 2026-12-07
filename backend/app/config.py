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
