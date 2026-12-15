# CodePilot AI

**Repository blueprint · v1.1 · 8 December 2026**

## 01 / Product and scope

A learner reading a problem or tutorial can get plausible code from a chatbot, yet still has to move it into an editor, supply an example and work out whether it actually ran. CodePilot puts that experiment inside the conversation. The learner can see the program, change one line, run it again and compare what happened.

**Release outcome.** In a Chrome side panel, a learner asks for help with a selected or pasted problem. The assistant writes a runnable Python example into an editable card. When the learner presses Run, it executes in a fresh WebAssembly environment, shows the actual output and, on request, explains the result below the editor. The learner can rerun an edit with one click and zero model calls.

| Commitment | Release boundary |
| --- | --- |
| User and setting | One learner, desktop Chrome, locally operated backend, hosted Hugging Face inference with Google Gemini and OpenRouter fallbacks. The first distribution is an unpacked extension and a Compose service. |
| Learning tasks | Explain a selection, generate a worked solution, run pasted Python, edit a draft, test examples and ask a follow-up. Example results apply only to cases actually exercised. |
| Language | Python is the sole execution language. On a request to execute another language the assistant says “Only Python code can be executed at the moment.” It may offer a Python translation for the learner to select. |
| Browser context | User-invoked access to selected text or a preview of visible problem/tutorial text, including a visible transcript excerpt. Pasting works on restricted pages. |
| Deferred ideas | C++ and Java runners, language switching, arbitrary package installation, RAG/vector storage, general web search, video OCR, account automation, credentials, private API discovery, online-judge submission, multi-user hosting and store publication. |

### How future work uses this document

Before **every edit**, read the current Markdown, find the requirement, milestone, owner and permitted path, and identify the acceptance check. Implement the smallest change covered by that entry. Record the check and outcome at handoff. A change to a boundary, public contract, dependency choice or planned path starts with a proposed blueprint diff and its impact. The project owner decides scope changes before implementation. Regenerate the PDF from the accepted Markdown whenever the baseline changes.

**Status.** v1.0 was the planning baseline for an empty project folder. v1.1 records three owner-approved implementation decisions (section 14). P1–P6 are implemented; P7 release verification is in progress and its evidence lives in docs/release-record.md. Role names identify responsibilities that one engineer can hold.

**Reading guide.** Pages 2–5 follow one learning session from the side panel through the sandbox and agent. Pages 6–8 specify the interfaces, data lifecycle and stack. Pages 9–13 are the implementation checklist, file ownership register and release tests.

## 02 / The learner’s workspace

The side panel stays open beside the lesson. Each code-producing turn owns an editable card. The introduction appears above it, its explanation below it, and the chat composer at the bottom. Previous cards remain readable while the learner switches between conversations.

```text
CodePilot AI                  Conversation: Linked lists
You     Solve this example and test it in Python.
AI      I’ll run the example with the two lists you supplied.
+-------------------------------------------------------+
| solution.py                  Python       [Run] [Copy] |
|  1  def add_digits(left, right):                       |
|  2      ...                                            |
| Input (stdin)    [editable multiline text]             |
| Output           [3, 2, 1]                             |
| Completed        Revision 1 / Run 1       [History]    |
+-------------------------------------------------------+
AI      The carry creates one extra digit in this example.
[Attach selection]   [Ask a follow-up...]         [Send]
```

**Interaction contract.** On a solve-and-test request, stream an introduction and create the card once. Python never runs automatically: the learner presses Run, the card shows startup/running status and bounded output, and the learner chooses Explain this run to share the observed result with the assistant, which attaches the explanation. Run sits at the top of the card and becomes Stop while active. Copy uses the current draft. Distinguish stdin, stdout and stderr with labels. An empty stdout is a valid result.

| Learner action | Observable behavior |
| --- | --- |
| Highlight a tutorial snippet | Attach shows the excerpt and page title for review or removal. A missing selection offers a visible-text preview or paste. Sending is explicit. |
| Paste code and choose Run | Run the exact draft with the supplied stdin. Show a Python traceback with line information on failure. Keep the editor available for correction. |
| Edit while a run is active | The active run keeps its input snapshot. Label its output with the old revision. The next Run uses the edited draft. |
| Ask AI to revise a dirty draft | Offer the proposed version with Apply or Keep draft. Previous versions and their observed results stay associated. |
| Ask for explanation alone | Answer in text. Create a card and execute only for a code/run task or an explicit Run action. |

**Visual checks.** At 360 CSS pixels the toolbar wraps, the editor scrolls horizontally and the composer stays reachable. Use visible keyboard focus, an editor exit shortcut, labelled controls, text status in addition to color and a polite announcement of completion. Preserve focus during streamed updates.

## 03 / System architecture

```text
Learner’s active tab                 Chrome extension / trusted panel
[selection or visible text] --(1)--> [preview + chat + CodeMirror]
                                           |                 |
                                  (2) ask / events     (4) run snapshot
                                           |                 v
Local Docker Compose service               |          [run controller]
[FastAPI / session registry] <-------------+                 |
         |         ^                              one-use message port
         v         |                                         v
[LangGraph] <-> [checkpoints]                  Chrome sandboxed frame
    |   |                                      [disposable worker]
    |   +--(3)--> [LangChain / Hugging Face]     [Pyodide / WASM]
    |                                                       |
    +-- request run --> panel <---- (5) output + result -----+
    +<-- result via panel; explain or repair --> chat
```

1. A gesture grants access to the active tab. A content script extracts the requested text. The learner previews the attachment. The page cannot issue a tool command.
2. The panel sends the turn to the loopback FastAPI service. FastAPI authenticates the session and routes the turn to a conversation-specific LangGraph thread. REST opens and closes sessions. WebSocket carries turn events.
3. LangChain supplies typed model inputs and tool schemas. Only the backend calls hosted models: Hugging Face first, then Google Gemini, then OpenRouter; with none available the turn reports that no AI model is available and the learner keeps manual editing and Run. LangGraph can request execution through a narrow tool and suspend until the panel returns a result.
4. The panel resolves the requested code revision or snapshots a manual edit. Execution starts only from the learner’s explicit Run gesture; the same controller then starts a fresh sandbox for either path. The panel owns deadlines and cancellation; the guest receives code, stdin and runtime bytes.
5. The panel displays bounded output and records the terminal status. When the learner chooses Explain for an agent-requested run, it sends the matching result to resume the graph. Manual reruns finish locally; a later follow-up includes the run the learner selects.

**Deployment choice.** Place Pyodide in the browser so manual reruns work after backend disconnection. Docker packages the API and agent together. Chrome loads a packaged extension with local runtime assets. Playwright operates a disposable test profile; production tab context comes through Chrome’s extension APIs. [Chrome side panel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel) · [Playwright extension testing](https://playwright.dev/docs/chrome-extensions)

## 04 / Execution and isolation

**Unit of execution.** One Run creates one frame, one worker, one Python interpreter, one in-memory filesystem and one immutable input snapshot. Immutable packaged runtime bytes may be reused. Variables, imports, files and stdin position start clean every time. Success, failure, timeout, cancellation and panel closure all converge on teardown.

| Stage | Owner and behavior |
| --- | --- |
| Admit | Trusted controller accepts Python, limits source to 64 KiB and stdin to 16 KiB, assigns a run ID and allows one active run per panel. A busy card cannot silently enqueue more work. |
| Bootstrap | Load pinned assets from the extension package. Transfer the verified loader/stdlib/WASM bytes into a unique-origin sandbox frame. Start a dedicated worker inside that frame; instantiate Pyodide with those bytes. No CDN or runtime package downloads. |
| Execute | Bind stdin from the multiline field, return EOF at exhaustion and stream stdout/stderr as text. Run the snapshot as solution.py so traceback lines match the editor. A small driver makes judge-style methods callable on supplied examples. |
| Bound | Budgets: 60 s interpreter startup (owner-approved after cold-start measurement; was 20 s), 5 s execution and 64 KiB combined output per run. The controller measures time outside the worker. At the output limit terminate with output_limit and retain the bounded prefix. Cap queues and message sizes at the receiver. |
| Finish | First terminal transition wins. Release ports, worker, frame and object URLs. Drop late messages. Preserve only the bounded result and source revision in conversation history. |

**Capability boundary.** The guest has Python’s JS bridge, so apply the restrictions to the worker host as well. The frame gets scripts and a unique origin with no same-origin grant. Apply a restrictive sandbox CSP, deny network connections and external scripts, and scope worker creation to the packaged bootstrap approach. Guest code never receives extension APIs, tab handles, auth tokens, persisted storage handles or a generic RPC bridge. The panel accepts only schema-checked output/status on the bound port; it renders all guest text as text. [Chrome sandbox pages](https://developer.chrome.com/docs/extensions/reference/manifest/sandbox) · [Chrome extension CSP](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy)

**Feasibility gate.** P2 must demonstrate offline boot with the chosen Pyodide build, enforced network denial including JS interop, reliable stop and disposal. Measure interpreter startup and memory on the target laptop. Target a verified 256 MiB WASM linear-memory ceiling through a compatible build. Browser-managed JS and renderer memory have a separate budget controlled by Chrome. Record the measured limits; if the required controls cannot be demonstrated, return to the owner for a runtime design decision before connecting the agent. [Pyodide workers](https://pyodide.org/en/stable/usage/webworker.html) · [Python compatibility](https://pyodide.org/en/stable/usage/wasm-constraints.html)

## 05 / The agent and its evidence

**Graph state.** A graph thread carries the session, turn, intent, approved context, current artifact revision, execution request ID, test expectations, bounded result, repair count and terminal reason. The checkpointer resumes a waiting graph after a matching result. A fresh run never resets the conversation thread. [LangGraph persistence](https://docs.langchain.com/oss/python/langgraph/persistence)

```text
accept turn -> classify intent and requested language
    explain only       -> explain -> finish
    other language/run -> Python-only response -> finish
    run pasted Python  -> preserve source -> request run --+
    solve or revise    -> generate -> validate artifact ---+
                                                          v
                 explain observed result <- evaluate <- await result
                                               |
                   one repair of AI draft <----+ failure on example
                        -> new revision -> request fresh run
```

**Tool contract.** The model can use the attached excerpt, propose a Python artifact and request a Python run for the current turn. A typed validator checks language, source length and revision. The execution tool emits a request; it cannot evaluate Python on the API host. Provider output, page text and program output are untrusted data. Tool routing and budgets belong to application code.

**When to repair.** A syntax/runtime error or a mismatch against a stated example permits one repair of AI-authored code. Preserve the original, show the failure and execute the new revision once. Stop on cancellation, timeout, missing result or exhausted budget. Pasted code runs verbatim; a suggested fix becomes a separate revision on acceptance.

**What the explanation can claim.** Report the selected input, observed output and any comparison with the expected answer. Distinguish a completed program from passing a named test. An unsupported import, unavailable runner or provider failure gets its own message. A provider outage after execution leaves the editor and result available. Stream user-facing answer text and status, and keep internal model deliberation out of the event log.

**Example release fixture.** For the linked-list exercise in the project notes, the Python driver builds the two lists and converts the result to digits. The recorded examples are [2,4,3] + [5,6,4] → [7,0,8], [0] + [0] → [0], and [9,9,9,9,9,9,9] + [9,9,9,9] → [8,9,9,9,0,0,0,1]. Claim “3 examples passed” only when all three comparisons succeed for the displayed revision.

## 06 / Interfaces and state ownership

| Interface | Version 1 contract |
| --- | --- |
| GET /healthz | Reports local service readiness and configured model ID. Secrets and learner content stay private. |
| POST /v1/sessions | Paired extension opens a session with a random ID, expiry and scoped credential. The API binds ownership and returns a one-use WebSocket ticket. |
| POST /v1/sessions/{id}/tickets | Authenticated reconnect issues another short-lived ticket. The client sends the ticket in the first socket frame and the server validates it before processing other frames. |
| WS /v1/sessions/{id}/events | Client sends turn.submit, run.result, turn.cancel and resume. Server sends assistant.delta, artifact.ready, run.requested, explanation.delta, turn.done and error. |
| DELETE /v1/sessions/{id} | Cancel outstanding work and purge checkpoints, event replay and session metadata. Repeating close is safe. |
| Panel ↔ sandbox | Private MessagePort with init/run, ready, stdout, stderr and terminal messages. Stop acts through the parent. Closing the port and disposing the frame ends access. |

**Envelope.** Every network event includes v, type, event_id, session_id, turn_id and payload. Server events add monotonically increasing seq per session. Artifact and run events include artifact_id, revision and run_id as applicable. run.requested includes source digest, stdin and limits. run.result echoes the run ID and digest with status, observed streams, duration_ms and truncation flag. Invalid payloads and mismatched ownership produce typed errors.

**Terminal statuses.** completed, python_error, timed_out, cancelled, output_limit, resource_limit and runtime_unavailable. Report resource_limit only on an identifiable resource failure. Unexpected renderer loss is runtime_unavailable. The backend treats returned results as learner-device evidence for this conversation.

**Retry and concurrency.** One active agent turn per conversation. Deduplicate submit and result using event_id/run_id. Resume after the last acknowledged seq; replay buffered events or return an expired state. The panel keeps a request ledger and resends a saved terminal result after reconnect. An interrupted run is marked interrupted in history and reported as cancelled when possible. Never silently execute a replayed request twice.

**Interrupted graph.** Persist the pending run ID and revision before publishing run.requested. Resume only on its first matching terminal result. Because the learner controls Run, the request stays open while the learner works; the server expires an unanswered request after the session idle deadline or when a newer turn starts, and reports a stale result as no longer current. If the learner changes the draft before an automatic run starts, preserve the edit and label the tested AI revision separately.

**Pairing.** Bind the API to loopback. On first setup the operator copies a locally generated pairing secret into the panel. Use it only for session creation, keep credentials in trusted session memory and validate Host and the configured extension Origin on HTTP and WebSocket. Reject unpaired clients and tickets used twice. Publish only the loopback port in Compose.

## 07 / Data lifecycle and operations

| Data | Authority, lifetime and disposal |
| --- | --- |
| Selected page text | Capture on gesture, strip form fields and hidden text, cap at 8 KiB, preview and discard on removal. Send only the approved excerpt and optional title. |
| Draft and result history | Panel owns source, revision, stdin and bounded run history. Keep in trusted chrome.storage.session across panel switches in the current browser session. Cap at 10 runs per card and 2 MiB total; evict oldest completed history first and surface quota errors. |
| Conversation graph | FastAPI owns an in-memory registry, per-thread LangGraph checkpointer and bounded replay buffer. Single API process. Idle expiry after 30 minutes; activity refreshes it. Explicit End and backend restart invalidate the server session. |
| Run state | Disposable worker owns Python globals and temporary files until completion. Parent owns the timer, source digest and terminal transition. Release resources on every exit path. |
| Model traffic | The answering provider (Hugging Face, Google Gemini or OpenRouter) receives prompt, approved excerpt, relevant source and bounded output needed for feedback. Show this boundary in setup and attachment preview. Provider retention depends on the selected service; record its terms before the first live trial. |
| Operations | Backend-only HF_TOKEN, GEMINI_API_KEY and OPENROUTER_API_KEY from the local environment. Log provider name, failure class and status, request IDs, action names, durations, counts and failure classes. Exclude source, page text, tokens, stdout and prompts from logs and traces. |

**Lifecycle.** Open panel → pair → create or resume conversation → attach or paste → ask → generate → run → review → edit/rerun → end. Switching conversations preserves drafts and associates late events with the original card. Closing the panel cancels its live execution. Reopening restores drafts from session storage and reconnects if the backend session still exists.

**Expiry and deletion.** Explicit End purges that conversation on both sides. An offline End deletes the local record immediately; the server expires the orphan at its idle deadline. After server expiry or restart, display the old local draft as disconnected and offer a fresh conversation. Closing Chrome clears browser-session storage. An expired checkpoint cannot resume an old run.

**Failure handling.** A denied tab permission leads to paste mode. A failed WASM load leaves code editable and marks execution unavailable. A model timeout ends that turn with a retry action. Surface partial output with its terminal reason. Cap automatic provider retries at one before any visible artifact or run request. Manual Run remains available whenever the packaged runtime loads.

## 08 / Technology and development environment

| Layer | Selection and build requirement |
| --- | --- |
| Browser | Desktop Chrome with MV3 sidePanel, scripting, activeTab and storage support. Limit host access to the configured loopback API. Use React with TypeScript, Vite and CodeMirror 6 with Python syntax. Bundle scripts locally. |
| Sandbox | Pinned Pyodide distribution, WASM engine in Chromium, disposable worker and manifest sandbox page. Bundle loader, standard library, required runtime assets and notices. Support the bundled standard-library subset and pre-supplied multiline stdin. |
| API | Python 3.12 project baseline, FastAPI, Uvicorn, Pydantic, one process. REST for lifecycle and WebSocket for ordered turn events. A JSON Schema is the source of truth for payloads. |
| AI | LangGraph state machine and in-memory checkpointer, LangChain prompt templates, Pydantic output parsing and tools, with langchain-openai ChatOpenAI pointed at the OpenAI-compatible Hugging Face router (Hugging Face remains the provider). Configure HF_MODEL_ID and provider explicitly; HF_TOKEN is read only by the backend from the ignored .env. Validate structured artifact output before rendering or running it. |
| Build | Windows/PowerShell development, Node.js 22 LTS line as proposed build baseline, npm lockfile, Python via uv and uv.lock, Docker Desktop with Linux containers and Compose. Choose compatible patch versions and record them at P1. |
| Verification | Pytest for API and graph, Vitest for extension logic, Playwright Test for a separate Chromium test profile, deterministic provider fixtures for CI. One explicitly enabled hosted-model smoke test before release. |

**Prerequisites and configuration.** The developer needs Chrome, Node/npm, Python/uv and Docker with Compose. Production execution needs the installed extension and its packaged assets; agent turns also need the running API, a configured HF token and model access. Keep real secrets in a local ignored environment file. Configure API port, allowed extension ID, model/provider and session TTL from the backend settings module.

**Planned developer entry points.** In extension/, npm ci and npm run build produce dist/ for Chrome’s Load unpacked action. In backend/, uv sync --locked and uv run pytest exercise the API and agent. At the repository root, docker compose up --build starts the local backend. Use npm test for extension unit checks and npm run test:e2e for the packaged Chromium flow. P1 introduces each command as its corresponding target becomes available.

**Provider selection gate.** Select an available coding-capable chat model on the operator’s HF account. Record the exact model/provider, supported output mode, sample quality, latency and terms in the README. Exercise explanation, runnable Python, malformed output and unsupported-language prompts. Validate client-side schema fallback for a provider without native structured output. [Hugging Face Inference Providers](https://huggingface.co/docs/inference-providers/en/index)

**Packaging gate.** The extension build must work from a clean checkout and copy the pinned runtime with verified integrity. Verify the archive contains no credentials, remote executable dependencies or development server URLs. Pin compatible dependencies in the lockfiles after the P2 runtime qualification. [FastAPI WebSockets](https://fastapi.tiangolo.com/advanced/websockets/) · [Pyodide usage guide](https://pyodide.org/en/stable/usage/index.html)

## 09 / Build sequence and deliverables

Create folders on first use. Within each phase, create files in the order listed in the inventories on pages 11–13, grouped by phase tag. Add the test beside its owner’s implementation. Revisit earlier files only for their listed responsibility. Complete the exit demonstration before building a dependent layer.

| Phase and dependency | Work and handoff deliverable | Exit demonstration |
| --- | --- | --- |
| P0 · Plan | Project owner and architect baseline this document and its PDF. Record scope, paths and release gates. | Both formats contain the same decisions and inventory. |
| P1 · Foundation · P0 | Release engineer creates repository guidance, lockfiles, configs, minimum extension and API entry points, schema and a shared event sample. Produce a loadable panel shell and health response. | Clean install builds the shell; Chrome opens it. Health responds on loopback. Both stacks validate the same sample and reject an invalid envelope. |
| P2 · Python runtime · P1 | Runtime owner packages Pyodide, implements the guest, frame and trusted controller, then wires a temporary manual Run path in the planned panel entry point. Publish runtime qualification evidence. | In packaged Chrome execute stdin/print, error and cancellation cases. Run A creates a variable and file; run B sees neither. Demonstrate offline boot, resource behavior and denied network before proceeding. |
| P3 · Sessions and transport · P1, P2 | API owner builds pairing, scoped sessions, replay, TTL, cancellation and the typed panel client. Drive the protocol with deterministic events. | Duplicate submits and results have one effect. Disconnect after a run, reconnect, replay and recover one terminal result. Another session cannot resume it. |
| P4 · Agent · P2, P3 | AI owner connects Hugging Face through LangChain, implements graph branches, bounded repair and evidence-based explanation. Deliver an end-to-end turn through a harness. | Solve the three linked-list examples; explain-only skips execution, a non-Python run gets the required sentence, and an AI-generated failing draft gets at most one repair. |
| P5 · Conversation UI · P3, P4 | Extension owner integrates the streaming transcript, CodeMirror card, Run/Stop, stdin, outputs, revisions, history and session restore. Replace the thin P2 controls. | User edits a returned artifact, reruns it with the provider disconnected, switches conversation and recovers the same draft. Old output remains tied to the original revision. |
| P6 · Page context · P5 | Browser owner adds gesture-based extraction, preview and paste fallback. QA supplies a local tutorial fixture. | Select text and attach it; preview/remove works. Test restricted pages, empty selections, visible excerpts and misleading instructions in page text. |
| P7 · Release · P1–P6 | Release owner packages the API with Compose, builds the unpacked extension, runs the release matrix and records limitations and rollback steps. | Repeat the full flow on a clean profile and clean checkout, pass the live inference smoke test and archive the release evidence. |

## 10 / Ownership and change control

| Owner | Decision and review responsibility |
| --- | --- |
| Product owner (you) | Own the user outcome and scope. Accept a milestone or approve a change to behavior, privacy, platform or release boundary. |
| Architect (AI engineer) | Maintain the blueprint, protocol and phase dependencies. Review new paths and cross-boundary changes. Keep the PDF synchronized. |
| Runtime engineer | Own guest boot, isolation, limits, measured resource behavior and disposal. Review all changes crossing the sandbox bridge. |
| API engineer | Own pairing, endpoints, event ordering, replay, TTL, cleanup and session authorization. Co-review contract changes with the extension owner. |
| AI engineer | Own model selection, prompt policy, graph transitions, tool schemas, evidence attribution and repair budgets. |
| Extension engineer | Own side-panel UI, page capture, browser permissions, trusted controller integration, draft persistence and accessibility. |
| QA / release engineer | Own reproducible builds, independent acceptance evidence, test harnesses, packaging, operations and rollback instructions. |

**Ownership convention.** The owner listed against each file below is accountable for its behavior and verification. “QA” denotes QA / release, “UI” extension, “API” API engineer, “AI” AI engineer, “RT” runtime and “AR” architect. An engineer covering several roles still records the relevant review decision.

**Edit protocol.** At the beginning of each edit identify the P-number, planned path, affected interface and test. Inspect current code and prior evidence. If the edit changes the agreed boundary, record the proposed revision, reason, affected owners and acceptance changes in this Markdown. Obtain the product owner’s scope decision. For in-scope edits, implement, run the mapped checks and update the milestone record.

**Handoff record.** Use the release record for phase, date, revision, paths touched, commands run, observable result, remaining limits and next eligible phase. Record build hashes and runtime/model versions for P7. Keep the blueprint descriptive of the agreed target; milestone evidence describes what the implementation actually does.

**Repository map.** All inventory paths are relative to D:\CodePilot. Each section heading supplies its directory prefix. Every row names a tracked file, its first creation phase, accountable owner and single primary responsibility. Generated build directories, caches, local secrets and release bundles are accounted for separately on page 13.

## 11 / File inventory · foundation and API

### Repository root and planning output

| File | Phase / owner | Responsibility |
| --- | --- | --- |
| PROJECT_BLUEPRINT.md | P0 / AR | Canonical scope, architecture, file inventory and acceptance criteria. |
| output/pdf/PROJECT_BLUEPRINT.pdf | P0 / AR | Shareable edition rendered from the canonical Markdown. |
| AGENTS.md | P1 / AR | Direct every editor to read the blueprint and match edits to phase, owner and check. |
| README.md | P1 / QA | Installation, pairing, build, run, testing, versions, known limits and rollback. |
| .gitignore | P1 / QA | Exclude credentials, tool caches, installed packages and build outputs. |
| .env.example | P1 / API | Document public setting names and secret placeholders for local setup. |
| contracts/events.v1.json | P1 / AR | Define REST bodies, events, sandbox messages, enums and size constraints in schema definitions. |
| contracts/examples.json | P1 / AR | Canonical valid/invalid payloads checked by Python and TypeScript tests. |
| docs/release-record.md | P1 / QA | Append phase evidence, decisions, dependency pins and release qualification. |
| compose.yaml | P7 / QA | Build and run one local API with a loopback-only published port. |
| .github/workflows/check.yml | P7 / QA | Run locked builds, contract, runtime, graph and browser checks with fixture inference. |

### backend/

| File | Phase / owner | Responsibility |
| --- | --- | --- |
| pyproject.toml | P1 / API | Declare supported Python, backend dependencies, tests and uv configuration. |
| uv.lock | P1 / API | Pin resolved Python dependencies; refresh only with the manifest. |
| app/__init__.py | P1 / API | Mark the importable backend application package. |
| app/config.py | P1 / API | Validate environment, limits, provider settings and allowed client origin. |
| app/main.py | P1 / API | Build FastAPI app, expose health and wire lifecycle/routers. |
| app/protocol.py | P1 / API | Validate boundary payloads against the shared schema and build event envelopes. |
| tests/test_protocol.py | P1 / API | Validate shared examples, readiness and malformed payload handling. |
| app/sessions.py | P3 / API | Own pairing, tickets, expiry, checkpoint lifecycle, deduplication and replay ledger. |
| app/routes.py | P3 / API | Implement session REST routes and authenticated WebSocket dispatch. |
| tests/test_sessions.py | P3 / API | Prove ownership, expiry, reconnect, duplicate results, cancellation and purge. |
| app/agent.py | P4 / AI | Define graph state, nodes, routing, checkpoint interrupts and bounded repair. |
| app/model.py | P4 / AI | Adapt the chosen HF chat model through LangChain; normalize output and handle provider errors. |
| app/tools.py | P4 / AI | Expose typed context, artifact and correlated Python execution requests. |
| app/prompts.py | P4 / AI | Define intent, Python-only messaging, artifact generation and explanation templates. |
| tests/test_agent.py | P4 / AI | Exercise graph branches with fixture inference and one opt-in live smoke. |
| Dockerfile | P7 / QA | Package the locked API as a non-root service with a health check. |
| Dockerfile.dockerignore | P7 / QA | Limit the root build context to backend application files, lockfiles and shared contracts. |

## 12 / File inventory · extension and sandbox

### extension/

| File | Phase / owner | Responsibility |
| --- | --- | --- |
| package.json | P1 / UI | Declare editor, runtime, validator and test dependencies plus build/test commands. |
| package-lock.json | P1 / UI | Lock JavaScript tooling and runtime assets to reproducible versions. |
| tsconfig.json | P1 / UI | Set strict typing and DOM/worker compilation boundaries. |
| vite.config.ts | P1 / UI | Build panel, service worker, content and sandbox entries; package static assets. |
| manifest.json | P1 / UI | Declare MV3, panel, sandbox page, scoped permissions and separate CSP policies. |
| panel.html | P1 / UI | Accessible panel shell, application mount and local bundle entry. |
| src/background.ts | P1 / UI | Handle the toolbar gesture and open the side panel. |
| src/panel.ts | P1 / UI | Start the panel, connect UI, transport and runner; coordinate turn and run workflows. |
| src/protocol.ts | P1 / UI | Compile schema validators and type guards for transport and guest messages. |
| tests/protocol.test.ts | P1 / UI | Verify shared sample acceptance/rejection in the extension build. |
| scripts/bundle-runtime.mjs | P2 / RT | Stage pinned Pyodide assets and license notices; check integrity and offline completeness. |
| sandbox.html | P2 / RT | Provide the unique-origin container for the one-run bootstrap. |
| src/sandbox/frame.ts | P2 / RT | Bind the trusted parent’s one-use channel and create/dispose the guest worker. |
| src/sandbox/worker.ts | P2 / RT | Initialize Pyodide from supplied assets, set up streams and report Python completion. |
| src/sandbox/controller.ts | P2 / RT | Validate inputs, own deadlines, byte caps, teardown, IDs and result ordering. |
| playwright.config.ts | P2 / QA | Configure the packaged extension and isolated Chromium test profile. |
| tests/runtime.spec.ts | P2 / RT | Qualify offline boot, clean globals/files, I/O, limits, stop and host capability restrictions. |
| src/client.ts | P3 / UI | Pair, send turns, authenticate sockets, reconnect and acknowledge event sequences. |
| src/store.ts | P5 / UI | Maintain conversations, immutable revisions, run ledger, session storage and quota handling. |
| src/workspace.tsx | P5 / UI | Render CodeMirror, Run/Stop, stdin, revision history and observed output. |
| src/conversation.tsx | P5 / UI | Render transcript, explanations, attachment preview, composer and focus management. |
| src/styles.css | P5 / UI | Style compact panel layout, editor, focus, contrast and output states. |
| tests/store.test.ts | P5 / UI | Protect draft revisions, deduplication, quota eviction and session switching. |
| tests/workspace.spec.ts | P5 / QA | Drive the visible generate/edit/rerun flow, dirty-draft conflict and keyboard navigation. |
| src/content.ts | P6 / UI | Extract the gesture-selected text or bounded visible DOM excerpt. |
| tests/fixtures/tutorial.html | P6 / QA | Local page with example code, irrelevant text, hidden fields and a transcript excerpt. |
| tests/context.spec.ts | P6 / QA | Exercise preview, removal, extraction limits and paste fallback. |

## 13 / Release verification and distribution

### Remaining tracked release inputs

| Path | Phase / owner | Responsibility |
| --- | --- | --- |
| backend/tests/fixtures/turns.json | P4 / AI | Create alongside the graph tests. Supply deterministic model turns, repair attempts, linked-list examples and named expected results for CI. |
| extension/tests/release.spec.ts | P7 / QA | Drive the packaged extension against the Compose API with deterministic inference, then exercise the release smoke path. |

**Generated and local files.** extension/dist/ holds the loadable manifest, HTML, scripts, styles, runtime binaries, runtime index, standard-library archive and third-party notices. QA owns packaging and RT owns runtime contents. The backend image and extension archive are generated release outputs. Ignore .env, node_modules/, .venv/, browser test profiles and test traces. The build copies the canonical schema into each package and verifies both digests. Compose selects backend/Dockerfile with the repo root as build context so the image can include contracts. Dockerfile.dockerignore limits that context.

### Release matrix

| Gate | Required evidence |
| --- | --- |
| R1 · Real execution | Run print, multiline input, EOF, empty output and a traceback. Display actual streams, elapsed time and the exact revision. |
| R2 · Fresh isolation | Define a variable and write a temporary file. A second execution sees neither. After Stop or timeout, a subsequent normal run succeeds. |
| R3 · Resource and access boundaries | Verify no guest network or extension authority, assess WASM memory cap and renderer-loss behavior, and demonstrate bounded startup, loops and output. Record cold and warm startup separately. |
| R4 · Agent behavior | Check Python-only response, explanation-only branch, three explicit linked-list comparisons, one bounded repair and honest failure reporting. |
| R5 · Learner control | Edit during a run, keep or apply a revision, restore a draft, compare history and rerun while disconnected. Count zero provider calls for manual reruns. |
| R6 · Reliability and privacy | Exercise duplicate events, stale revisions, expired tickets, socket drops, End and idle expiry. Inspect logs and package for learner content or secrets. |
| R7 · Browser and release | Verify preview/paste, keyboard and narrow-panel behavior in a clean profile. Rebuild from locks, start Compose, pair, complete a live agent turn and record the model/runtime used. |

**Release and rollback.** Deliver the unpacked extension archive, tagged source, backend image identifier, setup instructions, recorded test results and known limits. For rollback, stop the service, load the last qualified extension build and matching backend image, then start a new session. Verify health, pairing, one manual run and one agent turn. Requalify the sandbox when changing Chrome, Pyodide or the frame policy.

**Definition of done.** The owner can repeat the learning flow from a clean checkout using only the README, see evidence for R1–R7, and map every tracked implementation file to an owner and phase. Each subsequent approved change updates this Markdown and its matching PDF together.

## 14 / Approved changes to the v1.0 baseline

| Decision | Previous baseline | Agreed v1.1 behavior | Impact |
| --- | --- | --- | --- |
| Interface framework | Plain DOM components | React 19 with TypeScript; conversation.tsx and workspace.tsx | UI owner; no protocol or security change. |
| Interpreter startup | 20 s cold-start budget | 60 s startup allowance; user code still capped at 5 s | RT owner; R3 records cold and warm startup. |
| Execution trigger | Agent-requested runs could start automatically | Python runs only after the learner’s explicit Run; results reach the assistant only through Explain this run | RT/UI/AI owners; R4–R5 evidence uses explicit gestures. |
| Environment | One fresh environment per run | Unchanged and reaffirmed: every Run gets a new frame, worker, interpreter and filesystem | No change. |
| Model connection | LangChain model adapter | langchain-openai ChatOpenAI against https://router.huggingface.co/v1 with the configured Hugging Face model; huggingface-hub removed as unused | AI owner; HF stays the primary provider. |
| Provider fallbacks | Hugging Face only | Ordered fallbacks on HTTP errors, connection failures or timeouts before any text streams: Hugging Face → Google Gemini (OpenAI-compatible endpoint, default gemini-2.5-flash) → OpenRouter (default openrouter/free, which routes to an available free model) → "No AI model is available right now" with manual editing and Run unaffected. Providers without a key are skipped. | AI/API owners; privacy disclosure in the panel and README names all three providers. Owner decision after HF returned 402 for the free account. |
| Public prototype mode | One learner, pairing secret, loopback API | Optional public mode on a hosted API (Render free plan): no pairing code, Origin check, rate-limited anonymous sessions, learner's own key (Gemini/OpenRouter/Hugging Face) held in session memory only, else a small free daily quota on server keys. Local private mode unchanged. | API/AI owners; security boundary change approved by the owner on 15 Dec 2026. |
| History, memory, rich answers | Server-side 16-item history; plain-text answers | Chats persist in browser storage with a history list; each turn carries compact history; learner-approved memories (visible, deletable, switchable); answers in Markdown with tables, KaTeX maths and Mermaid diagrams; answer styles quick/detailed/teach. | UI/AI owners; data stays in the learner's browser. |
| Screenshots | Text only (typed question, page excerpt) | A learner may attach one screenshot per message (re-encoded JPEG ≤ ~1 MB; contract field turn.submit.image). It goes only to providers that read images; the Hugging Face text model is skipped. A small preview stays in the chat; the image leaves graph state after the draft. | UI/API/AI owners; privacy disclosure updated (README). Owner request, 15 Dec 2026. |
| Test cases and case thinking | Sample input described in the message only | Each Python artifact carries a title and 3–6 test cases (sample/normal/edge/stress, expected output, why). The first fills Input. **Run all cases** is one explicit learner gesture that runs every case, each in its own fresh sandbox, and scores pass/fail; Explain this run shares one bounded report. Prompts teach input parsing and edge-case thinking for every subject. | RT/UI/AI owners; Run-only execution and fresh environments unchanged. |
| Sandbox index | Code cards only in chat order | A Sandboxes bar indexes the 3 newest sandboxes per chat (jump, highlight); a 4th moves the oldest out of the index, its code kept read-only with Copy and Reopen. Chats do not share context. | UI owner; data stays in the learner's browser. |

## 15 / Study planner (P8, approved 15 December 2026)

**Owner decisions.** Local-first: a browser database now, a cloud database later (login, sync, subscription). Logging is fully automatic and always editable. Build the whole planner (no mockup gate). Chats keep separate discussions; they share one roadmap and log through the central store.

| Area | Design | Owner | Acceptance check |
| --- | --- | --- | --- |
| Central store | IndexedDB "codepilot-study" through Dexie 4: goals, topics (modules and topics), tasks, events (the log), cards (FSRS), library, sources, chunks, meta. Shared by the side panel, the planner tab and the service worker; live queries refresh every open page. Every record has an id and an updated time; automatic changes carry row snapshots. | UI | Unit tests on fake IndexedDB; planner and panel update each other live (planner.spec). |
| Automatic log | The panel records questions, answers, runs, Run all cases, active study time (visible and used in the last 2 minutes) and focus sessions; writes run in order. Rules: status moves forward (never back) unless the learner set it; first revision tomorrow; flashcards from answers (≤ 3, de-duplicated); a fully passing sandbox kept in the Library (best 3 per topic); learn tasks tick at 80 % of their minutes, practice tasks on a full pass; unfinished tasks move forward each morning. Every automatic action can be undone; activity can be re-tagged, re-timed or deleted. | UI/AI | Run all cases in a chat appears in the Log, moves the topic and saves the sandbox; Undo restores (planner.spec, study.test). |
| Chat link | turn.submit.plan (bounded summary: goal, days left, today, current topic, weak, due, ≤ 60 topics); answers return topic {id, name, subject} and flashcards in the study.signal event; topic sources searched in the browser (MiniSearch) and sent as cited context passages. Switchable in Settings. | API/AI | Contract tests; the fixture and live Gemini name the plan's topic id. |
| Planner AI | POST /v1/sessions/{id}/plan, /quiz, /guide: same Origin check, bearer token, own-key routing and free quota as chat turns; validated JSON with one repair retry; request values never echoed. | API/AI | test_study.py; live roadmap and quiz with Gemini. |
| Revision | FSRS (ts-fsrs, whole days, retention 0.9, ≤ 365 days). Topic cards get an AI quiz (rated from the score), flashcards are self-rated, Library sandboxes are redone with Run all cases (explicit gesture, fresh sandbox per case). Ratings can be changed. Daily minutes cap. | UI/RT/AI | Every due card is rated exactly once in a session; changing a rating reschedules (planner.spec). |
| Reminders | chrome.alarms: daily reminder at the learner's time (notification with counts only), hourly badge of revisions due, a new-day re-plan; permissions alarms, notifications, unlimitedStorage. | UI | Alarms present after install (planner.spec). |
| Progress | Pure functions: mastery = 0.4 practice + 0.4 memory (FSRS recall) + 0.2 quiz (missing parts rescaled); goal progress weighted by topic minutes; streak (10 min or a finished task, review, quiz or test run); on-track (past days with open tasks). | UI | study.test.ts. |
| Interface | Planner tab: Today, Roadmap, Board, Calendar, Topic pages (notes, sources, guide, flashcards, sandboxes, activity), Revise, Log, Dashboard, Library, Settings, goal wizard; Ctrl+K search; toasts with Undo; light and dark; reduced motion honoured. Panel: study strip (topic chip, streak, tasks, due, planner link), Save to Library, Save excerpt to topic. | UI | Screenshots under output/playwright/planner. |
| Journey view | The roadmap's default view: a static SVG road (stop per module, topic markers, car at the next topic, goal flag), switchable to the editable list; geometry is a pure, tested function; no animation loop beyond a small CSS bob that reduced motion turns off. | UI | journey.test.ts; planner.spec clicks a topic on the road. |
| Backup | One JSON file (planner, chats, memory, settings without API keys); import replaces or merges (newer record wins). | UI | Export then merge import (planner.spec, study.test). |

Later (paid tier): login, cloud sync (for example Supabase), phone access, large-source retrieval with embeddings.
