# CodePilot AI

A Python learning workspace in Chrome's side panel. A learner asks about a selected or pasted
problem, gets an editable Python program, presses **Run** to execute it in a fresh in-browser
Pyodide (WebAssembly) environment, and can ask the assistant to explain the observed result.

- Design and scope: [PROJECT_BLUEPRINT.md](PROJECT_BLUEPRINT.md) (PDF: `output/pdf/PROJECT_BLUEPRINT.pdf`)
- Evidence and open release gates: [docs/release-record.md](docs/release-record.md)
- Rules for editors (human or AI): [AGENTS.md](AGENTS.md)

## How it fits together

| Part | Technology | Where |
| --- | --- | --- |
| Side panel UI | Chrome MV3, React 19 + TypeScript, Vite, CodeMirror 6 | `extension/src` |
| Python execution | Pyodide 0.27.7 in a sandboxed frame + fresh Web Worker per Run | `extension/src/sandbox` |
| API | FastAPI, Pydantic, REST + WebSocket, loopback only | `backend/app` |
| Agent | LangGraph (state, routing, interrupt/resume) + LangChain (prompts, parsing, tools) | `backend/app/agent.py` |
| Model | LangChain `ChatOpenAI` with ordered fallbacks: Hugging Face router (`Qwen/Qwen3-235B-A22B-Instruct-2507`) → Google Gemini → OpenRouter → "no AI model available" (local editing and Run keep working) | `backend/app/model.py` |
| Contract | JSON Schema shared by both sides | `contracts/events.v1.json` |

Python never runs on the server and never runs without the learner pressing **Run**. Each Run
gets a new frame, worker, interpreter and in-memory filesystem (60 s startup allowance, 5 s
execution limit, 64 KiB output). Manual reruns make zero model calls.

## Prerequisites

- Windows 10/11 (development baseline), Google Chrome
- Node.js 24 + npm (recorded: Node 24.13.1, npm 11.8.0)
- Python 3.12 and [uv](https://docs.astral.sh/uv/) 0.13.x (recorded: Python 3.12.16, uv 0.13.13)
- For agent turns: at least one of a Hugging Face token (Inference Providers permission), a Google Gemini API key or an OpenRouter API key

## 1. Configure the backend

```powershell
Copy-Item .env.example .env
```

Edit `.env` (it is git-ignored; never commit it):

| Setting | Meaning |
| --- | --- |
| `HF_TOKEN` | Your Hugging Face token. Read only by the backend; never sent to the extension, the Python guest or logs. |
| `HF_MODEL_ID` | Hosted model, default `Qwen/Qwen3-235B-A22B-Instruct-2507`. |
| `HF_PROVIDER` | `auto`, or a specific provider name appended as `model:provider`. |
| `GEMINI_API_KEY` | First fallback. Key from Google AI Studio. Backend only. |
| `GEMINI_MODEL` | Default `gemini-2.5-flash`. |
| `OPENROUTER_API_KEY` | Second fallback. Key from openrouter.ai. Backend only. |
| `OPENROUTER_MODEL` | Default `openrouter/free`, OpenRouter's router to whichever free model is available (or pin one from openrouter.ai/models). |
| `CODEPILOT_EXTENSION_ID` | Leave empty to use the ID fixed by the manifest key (`cohjlmpfmghokgmilaoecngndjbalkck`). |
| `CODEPILOT_PAIRING_SECRET` | A long random string you will paste into the panel once. Generate one with `python -c "import secrets;print(secrets.token_urlsafe(32))"`. |
| `CODEPILOT_TTL` | Idle session expiry in seconds (default 1800). |

## 2. Start the API (native)

```powershell
cd backend
uv sync --locked
uv run uvicorn app.main:app --host 127.0.0.1 --port 8765 --workers 1 --ws-max-size 180000
```

Check it: `curl http://127.0.0.1:8765/healthz` → `{"ready":true,"model_id":"...","ai_available":true,"providers":["huggingface","gemini","openrouter"]}` (names of providers with a key; never the keys).

## 3. Build and load the extension

```powershell
cd extension
npm ci
npm run build
```

In Chrome open `chrome://extensions`, enable Developer mode, choose **Load unpacked** and select
`extension/dist`. Click the CodePilot toolbar icon to open the side panel.

`npm run workspace` instead opens a separate, disposable Chrome profile with the extension loaded
and the panel open (it does not touch your everyday profile).

## 4. Use it

1. Click the connection button (or **Connect backend for AI chat**) and paste the pairing secret.
2. Optionally attach lesson text with **Selection** or **Page text** (preview and remove before sending), or paste an excerpt.
3. Ask a question in **Solve** mode. The answer streams in and a `solution.py` card appears.
4. Edit the code and stdin, press **Run**. Output, errors and the run history (by revision) appear in the card.
5. Press **Explain this run** to send that run's observed result to the assistant. If the assistant's own program failed, it proposes one repair: **Apply revision** or **Keep draft**, then Run again.
6. **New** opens another conversation; **End** deletes the conversation on both sides.

Without the backend the panel still works as a local Python runner.

## Tests

```powershell
cd backend;   uv run pytest -q                     # API, sessions, agent graph (deterministic fixture model)
cd extension; npm test                             # Vitest: protocol + store
cd extension; npm run build; npm run test:e2e      # Playwright: packaged extension, real Pyodide, fixture API
```

The Playwright suite starts the fixture API itself on port 8765, so stop any running API first.
Set `PLAYWRIGHT_BROWSERS_PATH` if your Playwright browsers live outside the default cache.
`CODEPILOT_BROWSER_CHANNEL=chromium` uses Playwright's Chromium instead of installed Chrome (CI does this).

Live hosted inference is opt-in and uses the real keys from `.env`; the backend test checks each configured provider separately and skips providers without a key:

```powershell
$env:CODEPILOT_LIVE = "1"
cd backend;   uv run pytest -q -k live
cd extension; npm run test:e2e                     # runs tests/live.spec.ts only, against app.main:app
```

## Docker Compose (backend only)

```powershell
docker compose up --build -d
docker compose ps
docker compose down
```

The container publishes only `127.0.0.1:8765`, runs as a non-root user with a read-only root
filesystem and dropped capabilities, and reads the same `.env`. The extension is always loaded
from `extension/dist`; Python execution stays in the browser.

## Known limits

- Python only; the bundled standard library only (no package installation).
- One learner, one local API process, in-memory sessions (a restart ends conversations; drafts stay in the panel until Chrome closes).
- Hosted inference sends the prompt, approved excerpt, relevant source and bounded output to whichever provider answers (Hugging Face and its selected inference provider, Google, or OpenRouter and its upstream model host).

## Troubleshooting and rollback

- **403 when connecting** — wrong pairing secret, or `CODEPILOT_EXTENSION_ID` does not match the loaded extension.
- **"No AI model is available right now"** — every configured provider failed or no key is set. Check the API log line `Provider <name> unavailable (<error> <status>)`: 401/403 means a bad or under-permissioned key, 402 means Hugging Face credit is used up, 429 means a free-tier rate limit. Python editing and Run still work.
- Restart the API after changing `.env`.
- **Python startup timed out** — the first cold start can be slow on a busy machine; Run again.
- **Rollback** — stop the API, load the last qualified `extension/dist` build and matching backend revision (or image), start a new conversation, then verify `/healthz`, pairing, one manual Run and one agent turn.
