# CodePilot AI

A Python learning workspace in Chrome's side panel, with a study planner in its own tab. A
learner asks about a selected or pasted problem, gets an editable Python program with test cases,
presses **Run** to execute it in a fresh in-browser Pyodide (WebAssembly) environment, and can ask
the assistant to explain the observed result. The planner turns a goal and deadline into a
roadmap and calendar, logs what the learner studies in any chat automatically, and schedules
revision with spaced repetition.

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
| Study planner | Planner tab (React, Motion, dnd-kit, hand-made SVG charts) over a browser database (Dexie on IndexedDB) shared by the panel, the planner and the service worker; FSRS revision (ts-fsrs); pdf.js and MiniSearch for topic sources | `extension/src/planner`, `extension/src/study` |
| Planner AI | REST endpoints for a roadmap, a revision quiz and a topic guide (same sessions, own keys and quota as chat) | `backend/app/study.py`, `backend/app/study_routes.py` |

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
| `CODEPILOT_PUBLIC_MODE` | `1` for a hosted server anyone with the extension can use (no pairing code). Leave empty for a private local server. |
| `CODEPILOT_FREE_MESSAGES_PER_DAY` / `CODEPILOT_FREE_GLOBAL_PER_DAY` | Public mode only: AI turns per client and in total per UTC day answered with the server's keys (defaults 10 / 200). Testers with their own key are not counted. |
| `CODEPILOT_ALLOWED_HOSTS` | Optional comma-separated Host allow-list (default: loopback; any host in public mode). |

## 2. Start the API (native)

```powershell
cd backend
uv sync --locked
uv run uvicorn app.main:app --host 127.0.0.1 --port 8765 --workers 1 --ws-max-size 1600000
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

1. Connect: on a **public** (hosted) server the panel connects by itself. On a **private** server click **Connect backend for AI chat** and paste the pairing secret.
2. Optionally attach lesson text with **Selection** or **Page text** (preview and remove before sending), paste an excerpt, or attach a **Screenshot** of the problem (the button, paste with Ctrl+V, or drag and drop). An attachment alone is enough: press Send without typing and the assistant solves or explains it. Screenshots go only to models that read images (Gemini or OpenRouter, server or own key); the Hugging Face text model is skipped for them.
3. Ask a question in **Solve** mode and pick an **Answer style** (Quick, Detailed, Teach me). **Enter** sends, **Shift+Enter** adds a line. Answers render Markdown, tables, LaTeX maths (KaTeX) and Mermaid diagrams, walk through edge cases, and teach how the program reads its input; a `solution.py` card appears.
4. The card lists the assistant's **Test cases** (sample, normal, edge, stress; each with why it matters). The first one is already in the Input box; **Use** loads another. Press **Run** for the current input, or **Run all cases** to run every case, each in its own fresh sandbox, with pass/fail against the expected output (written by the AI, so a mismatch can also be the AI's mistake).
5. Press **Explain this run** to send that run's observed result to the assistant (for Run all cases: every case and verdict). If the assistant's own program failed, it proposes one repair: **Apply revision** or **Keep draft**, then Run again.
6. The **Sandboxes** bar under the chat selector indexes the 3 newest sandboxes in the chat; click one to jump back to its code, input and runs. A fourth sandbox moves the oldest out of the index: its code stays readable in the chat (**Copy code**, **Reopen as sandbox**). Messages refer to the sandbox you last used.
7. **New** starts a chat; **Chats** lists past chats (search, open, delete). Chats are kept in this browser across restarts, and each message carries a compact history of the chat (including attached page text) so the assistant stays consistent. Chats do not share context with each other.
8. **⚙ Settings**: server address, **your own AI key** (Gemini, OpenRouter or Hugging Face, optional model), default answer style and **Memory**: short facts the assistant saved about you (goals, level, preferences). You can add, forget or switch memory off.

Without the backend the panel still works as a local Python runner.

## 5. Study planner

Open it with **Plan studies** / **Planner** in the panel's study strip (or the daily reminder).

1. **New goal**: the goal, deadline, hours per day, study days and level, then a syllabus (paste it, add a PDF or a screenshot). **Build my roadmap** asks the AI for modules and topics sized to your available time; edit anything, then **Create plan** fills the calendar (daily study blocks, a revision block, and mock-test days before the deadline). **Start without AI** gives an empty roadmap to fill yourself.
2. **Automatic log, always editable.** Every chat message carries a short plan summary (switch off in Settings), and the AI names the topic of each answer: the chat's topic chip follows it (or pick one; your choice sticks). Questions, answers, runs, Run all cases results, panel study time (while the panel is visible and in use) and focus-timer sessions are logged. Rules then act on their own: a topic moves To learn → Learning → Revising → Mastered, a first revision is scheduled for tomorrow, up to 3 flashcards per answer are added, a fully passing sandbox is saved to the **Library**, today's tasks tick themselves, and unfinished tasks move forward each morning. Every automatic action can be undone from the **Log**, and any entry can be re-tagged, re-timed or deleted.
3. **Revise**: today's due items within your daily minutes (FSRS). Topics get a short AI quiz (rated from your score), flashcards are rated by you (Space, then 1–4), saved sandboxes are redone and rated from Run all cases. Every rating can be changed.
4. **Today, Roadmap, Board, Calendar, Dashboard**: today's plan, revision and focus timer; modules and topics (rename, re-time, reorder); status columns (drag or menu); a week of tasks (drag between days); streak, hours per week, an activity heatmap, mastery by module, weak topics and an on-track meter. **Ctrl+K** searches pages, topics and actions. Light and dark themes.
5. **Topic pages** (the NotebookLM part): notes in Markdown, **sources** (paste text, upload a PDF or text file), a one-time **topic guide** made from them, flashcards, saved sandboxes and activity. Chats tagged with that topic receive the best-matching passages (searched in the browser) and cite them.
6. **Settings**: daily reminder (a Chrome notification with counts only) and time, revision minutes, morning re-plan, plan sharing, the goal itself (re-plans the calendar), and **Export / Import backup** (one JSON file with the planner, chats and memory; API keys are never exported).

The planner lives in this browser (no server database): export a backup now and then. A cloud
sync can be added later because every record has an id, an updated time and an undo-able change log.

## Ship it online (Render free plan + a zip for testers)

The backend has a **public mode** for sharing: no pairing code, rate-limited anonymous sessions,
and AI answered by a tester's **own key** or, without one, a small **free daily quota** on the
server's keys. Own keys travel with the session over HTTPS, live in server memory for that session
only, and are never stored or logged. Chats, memory and planners stay in each tester's browser.

1. **Push** this repository to GitHub (a private repository works: Render asks for access).
2. **Render** → New → **Blueprint** → pick the repository. `render.yaml` creates `codepilot-api`
   (Docker, free plan, Singapore region, health check `/healthz`, redeploys only when server files change).
3. When Render asks, paste the keys you want the free quota to use (`GEMINI_API_KEY`, `OPENROUTER_API_KEY`,
   `HF_TOKEN`; any or none). They are stored by Render, never in the repository.
4. Open `https://<service>.onrender.com/healthz`: it should show `"public": true` and `"ai_available": true`.
5. **Package the extension** for that address (builds and zips in one step):
   ```powershell
   cd extension
   npm run package -- https://<service>.onrender.com
   ```
   This writes `output/release/codepilot-extension-<version>.zip` (git-ignored).
6. **Testers**: unzip it, open `chrome://extensions`, switch on **Developer mode**, **Load unpacked** and
   pick the unzipped folder, then pin CodePilot and click it. Every copy has the same extension ID (the
   manifest carries its public key), which is what the server accepts.

Limits to expect on the free plan: the service sleeps after ~15 idle minutes and the first message
then waits up to a minute; free-quota counters and sessions reset when it restarts. Only
`https://*.onrender.com` and local servers are allowed by the extension's permissions; testers can
change the server address in the panel's ⚙ Settings.

## Tests

```powershell
cd backend;   uv run pytest -q                     # API, sessions, agent graph (deterministic fixture model)
cd extension; npm test                             # Vitest: protocol, store, settings, memory, history, study planner (fake IndexedDB)
cd extension; npm run build; npm run test:e2e      # Playwright: packaged extension, real Pyodide, fixture API, planner end to end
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
- The study planner is stored in this browser's extension database only; removing the extension or clearing its data deletes it (use Export backup). Reminders need Chrome to be running. Scanned PDFs without a text layer cannot be read as sources.
- Hosted inference sends the prompt, approved excerpt or screenshot, plan summary, matching topic-source passages, relevant source and bounded output to whichever provider answers (Hugging Face and its selected inference provider, Google, or OpenRouter and its upstream model host). Screenshots are re-encoded as JPEG in the panel (at most about 1 MB) and only a small preview is kept in chat history.

## Troubleshooting and rollback

- **403 when connecting** — wrong pairing secret, or `CODEPILOT_EXTENSION_ID` does not match the loaded extension.
- **"No AI model is available right now"** — every configured provider failed or no key is set. Check the API log line `Provider <name> unavailable (<error> <status>)`: 401/403 means a bad or under-permissioned key, 402 means Hugging Face credit is used up, 429 means a free-tier rate limit. Python editing and Run still work.
- Restart the API after changing `.env`.
- **Python startup timed out** — the first cold start can be slow on a busy machine; Run again.
- **Rollback** — stop the API, load the last qualified `extension/dist` build and matching backend revision (or image), start a new conversation, then verify `/healthz`, pairing, one manual Run and one agent turn.
