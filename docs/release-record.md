# CodePilot build report · 8 December 2026

## Planner feedback, hosting and repository hygiene · 15 December 2026 (latest)

| Owner report | Root cause | Fix | Paths |
| --- | --- | --- | --- |
| Goal colour seemed not to select or apply | The colour tinted only the goal header; rings, bars, calendar and roadmap stayed green, and the chosen swatch had only a thin ring | The active goal's colour tints the whole planner; swatches show a tick, grow, and have focus rings; the wizard shows a live header preview | planner/App.tsx, pickers.tsx, pages/Setup.tsx, planner.css |
| Reminder time could not be set (21:47 became 02:00 or 01:00; no clock) | The browser time box saved each half-typed value, the page re-rendered and reset the field (and could show a 12-hour clock) | Hour (00–23) and minute (00–59) dropdowns save a complete 24-hour time; the next reminder time is shown; the alarm follows | planner/pickers.tsx, pages/SettingsPage.tsx |
| Could not go back while planning; unlabelled numbers (300, 420) | No clickable steps, an AI answer could pull the wizard forward, and the minutes field had no label | Clickable step bar and Back on every step; a late AI answer is ignored after leaving the step; "Back to my roadmap" keeps edits; Topic / Study time / Type headers, "min" units and hour equivalents | pages/Setup.tsx |
| Make the roadmap engaging (road trip), keep it light | — | Journey view (default, switchable to List): one static SVG road with a stop per module, topic markers, the car at the next topic and the goal flag; the travelled road is drawn once; geometry is a tested pure function | planner/journey-layout.ts, Journey.tsx, pages/Roadmap.tsx |

**Also fixed.** Revision: a rating change that finished after Next attached to the next card and stalled the session; ratings are now kept per card and Next waits while a change saves. Settings buttons no longer stretch across the card.

**Hosting.** render.yaml: Singapore region, build filter (server files only), documented limits and steps; the Docker base images were checked to exist (python:3.12.16-slim, ghcr.io/astral-sh/uv:0.13.13). New `npm run package -- https://<service>.onrender.com` builds the extension for that server and writes a standard zip (verified with Python's zipfile and Windows Expand-Archive). README "Ship it online".

**Repository hygiene.** Full history scan: no .env, no real key values and no key-shaped strings except a fake unit-test key; no personal paths or e-mail addresses in tracked files. The GitHub repository is public: business and personal PDFs (product plan, interview guide, agent explainer, progress-report copies, duplicate blueprint) are no longer tracked (kept locally, git-ignored), but earlier commits on GitHub still contain them. The owner decides between making the repository private (recommended) or rewriting history.

**Checks.** Backend `pytest` 37 passed; extension unit 37 passed (new journey.test.ts); Playwright 10 passed (planner.spec now covers colour, Back and step bar, labelled minutes, journey view, 24-hour reminder and the alarm time).

## Study planner (P8) · 15 December 2026

**Owner decisions.** Approved the planner architecture: a browser database now and a cloud database later; fully automatic logging with full editing; build it completely; modular, easy-to-debug code. Blueprint section 15 records the design, owners and acceptance checks.

| Area | Change | Paths |
| --- | --- | --- |
| Study store and rules | Dexie database, log with undoable automatic actions, rules (status, first revision, flashcards, Library, task ticks, morning re-plan), scheduler, FSRS wrapper, progress maths, plan summary, sources (chunking, MiniSearch, pdf.js), backup, reminders, planner REST client | extension/src/study/* |
| Panel | Study strip (topic chip, streak, tasks, due, planner link), study clock, plan summary and source passages on each message, study.signal handling, Save to Library, Save excerpt to topic; Run all cases moved to a shared module | extension/src/conversation.tsx, today-strip.tsx, suite.ts, workspace.tsx |
| Planner tab | Shell, wizard, Today, Roadmap, Board, Calendar, Topic, Revise, Log, Dashboard, Library, Settings, charts, sandbox runner, AI button | extension/planner.html, extension/src/planner/* |
| Service worker | Daily reminder, hourly badge, new-day re-plan | extension/src/background.ts, manifest.json (1.2.0: alarms, notifications, unlimitedStorage, icons) |
| Backend | Answers carry topic and flashcards (study.signal); plan summary reaches the tutor; POST plan / quiz / guide with quota and own keys; LaTeX backslashes a model forgot to escape are repaired before parsing; a stream that ends early is followed by the full answer under a clear note | backend/app/study.py, study_routes.py, tools.py, agent.py, prompts.py, routes.py, main.py |
| Contract | turn.submit.plan; study.signal | contracts/events.v1.json |
| Packaging | Icons (scripts/make-icons.mjs); the licence copier skips optional platform packages that are not installed | extension/public/icons, extension/scripts |

**Bugs found and fixed while building.** (1) Revision skipped cards: a Next button from an earlier render (double click or a card still fading out) advanced past unrated cards; the live position now decides and cards switch at once. (2) A card could be rated twice by a double key press or click. (3) The goal-delete query needed an index on sources.goalId. (4) The fixture server read its samples with the Windows code page ("·" became "Â·"). (5) A topic signal could arrive before the question it belongs to was logged; log writes now run in order. (6) Live Gemini sometimes ends a stream early and sometimes writes LaTeX with single backslashes; both now recover without a confusing reply.

**Checks.** Backend `pytest`: 37 passed, 5 skipped (live). New: test_study.py (planner models, available minutes, endpoints with session, quota and no echo, retry, study.signal, contract bounds) and two agent tests (LaTeX escapes, cut-off stream). Extension unit: 34 passed (new study.test.ts: dates, scheduler, re-plan, FSRS, mastery, streak, on-track, queue, topic resolution, rules with undo, Library cap, flashcards, tasks, log editing, reviews, goal creation and deletion, summary limits, chat bridge, sources, reminders, backup). Playwright: 10 passed, including planner.spec.ts (wizard with AI roadmap, chat logged automatically, topic sources and guide, revision of all four card kinds with a rating change, Undo, dashboard, calendar, backup export and merge, dark theme). Live with Gemini (3 runs): roadmap and quiz; a chat answer named the plan's topic id, returned edge-case tests and flashcards.

## Owner test feedback · 15 December 2026

**Owner decisions.** After testing the prototype locally the owner asked for: no shaking while typing; Enter to send; sending an extracted problem or a screenshot without typing; the assistant supplying input and edge-case test cases and teaching how to read input (case and edge-case thinking for every subject); and an index of the 3 newest sandboxes per chat so earlier code can be reopened without spending credits (the 4th expires the 1st). Chats stay independent (no cross-chat context). Python still runs only after the learner's Run or Run all cases gesture.

| Change | Root cause / reason | Paths |
| --- | --- | --- |
| Panel shook while typing | The Markdown component map was rebuilt on every render, so React remounted every code block and Mermaid diagram on each keystroke; diagrams collapsed to zero height and re-rendered | extension/src/markdown.tsx: component maps created once, answers memoised, rendered diagrams cached |
| Enter did not send | The message box had no key handling | conversation.tsx: Enter sends, Shift+Enter adds a line (IME composition respected) |
| Extracted text needed typed words | Send required typed text | Send is enabled by text, page text or a screenshot; a default question is used; the excerpt is kept in the turn and in compact history so follow-ups know the problem |
| Screenshots | Not supported | extension/src/image.ts (JPEG re-encode ≤ ~1 MB, preview kept), paste/drop/button; contract `turn.submit.image` (data URL, png/jpeg/webp, ≤ 1.4 MB); backend/app/model.py VISION_PROMPT and image-capable routing (Hugging Face Qwen3 text model skipped; clear message if no model reads images); routes.py message limit 1.6 MB; uvicorn `--ws-max-size 1600000`; the image is dropped from graph state after the draft |
| AI did not supply input | Sample input lived only in the message; the learner had to paste it | Artifact gains `title` and `tests` (3–6 cases: sample/normal/edge/stress with expected output and why); the first case fills Input; **Run all cases** runs each case in a fresh sandbox and scores pass/fail; one report goes to Explain this run; the review sees the cases and the first answer |
| Teaching | Prompt asked for examples, not case analysis | prompts.py: case and edge-case thinking for every subject, a "Reading the input" section, function-style problems get a stdin main, screenshot problems are restated |
| Sandboxes scrolled away | Each answer's card stays at its place in the chat | Sandboxes bar (3 newest per chat, click to jump and highlight); older sandboxes stay readable with Copy code / Reopen; messages refer to the last-used sandbox |

**Checks.** Backend `pytest`: 27 passed, 3 skipped (new tests/test_learning.py: test-case clipping, vision prompt, text-only models skipped for images, own-key image capability, image data-URL contract, test cases reaching the panel and the review). Extension unit: 15 passed (new tests/sandboxes.test.ts: index of three with expiry and reopen, scratch editor joins the index, test cases fill Input and travel with repairs, migration of older chats, verdicts, Run all report within the 64 KiB limit, history keeps excerpts and notes screenshots). Playwright: 9 passed, including new learning.spec.ts (Enter/Shift+Enter, diagram node and article height unchanged while typing, excerpt-only and screenshot-only sends, Run all cases 3 of 4 with the fixture's deliberately wrong expectation, Explain, sandbox index, expiry, jump, reopen and reload). Live (real Gemini, real Pyodide): a screenshot of "Maximum Subarray Sum" was restated, the answer taught the input format, 4 test cases (sample, 2 edge, normal) ran with Run all cases, 4 of 4 passed, and the review explained each case; the image turn went straight to Gemini.

## Shareable prototype · 15 December 2026

**Owner decisions.** Host the backend on Render's free plan with a public mode plus keep local mode; testers may bring their own key (BYOK) and get a small free daily quota on the server's keys otherwise; chat history and memory live in the tester's browser and behave like Gemini/Claude (history list, saved memories the user can see and delete).

| Change | Root cause / reason | Paths |
| --- | --- | --- |
| Public mode (no pairing code) | Pairing secret blocked anyone but the owner | backend/app/config.py, routes.py, main.py |
| Own API key per session (Gemini, OpenRouter, Hugging Face; optional model) | Zero-cost AI for testers; key held in session memory only, never stored, logged or echoed (422 errors omit values) | backend/app/model.py (ContextVar routing), routes.py, sessions.py; extension/src/settings*.ts(x), client.ts |
| Free daily quota on server keys | Protect owner keys: 10/client and 200/day total (configurable), per-client session-open limit | backend/app/quota.py |
| Longer, richer answers | Prompt said "plain text"/"keep source short", 2,400 tokens | prompts.py (Markdown, LaTeX, Mermaid, styles quick/detailed/teach), model.py (8,192 tokens), extension/src/markdown.tsx (react-markdown + GFM + KaTeX + Mermaid, strict security) |
| Chat history and memory | Server kept 16 items in RAM; session storage cleared with Chrome | Chats in chrome.storage.local with a searchable history list; each turn sends compact history (≤24 items); memory.saved event + Settings → Memory (add/forget/switch off) |
| JSON parsing bug | A ```mermaid fence inside the model's message was mistaken for the reply wrapper → parse failure and a wrong retry | backend/app/agent.py json_text (regression test added) |
| Editor line numbers misaligned in the native panel | CodeMirror measured a card created off-screen | extension/src/workspace.tsx re-measures on visibility/resize/fonts |
| Hosting | — | render.yaml (Docker, free plan, PORT-aware CMD, ws limit 400 KB), README "Hosted prototype" |

**Checks.** Backend `pytest`: 21 passed, 3 skipped (live per provider). New tests: public sessions, key never echoed or in repr, BYOK replaces server keys, free quota, client history/memory/style reach the model, memory suggestions, fences inside messages. Extension unit: 8 passed (memory de-duplication, history compaction, server URL validation, LaTeX delimiters). Playwright: 8 passed, including new `rich.spec.ts` (table, KaTeX and Mermaid render as elements; memory saved and forgettable; own key stored only in the browser as a password field; chat history survives reload and deletes). Live native workflow with real Gemini: passed; 1 Mermaid diagram rendered, 6 KaTeX formulas, editor gutter aligned. The earlier "Error thrown in read: Output limit reached" console line is Pyodide logging the runtime test's deliberate 70,000-character output-limit case.

**Not yet done.** Render deployment (needs the owner's Render account and a GitHub push), building the extension against the Render URL, store publication. The C: drive is full (0 MB), which breaks npm/tool output unless caches and temp point to D:.

## P7 stabilization · 8 December 2026 (latest; supersedes the status notes below)

**Owner decisions applied.** Blueprint v1.1 records React + TypeScript, the 60 s interpreter startup allowance, Run-only execution with explicit result sharing, and a fresh environment for every Run (PROJECT_BLUEPRINT.md section 14; PDF regenerated, 13 pages). LangChain `ChatOpenAI` (langchain-openai 1.8.8) now connects to the OpenAI-compatible Hugging Face router; Hugging Face stays the provider and `Qwen/Qwen3-235B-A22B-Instruct-2507` the configured model. `huggingface-hub` was unused and is removed from pyproject.toml and uv.lock. Git commits are deferred by the owner.

| Area · phase | Root cause | Change | Paths |
| --- | --- | --- | --- |
| Model adapter · P4 | Raw HTTP call; LangChain only wrapped it; no structured prompt | ChatPromptTemplate → ChatOpenAI (base_url router.huggingface.co/v1, SecretStr token, chat-completions API, 45 s timeout); token read at call time from the backend environment only | backend/app/model.py |
| Reply parsing · P4 | `model_validate_json` on the raw reply failed on fences or prose; no retry | Fence/prose-tolerant parsing, incremental streaming of the `message` field, exactly one format-repair retry | backend/app/agent.py |
| Streaming · P4/P5 | Assistant intro arrived as one block | assistant.delta now streams as the JSON reply arrives | backend/app/agent.py |
| Repair message · P4/P5 | Repair text was concatenated onto the first answer ("…run it.This revision…") | Paragraph break before repair text and follow-up explanations | backend/app/agent.py |
| Conversation memory · P3/P4 | Graph rebuilt every turn; explanations never entered history | One graph per session; earlier turn checkpoints deleted; history keeps learner, assistant, code and explanation (16 entries) | backend/app/sessions.py, routes.py |
| Duplicate ledger · P3 | Session closed with an error after 2,048 events | Bounded ledger: oldest IDs age out | backend/app/sessions.py, routes.py |
| Errors · P4 | Error type inferred from message text | Typed MissingToken and timeout messages; logs record only turn ID and exception class | backend/app/routes.py |
| Revisions · P5 | Every keystroke incremented the revision | A revision is sealed by Run or by applying an AI revision; the next edit opens one new revision | extension/src/store.ts, workspace.tsx, conversation.tsx |
| Traceback · P2 | Pyodide runner frames (_pyodide/_base.py) preceded the learner's frame | Traceback starts at solution.py, as in CPython | extension/src/sandbox/worker.ts |
| CI · P7 | Native panel tests required Google Chrome; CI installs only Chromium | CODEPILOT_BROWSER_CHANNEL (chrome locally, chromium in CI) | extension/scripts/open-workspace.mjs, .github/workflows/check.yml |
| Workflow evidence · P5/P7 | No test covered Generate → Correct → Rerun in the native panel | New native side-panel workflow test with screenshots | extension/tests/native-workflow.spec.ts, native-panel.mjs |
| Documentation · P1 | README.md was empty | Install, configuration, pairing, build, tests, Compose, limits, rollback | README.md |

**Checks run (Windows 11, Node 24.13.1, Python 3.12.16, uv 0.13.13, Chrome 158 / Playwright Chromium 1194).**

- Baseline before changes: backend 8 passed, 1 skipped; extension unit 3 passed.
- Backend `pytest -q`: 13 passed, 1 skipped (opt-in live test). New: fenced/prose reply, one-retry cap, router configuration without exposing the token, bounded ledger, history with explanations and checkpoint cleanup, repair paragraph.
- Extension `npm test`: 4 passed (new revision-sealing test). `tsc --noEmit` clean; `npm run build` passed with integrity-checked runtime.
- Full Playwright suite, packaged extension, fixture inference, real Pyodide: **7 passed (3.0 min)** — context capture, native workflow, native workspace, release flow, runtime isolation/limits (offline, fresh globals/files, no js.fetch/chrome/indexedDB, traceback, output limit, timeout, 256 MiB memory limit, recovery), sandbox CSP blocking the loopback API, cancel/draft restore at 360 px. Tracebacks now asserted to start at solution.py with no Pyodide frames.
- Native side panel workflow (toolbar-opened SIDE_PANEL context): Generate `print(4 / 0)` → Run → python_error traceback → Explain (observed result sent as run.result) → one repair proposal → Apply revision → Rerun `2.0` → Explain → Edit to read stdin `9` → Run `4.5` → Explain; run history shows revisions 1, 2, 3. Screenshots: output/playwright/workflow/01–05.
- Observation: one run printed a Pyodide console line "Error thrown in read:" during the runtime test without affecting results; it did not recur when that test was rerun alone.

**Live Hugging Face attempt (8 December 2026).** The owner added HF_TOKEN to .env (verified present and git-ignored without printing it). `CODEPILOT_LIVE=1 pytest -k live` reached https://router.huggingface.co/v1 through LangChain ChatOpenAI and failed with HTTP 402: "Purchase pre-paid credits to continue using Inference Providers. Alternatively, subscribe to PRO to get monthly included credits." The token authenticated (whoami 200, fine-grained, non-PRO account). The model metadata lists Qwen/Qwen3-235B-A22B-Instruct-2507 as live at the deepinfra and parasail providers. Provider failures now map to specific learner messages (401/402/403/404/429/5xx) without exposing response bodies or credentials; backend suite 14 passed, 1 skipped. Live generation, quality and latency remain unverified until the account has Inference Providers credit. The owner removed Docker from the current scope; a Render deployment is to be prepared only on the owner's instruction.

**Provider fallbacks (owner decision, 8 December 2026).** Hugging Face stays primary; Google Gemini and then OpenRouter are tried on HTTP errors (including 402), connection failures or timeouts before any text has streamed; with none available the turn ends with "No AI model is available right now. You can still write, edit and run your own Python code in the editor." Providers without a key are skipped. Per-provider timeout 30 s with no automatic retries (the fallback replaces them); turn limit raised from 90 s to 150 s to cover three attempts. /healthz adds ai_available and the names of configured providers. Panel disclosure text names all three providers. Paths: backend/app/model.py, config.py, routes.py, main.py, tests/test_agent.py, tests/test_protocol.py, extension/src/conversation.tsx, .env.example, README.md, PROJECT_BLUEPRINT.md. Backend suite: 14 passed, 3 skipped (one opt-in live test per provider). Live Gemini and OpenRouter checks await the owner's keys.

**Live provider checks (8 December 2026, owner keys in .env, verified present without printing).** `CODEPILOT_LIVE=1 pytest -k live`, one request per provider for a Python program summing 19 and 23: Hugging Face Qwen3-235B failed with 402 (account credit); Google Gemini gemini-2.5-flash passed (10.0 s first call, 1.5 s on rerun); OpenRouter google/gemma-4-31b-it:free returned 429 "Provider returned error" (busy free upstream). A probe showed other free OpenRouter models answering, so the OpenRouter default became `openrouter/free` (OpenRouter's router to an available free model); it then passed in 2.9 s. The real chain with only HF configured logged "Provider huggingface unavailable (APIStatusError 402)" and ended with the no-model message. The live native side-panel workflow test (tests/live.spec.ts) was written but not yet run: Windows reported about 210 MB of free commit memory and Node.js aborted with out-of-memory before starting.

**Live browser verification (8 December 2026, after the owner freed memory: about 3 GB free commit).** `CODEPILOT_LIVE=1 npx playwright test` against the real API (app.main:app) and real Pyodide. Every agent turn logged "Provider huggingface unavailable (APIStatusError 402)" and was answered by Gemini (turns 1.6–9.4 s).

- First live run: the standalone-panel test passed (42 printed and explained). The native workflow failed on a real defect: Gemini generated a program that replaced `sys.stdin` with hard-coded sample input, so the learner's Input box was ignored (stdout listed 5, 10, -3 and 12 instead of 42). Root cause: POLICY told the model to always add "a small driver" with examples. Fix: backend/app/prompts.py now requires programs that read input to use real stdin, never replace or simulate it, and to put sample input in the message; the driver rule applies only to programs without input.
- After the fix, both live tests passed (2 passed, 1.1 min). Native side panel: Generate (stdin-reading sum program; the message suggested sample input lines) → Run with stdin 19/23 → stdout `42` → Explain (Gemini described the observed success) → learner edit with an unclosed parenthesis → Run → python_error → Explain (Gemini identified `SyntaxError: '(' was never closed` on line 2) → Correct → Rerun with stdin `19 23` → `21.0`. Run history: revisions 1, 2, 3. Screenshots: output/playwright/live/01–06.
- Observations: explanations sometimes use Markdown backticks although POLICY asks for plain text (cosmetic). On Windows the API log may print a ConnectionResetError from asyncio when the test browser closes its socket; it occurs at teardown and does not affect results.
- Backend suite after the prompt change: 14 passed, 3 skipped.

**Still open.** HF live generation (account credit; fallbacks verified), Render deployment (owner to instruct), hosted CI run, Git baseline commit, release archive and tag. Docker is out of scope by owner decision. and the Compose runtime run, a hosted CI run, Git baseline commit, release archive and tag.

---

> **Earlier status note (8 December 2026).** This note supersedes older status statements below where they describe the browser issue or release readiness. The “Learning lists” document was the P6 Playwright fixture, not a production entry page. The toolbar handler and P6/native-panel tests were corrected; the extension rebuilt and the two focused post-fix Playwright checks passed in 11.9 seconds. A separate native Chrome demonstration completed Python in packaged Pyodide. The earlier four-test run (2 passed, 2 failed) used the former 20-second cold-start deadline; the owner approved a 60-second startup allowance while Python execution remains capped at 5 seconds. The complete suite has not yet been rerun after that change. Hugging Face live inference and Compose runtime verification remain pending at the owner's request. README.md is empty, no successful CI run/release archive/tag is recorded, and Git currently has only README.md tracked while the implementation is untracked. See docs/implementation-report.md for the detailed as-of snapshot and file register.

## Browser incident · “Learning lists”

Reproduced the original P6 test in Google Chrome 158.0.8127.38. Playwright created an about:blank tab and populated it with tests/fixtures/tutorial.html. Its document title was “Python lesson”, its heading was “Learning lists”, and its code sample was static text. The linked-list description and list-summation example in that fixture were inconsistent. The capture test subsequently focused a standalone extension tab and accepted the presence of a preview label, even when capture fell back to an empty paste field.

The production package has two HTML documents, panel.html for the workspace and sandbox.html for the execution frame. The lesson is absent from the packaged HTML and JavaScript. Invoking Chrome's toolbar action opened an extension context of type SIDE_PANEL without changing the active lesson. The original automatic toolbar behavior also left the lesson URL inaccessible in the activeTab test. The revised service worker handles the action click directly and opens the side panel during that gesture. Permissions remain scoped to activeTab and the local backend.

Updated the P6 exercise to explain list summation, distinguished an empty paste fallback from a captured excerpt, and excluded focused form fields from selection capture. The new local workspace launcher opens a dedicated Chrome window through the toolbar action. The test fixture has no part in that launcher.

After rebuilding, the two focused Playwright tests (context.spec.ts and native-workspace.spec.ts) passed in 11.9 seconds. They verified the native panel origin, exact selected text, host DOM and input styling, input privacy, CodeMirror, stdin, actual Python stdout, and placement of the explanation. The explanation test used deterministic inference through FastAPI.

The separate visible demonstration used the production native API and real Pyodide. A Python traceback was displayed, then the edited word-count program read `red blue red` and printed `red: 2` and `blue: 1`. Screenshots of the actual panel are under output/playwright/workspace/. Live hosted inference remains pending without HF_TOKEN. Release qualification and Docker runtime verification remain paused for review.

**Stage: integrated prototype in release verification (P7).** The repository contains the extension, WASM guest, FastAPI service, agent, deployment recipe and tests. A complete browser acceptance pass is outstanding. Hosted inference and running Compose are deferred by the project owner.

| Area | Implemented | Observed evidence |
| --- | --- | --- |
| P1 · Foundation | Shared JSON Schema, MV3 shell, FastAPI health endpoint, npm and uv locks | Separate clean source copy installed dependencies from both locks, passed unit tests and built the extension. |
| P2 · Execution | Fresh sandbox frame and worker, bundled Pyodide, stdin, output, traceback, stop, timeout, 256 MiB WASM linear-memory cap | Earlier packaged Chromium test passed real offline Python, clean variables/files, scoped JS bridge, output limit, infinite-loop timeout, memory error and a subsequent successful run. |
| P3 · Transport | Origin and Host restrictions, pairing, single-use WebSocket tickets, event validation, duplicate handling, ordered replay and idle expiry | Native API tests passed unauthorized requests, wrong credential/origin, reused ticket rejection, reconnect replay, duplicate submit, expiry and deletion. |
| P4 · AI | Configurable Hugging Face router adapter, LangChain runnable and artifact tool, LangGraph checkpoints, explicit run review and one proposed repair | Deterministic graph tests passed explanation-only, Python-only messaging, artifact generation and bounded repair. The public HF catalog listed Qwen/Qwen3-235B-A22B-Instruct-2507. Live generation, cost, quality and latency remain unmeasured. |
| P5–P6 · Learner experience | React sidebar, CodeMirror Python editor, local reruns, stdin, revision history, copy, Run/Stop, apply/keep, conversation restore, selection and page-text preview | Browser tests passed cancellation, switching/restoring a draft, narrow-panel width, visible excerpt filtering, exact selection and removing the attachment. |
| P7 · Packaging | Local runtime assets and notices, backend Dockerfile, Compose, CI workflow, native and live smoke test entry points | Compose CLI v2.39.4 accepted the configuration. npm audit reported zero advisories after dependency updates. CI and a running container have no recorded pass. |

## Test accounting

- The backend suite passed 8 tests, with 1 opt-in hosted-model test skipped.
- The extension unit suite passed 3 tests. The clean-source install reproduced these test counts.
- The last complete four-test Playwright suite passed 2 and failed 2. Both failures occurred during interpreter initialization at the previous 20-second startup deadline. The integrated test reached the connected API, generated a fixture AI artifact and displayed its source. The full edit/run/explain sequence did not reach a passing assertion.
- A separate diagnostic browser run printed 123 and finished in 12.9 seconds. A later diagnostic could not launch Chromium because Windows reported its paging file was too small (0x5AF). That run did not reach the application.
- The approved startup budget is now 60 seconds. User Python still has 5 seconds. Browser qualification under this setting remains outstanding, including the newly added registered-side-panel and online CSP checks.

## Files and ownership

The root README documents installation, environment, commands and package layout. AGENTS.md points future editors to the blueprint and this record. The initial design remains in PROJECT_BLUEPRINT.md and output/pdf/PROJECT_BLUEPRINT.pdf. The two implementation choices that supersede the planning baseline are user-initiated execution with explicit result sharing, and the 60-second startup budget. React/TypeScript implements the conversation and editor components.

The API work is in backend/app (configuration, routes, protocol, sessions, agent, model, prompts and artifact tools). The extension UI and transport are in extension/src. Its sandbox subtree separates the trusted controller, unique-origin frame and guest worker. The contracts directory holds the schema and shared examples. Backend and browser test directories contain deterministic fixtures and opt-in live tests. The deployment inputs are compose.yaml, backend/Dockerfile, its build-context ignore file and .github/workflows/check.yml.

## Handoff

The local checkout has a private ignored .env with a generated pairing secret. HF_TOKEN remains operator-supplied. The backend runs natively on loopback. Its test-only inference adapter lives under backend/tests and is excluded from the image. The unpacked extension build lives in extension/dist. A tagged release, final release archive, live-model acceptance and a running Compose deployment have not been produced. The remaining local gate is a full packaged Playwright pass with sufficient Windows paging capacity.
