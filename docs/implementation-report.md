# CodePilot AI — implementation progress report

**Snapshot date:** 8 December 2026  
**Repository:** D:/CodePilot  
**Purpose:** Handoff record of the work present in the repository, its evidence, and the work still required. The planned product design remains the separate canonical blueprint in PROJECT_BLUEPRINT.md and output/pdf/PROJECT_BLUEPRINT.pdf.

## Executive summary

CodePilot is an integrated prototype of a Chrome learning workspace. The project now contains a Manifest V3 extension with a native side panel, a CodeMirror Python editor, a browser-local Pyodide runner, a loopback FastAPI service, conversation and run session handling, a LangChain/LangGraph agent path, a Hugging Face adapter, shared event schemas, Compose packaging, CI configuration, and backend/extension/browser tests.

The serious “Learning lists” browser issue was traced to the P6 Playwright tutorial fixture. It was not the extension's entry page, a production route, or a page navigated to by the extension. The fixture content was inconsistent with its code, and an older context test could pass after falling back to an empty attachment field. The fixture and assertions are now corrected. Chrome opens the CodePilot extension in its own native side panel; the active lesson tab remains on its original URL. The focused post-fix browser checks passed and a separate visible demonstration ran a real Python program in Pyodide.

The project is at **integrated prototype / release verification in progress (P7)**. It is not yet a qualified release. The full Playwright suite has not been rerun after the startup-budget change and browser-incident fixes. Hosted Hugging Face inference and Docker Compose runtime checks are pending by the owner's choice. The README is currently empty. Git reports the implementation as untracked working-tree files; there is no implementation commit or release tag recorded.

## Product problem and agreed scope

Learners often receive code in a separate chat, then need to copy it into another tool, supply input, run it, and connect the output back to the explanation. CodePilot puts the editable program and its observed result next to the learning conversation so the learner can revise and rerun it.

The release target in the blueprint is one learner using desktop Chrome, a local API service, hosted Hugging Face inference, and Python-only execution in an isolated browser sandbox. The core flow is: open the CodePilot side panel, attach selected or pasted lesson context, ask for help, edit a Python draft, provide stdin, explicitly run it, inspect output or traceback, and request an explanation of the observed result.

Scope boundaries remain: no C++ or Java runner, general autonomous browsing, arbitrary package downloads, RAG/vector storage, video OCR, account automation, credentials, private API discovery, online-judge submission, multi-user hosting, or Chrome Web Store publication. Python executes only after the learner presses Run. Hosted model calls are backend-only; the Python guest has no extension API or generic RPC capability.

## Planned design and actual architecture

The authoritative plan is PROJECT_BLUEPRINT.md, with the 13-page shareable edition at output/pdf/PROJECT_BLUEPRINT.pdf. It defines product scope, the learner flow, architecture, sandbox boundary, API/event contracts, data lifecycle, milestones P0–P7, acceptance gates, file inventory, and file owners. This report records implementation evidence; it does not replace or silently revise that baseline.

Implemented request and execution path:

1. The Chrome toolbar action opens extension/panel.html in Chrome's native side panel.
2. The panel captures a selected snippet or bounded visible text only after a user gesture. The learner previews or removes it before sending.
3. The extension sends session and turn events to the loopback FastAPI service. REST manages sessions; an authenticated WebSocket carries turn events and execution handoffs.
4. LangGraph routes the conversation and can ask the panel to run an artifact. LangChain connects model/tool behavior; the Hugging Face adapter supplies hosted inference when configured.
5. A local panel controller sends a bounded source/stdin snapshot through a private message channel into a unique-origin sandbox frame and worker. Pyodide runs the Python code in the browser. Results return to the panel and may resume the agent for an explanation.
6. The workspace stores drafts, revisions, and bounded results in browser session storage. Backend conversation state is in memory and expires.

The extension manifest scopes permissions to sidePanel, activeTab, scripting, storage, and the configured loopback service. The sandbox CSP blocks network connections and external script sources; runtime assets are packaged locally and integrity checked. Compose publishes the API only on loopback and configures a read-only container with dropped capabilities and a memory limit. These are implemented boundaries; a running Compose deployment still needs verification.

## Browser incident investigation and resolution

**What was displayed.** The document with title “Python lesson” and heading “Learning lists” was extension/tests/fixtures/tutorial.html, a local page loaded by the P6 Playwright context test. It was a fixture page in the active lesson tab, not the CodePilot interface. Its code printed sum([1, 2, 3]), but its description claimed the task was linked lists. The mismatch was fixture content, not a model-generated lesson.

**What opened it.** Playwright's test created/navigated the lesson tab and supplied the fixture HTML. The older test also inspected a standalone extension tab and accepted an attachment preview label even when capture had produced an empty paste fallback. This made the test weak evidence for actual toolbar behavior.

**Production entry point check.** The packaged extension uses panel.html as the side-panel entry and sandbox.html only as the Python guest frame. The tutorial fixture is in the test tree and is not a production page or extension entry point. A real Chrome toolbar action now opens the registered extension URL in a SIDE_PANEL context. The lesson tab remains at its original URL and its DOM, input value, and computed input styling remain unchanged.

**Underlying fixes.**

- The service worker handles the actual toolbar click by calling Chrome's sidePanel API. Automatic action-click panel opening is disabled so the click handler can use the user gesture for activeTab access.
- The fixture now has a Python-list summation title and description matching its code.
- A focused host form field does not get misreported as selected lesson text. When there is no valid selection, the UI clearly asks the learner to paste an excerpt.
- The new launcher opens a dedicated Chrome profile, triggers the extension toolbar action, and checks the native SIDE_PANEL context. It does not use the learner's everyday profile.
- The new browser checks inspect the real extension panel, active tab URL, host DOM/input/style, selected text, visible-text privacy filtering, CodeMirror editor, stdin, Run action, real Python output, and explanation placement.

**Post-fix evidence.** The extension build completed. The two focused Playwright checks passed in 11.9 seconds. One exercised active-tab context capture and privacy/style integrity; the other exercised the native CodePilot panel, CodeMirror, stdin, a Pyodide result of 14 from input 7, and explanation placement. The test provider was deterministic through FastAPI. This proves the focused path; it does not prove the full suite or live hosted inference.

## Milestones and current state

| Phase | Work present | Evidence and remaining condition |
| --- | --- | --- |
| P0 Planning | Scope, architecture, interfaces, lifecycle, milestones, paths, roles and acceptance criteria in Markdown and PDF. | Complete. Blueprint PDF is 13 pages and was previously rendered and checked against the Markdown. |
| P1 Foundation | Shared JSON Schema, MV3 shell, FastAPI health endpoint, dependency manifests and lockfiles. | Clean-copy locked install, extension build and backend tests were previously recorded. README still needs content. |
| P2 Python runtime | Packaged Pyodide, sandbox page/frame/worker/controller, stdin/stdout/stderr, traceback, timeout/stop, output/source limits, runtime integrity checks and license notices. | Earlier packaged Chromium runtime coverage passed real offline Python and isolation/limit scenarios. Current full browser qualification should be rerun after recent changes. |
| P3 Sessions and transport | Pairing, loopback origin/host restrictions, scoped sessions, one-use socket tickets, schema validation, replay, deduplication, cancellation and idle cleanup. | Backend suite: 8 passed, 1 live-model test skipped. |
| P4 Agent | LangGraph graph/checkpoint flow, LangChain model/tool adapter, Hugging Face configuration, artifact handling, bounded repair and evidence-aware explanation. | Deterministic agent tests passed. Hosted model call/quality/latency are unmeasured because no HF_TOKEN was configured. |
| P5 Workspace | React panel, CodeMirror, transcript/composer, Run/Stop, stdin, output history, revisions, session state and explanation UI. | Extension unit suite: 3 passed. Native workspace run showed a Python error, an edited program, then successful output. |
| P6 Page context | User-invoked selection and visible-text extraction, preview/removal and paste fallback. Corrected tutorial fixture and stronger context checks. | Focused native Chrome context test passed; privacy filtering and unchanged host page verified. |
| P7 Packaging/release | Backend Dockerfile, Compose, CI workflow, runtime licenses, extension build and local Chrome launcher. | Compose configuration validated by CLI; runtime not launched. Full post-fix browser suite, hosted-model smoke, release archive and final release gate remain outstanding. |

## Verification and dependency record

Results recorded before this report:

- Backend: 8 passed, 1 skipped. The skipped case is the opt-in live hosted-model smoke.
- Extension unit tests: 3 passed.
- Clean source-copy reproduction: npm and uv installed from their lockfiles; the extension built; backend and extension unit counts matched the above results.
- Extension build after the browser incident changes: passed.
- Focused Playwright after the incident changes: 2 passed in 11.9 seconds.
- Visible native Chrome demonstration: the UI displayed a Python traceback for a deliberate error. After editing, Pyodide ran the word counter with stdin “red blue red” and printed “red: 2” and “blue: 1”. Recorded run time was about 1.9 seconds.
- Earlier full four-test browser run: 2 passed and 2 failed when cold Pyodide initialization exceeded the then 20-second limit. The owner then approved up to 60 seconds for interpreter startup while keeping user code capped at 5 seconds. The focused post-change tests passed, but the full suite has not yet been rerun.
- npm audit: the last recorded run after dependency upgrades reported zero advisories. It was not rerun for this report.
- Docker Compose CLI accepted the configuration. Docker Desktop/runtime verification remains pending as explicitly selected by the owner.
- CI workflow exists, but no successful hosted CI run is recorded.
- The Hugging Face model is configured as Qwen/Qwen3-235B-A22B-Instruct-2507 with provider auto. No live token is configured; the owner chose to leave live inference pending.

The lockfiles resolve the JavaScript and Python dependency graphs for reproducible installs. “Resolved” here means locked and locally installable; release-wide operational readiness is still open because container execution and live model access are pending, and the full current browser suite has not passed as a recorded run.

## Technology stack: plan and implementation

The left column is the stack as specified in the design blueprint. The right column records the implementation currently present.

| Layer | Planned in the blueprint | Present implementation |
| --- | --- | --- |
| Browser UI | Chrome Extension Manifest V3 sidePanel, TypeScript, Vite, plain DOM components, Chrome scripting/activeTab/storage | MV3 side panel, TypeScript, Vite, React 19.2.6, Chrome APIs |
| Code editor | CodeMirror 6 with Python syntax | CodeMirror 6.0.1 and @codemirror/lang-python 6.2.1 |
| Backend | Python 3.12, FastAPI, Uvicorn, Pydantic, REST and WebSocket | FastAPI, Uvicorn, Pydantic, HTTPX, JSON Schema validation |
| Agent framework | LangChain tools/model adapter and LangGraph state graph/checkpointer | langchain-core and langgraph with an in-memory session graph |
| LLM provider | Hugging Face hosted chat inference; configurable model/provider | huggingface_hub adapter; default Qwen/Qwen3-235B-A22B-Instruct-2507, provider auto; live call pending |
| Python sandbox | Locally packaged Pyodide in a disposable worker inside a manifest sandbox page | Pyodide 0.27.7 and WebAssembly, isolated frame/worker, integrity-checked packaged assets |
| Browser automation | Playwright for isolated test browser; Chrome extension APIs for production tab context | Playwright Test 1.56.1 plus a dedicated Chrome profile/native side-panel inspector |
| Transport and contracts | REST lifecycle, WebSocket event streaming, shared JSON Schema | REST + WebSocket, schema in contracts/events.v1.json |
| State | LangGraph checkpoint and session state; browser session storage | in-memory backend graph/session state and chrome.storage.session |
| Packaging | Dockerfile and Docker Compose for backend | backend Dockerfile, root compose.yaml; config validated, runtime pending |
| Verification | Pytest, Vitest, Playwright; deterministic fixtures and opt-in hosted smoke | pytest, Vitest, Playwright; deterministic fixture API; live test opt-in |
| Dependency management | npm lockfile and uv/uv.lock; Node.js 22 LTS line proposed in original blueprint | package-lock.json and uv.lock; recorded environment Node 24.13.1, npm 11.8.0, Python 3.12.16 |

Two implementation choices are material to conformance: the UI is implemented in React although the original blueprint names plain DOM, and the approved cold-start budget is 60 seconds although the planning proposal was 20 seconds. User Python remains limited to 5 seconds. These are recorded implementation choices; the canonical design PDF remains unchanged.

## File inventory, responsibilities, and accountable role

The role labels follow the blueprint: AR = architecture/project design, QA = quality/release, API = backend, AI = agent/model, UI = extension interface, RT = Python runtime. The role is accountable for the primary behavior, even when one engineer performs multiple roles.

### Root, contracts, and documentation

| Path | Role | Responsibility |
| --- | --- | --- |
| PROJECT_BLUEPRINT.md | AR | Canonical scope, architecture, data boundaries, lifecycle, milestone plan, file register and acceptance criteria. |
| output/pdf/PROJECT_BLUEPRINT.pdf | AR | Shareable 13-page rendering of the planned design. |
| AGENTS.md | AR | Requires future editors to read the blueprint and release record, match changes to scope, and run Python only after an explicit Run action. |
| README.md | QA | Intended installation, configuration, build and verification guide. Currently empty; documentation gap. |
| .gitignore | QA | Excludes local secrets, dependencies, caches, generated packages and test artifacts. |
| .env.example | API | Names local configuration fields and leaves secrets empty. |
| compose.yaml | QA | Defines loopback-only API service, container hardening, temp filesystem, and memory limit. |
| .github/workflows/check.yml | QA | Defines locked backend/extension/browser checks, Compose health check, and extension artifact upload. |
| contracts/events.v1.json | AR | Shared request, WebSocket event, sandbox message, enum, and payload validation schema. |
| contracts/examples.json | AR | Canonical shared valid and invalid protocol examples. |
| docs/release-record.md | QA | Chronological milestone evidence, dependency decisions, test outcomes, and open release gates. |
| docs/implementation-report.md | QA | Snapshot report source for this handoff and its PDF. |

### Backend

| Path | Role | Responsibility |
| --- | --- | --- |
| backend/pyproject.toml | API | Python baseline, runtime/dev dependencies, and pytest settings. |
| backend/uv.lock | API | Exact resolved Python dependency graph. |
| backend/Dockerfile | QA | Builds the API image from the locked environment and runs the service as a non-root user with health check. |
| backend/Dockerfile.dockerignore | QA | Restricts the root-context files included in the API image build. |
| backend/app/__init__.py | API | Marks the backend application package. |
| backend/app/config.py | API | Loads model, origin, and session configuration from environment. |
| backend/app/main.py | API | Creates FastAPI app, middleware, lifespan cleanup, and health endpoint. |
| backend/app/protocol.py | API | Validates network event envelopes against the shared schema. |
| backend/app/routes.py | API | Implements session lifecycle, auth, WebSocket validation/dispatch, replay and graph invocation. |
| backend/app/sessions.py | API | Owns session state, tickets, graph/checkpointer lifecycle, replay buffer and expiry. |
| backend/app/agent.py | AI | Defines graph state, intent routing, artifact flow, run-result resumption, and bounded repair. |
| backend/app/model.py | AI | Adapts Hugging Face chat inference for the agent and normalizes provider behavior. |
| backend/app/prompts.py | AI | Defines system and task prompts for code artifacts and evidence-aware explanations. |
| backend/app/tools.py | AI | Declares typed agent-facing context, artifact, and execution-request tools. |
| backend/tests/fixture_api.py | QA | Provides deterministic API/inference behavior for browser tests. |
| backend/tests/fixtures/turns.json | QA | Supplies reusable fixture turns and expected deterministic results. |
| backend/tests/test_protocol.py | API | Checks schema examples, validation errors, and API readiness behavior. |
| backend/tests/test_sessions.py | API | Checks auth, ownership, tickets, expiry, replay, duplicates, cancellation and cleanup. |
| backend/tests/test_agent.py | AI | Checks graph paths and deterministic agent behavior; hosts the opt-in live smoke. |

### Extension, runtime, and browser tests

| Path | Role | Responsibility |
| --- | --- | --- |
| extension/package.json | UI | Defines extension dependencies and build, unit, browser, and workspace commands. |
| extension/package-lock.json | UI | Pins JavaScript dependencies for reproducible install. |
| extension/tsconfig.json | UI | TypeScript compiler settings. |
| extension/vite.config.ts | UI | Builds the panel, service worker, sandbox entries, and schema validator. |
| extension/manifest.json | UI | Declares MV3 entry points, permissions, host access, and separate extension/sandbox CSP. |
| extension/panel.html | UI | Mount point and local script entry for the side-panel application. |
| extension/sandbox.html | RT | Manifest sandbox page for isolated execution. |
| extension/src/background.ts | UI | Responds to the toolbar gesture and opens the native side panel. |
| extension/src/panel.ts | UI | Boots the panel and coordinates store, transport, UI and execution controller. |
| extension/src/client.ts | UI | Pairs with the backend, opens authenticated WebSockets, reconnects, and sends/receives events. |
| extension/src/content.ts | UI | Extracts selected or visible page text under user-gesture scope and filters form/hidden content. |
| extension/src/protocol.ts | UI | Exposes extension-side event validators and protocol types. |
| extension/src/conversation.tsx | UI | Renders conversation, explanations, attachment review, composer and send actions. |
| extension/src/workspace.tsx | UI | Renders CodeMirror source, Python Run/Stop, stdin, revision history, and output. |
| extension/src/store.ts | UI | Maintains conversation drafts, revisions, results and browser-session persistence. |
| extension/src/styles.css | UI | Styles the narrow side-panel layout, focus, editor, conversation and result states. |
| extension/src/sandbox/controller.ts | RT | Validates source/stdin, checks runtime assets, owns run timing, output limits and teardown. |
| extension/src/sandbox/frame.ts | RT | Creates a worker from the sandbox frame and relays the one-use private channel. |
| extension/src/sandbox/worker.ts | RT | Boots Pyodide, binds input/output, evaluates one source snapshot and reports terminal status. |
| extension/scripts/bundle-runtime.mjs | RT | Copies pinned Pyodide runtime files and licenses, verifies runtime completeness/integrity. |
| extension/scripts/open-workspace.mjs | QA | Starts isolated Chrome and opens the actual extension through the toolbar action. |
| extension/licenses/CPYTHON.txt | RT | Bundled runtime license notice. |
| extension/licenses/PYODIDE.txt | RT | Pyodide license notice. |
| extension/playwright.config.ts | QA | Configures fixture API, Chromium profile, timeouts and opt-in live test mode. |
| extension/tests/browser.ts | QA | Shared browser test utilities and panel helpers. |
| extension/tests/native-panel.mjs | QA | Inspects the extension's native Chrome SIDE_PANEL context through DevTools. |
| extension/tests/context.spec.ts | QA | Verifies toolbar side panel, unchanged lesson page, selected/visible text and privacy filters. |
| extension/tests/native-workspace.spec.ts | QA | Verifies native panel rendering, editor, stdin, Python output, and explanation placement. |
| extension/tests/runtime.spec.ts | RT | Exercises Pyodide execution, isolation, I/O, cancellation, resource/output bounds and failures. |
| extension/tests/workspace.spec.ts | QA | Exercises user-facing edit, execution and workspace flows. |
| extension/tests/release.spec.ts | QA | Exercises packaged release acceptance paths. |
| extension/tests/live.spec.ts | QA | Provides opt-in browser scenario against configured live inference. |
| extension/tests/protocol.test.ts | UI | Verifies extension protocol schema handling. |
| extension/tests/store.test.ts | UI | Verifies revisions, conversation state and store behavior. |
| extension/tests/fixtures/tutorial.html | QA | Test-only page fixture with a matching Python list-summation task, private form input, hidden text and transcript excerpt. |

### Generated evidence and local-only state

| Path or pattern | Responsibility / status |
| --- | --- |
| output/pdf/IMPLEMENTATION_PROGRESS_REPORT.pdf | Generated report PDF delivered with this handoff. |
| output/playwright/workspace/01-workspace.png | Initial real side-panel workspace screenshot. |
| output/playwright/workspace/02-python-error.png | Captured deliberate Python error and traceback. |
| output/playwright/workspace/03-edited-program.png | Edited source/stdin while the prior run remains in history. |
| output/playwright/workspace/04-python-output.png | Successful rerun with red: 2 and blue: 1. |
| extension/dist/ | Generated unpacked extension build; not source of truth. |
| extension/node_modules/, backend/.venv/ | Installed dependencies; recreate from locks. |
| .env | Ignored local configuration containing a generated pairing secret. Secret values are intentionally omitted from this report. HF_TOKEN is not configured. |
| .cache/ and browser profiles | Local tool/runtime/browser state, not product source or release deliverable. |
| extension/test-results/.last-run.json | Generated Playwright last-run marker. |

Git currently shows README.md as the sole tracked file and the implementation/configuration/documentation artifacts as untracked. This snapshot has no recorded implementation commit, release archive, or release tag.

## Lifecycle and remaining deliverables

The planned lifecycle remains: plan and freeze boundaries (P0), establish shared contracts and builds (P1), qualify the offline runtime (P2), prove session/transport behavior (P3), integrate and qualify the agent (P4), complete the learner workspace (P5), validate page context (P6), then verify packaging and release conditions (P7).

| Remaining item | Why it remains open | Completion evidence |
| --- | --- | --- |
| Full post-fix Playwright suite | Only two focused checks were rerun after the 60-second startup change. | Full registered browser suite passes on the packaged extension in the dedicated Chrome profile. |
| Docker Compose runtime | Docker Desktop was unavailable and the owner selected pending verification. | Build and start the service, pass health check, inspect loopback-only binding and stop cleanly. |
| Hosted Hugging Face smoke | No inference token is configured; the owner selected pending verification. | Explicitly enabled live test returns a valid response for the configured model and results are recorded without exposing the token. |
| README completion | README.md is empty. | Installation, pairing, configuration, build/test commands, known limits and recovery steps documented. |
| CI run | Workflow definition exists; no successful CI record is available. | Hosted workflow completes all declared checks and artifact upload. |
| Git handoff | Most implementation files are untracked. | Review intended files, commit the implementation baseline, and preserve generated/secret exclusions. |
| Blueprint stack reconciliation | Blueprint says plain DOM; implementation uses React. | Owner records whether React is accepted as implementation choice or requests convergence. |
| Release bundle and final gate | No archive/tag and full qualification is not complete. | Rebuild from locks, run all release checks, record versions/hashes, review package contents, and issue approved release artifact. |

## Handoff conclusion

The core user path is visible and integrated: CodePilot opens in Chrome's side panel, displays an editable Python workspace, accepts stdin, executes Python in local Pyodide, shows errors and output, and can place an explanation beneath a run in the deterministic test flow. The “Learning lists” problem was caused by a test fixture and an insufficient test assertion; the actual native extension path has now been directly verified.

The project has progressed beyond planning and component scaffolding into an integrated prototype. It has not crossed the release gate. The outstanding items above are the exact boundary between demonstrated local functionality and a release-qualified product. The next practical work is to complete the README and Git handoff, then run the full browser suite, followed by the owner-deferred live model and Compose runtime checks.
