# Agent Instructions

This file is the canonical project guidance for coding agents working in this repository. Keep it vendor-neutral when possible; use tool-specific files such as `CLAUDE.md` only as compatibility shims or for genuinely tool-specific notes.

Project memory that should persist across agents is mirrored in
[`docs/agent-project-memory.md`](docs/agent-project-memory.md). Read it when
work touches installer/updater/release behavior, CLI profiles, mobile PWA,
Workspace Context, Memory, KB, or cross-agent workflow. When durable memory records a
recurring project rule, update that document and this file if the rule changes
agent workflow.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" -> "Write tests for invalid inputs, then make them pass"
- "Fix the bug" -> "Write a test that reproduces it, then make it pass"
- "Refactor X" -> "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] -> verify: [check]
2. [Step] -> verify: [check]
3. [Step] -> verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

# Maintainability Boundaries

Follow ADR-0051 for shared contracts, logging, and ownership boundaries.

- Keep public facades stable. `ChatService` and `WorkspaceContextService` should remain orchestration/facade entrypoints; new persistence, parsing, normalization, scoring, source-planning, or policy logic should live in focused modules under the owning domain directory.
- For ChatService work, prefer focused modules under `src/services/chat/` for artifacts, usage ledgers, workspace feature settings, message queues, workspace instructions, and similar private stores. Preserve existing storage formats and migrations unless the task explicitly changes them.
- Workspace identity is canonicalized by immutable `workspaceId`; absolute workspace paths are mutable metadata in the workspace identity registry. Treat `workspaceHash` and storage keys as legacy/storage details, and have current web/mobile callers use `workspaceId` when referencing a workspace.
- CLI profile runtime identity is canonicalized as `harness`, not `vendor`. Persist `CliProfile.harness`; accept legacy `vendor` only at compatibility/migration boundaries. Settings labels this field **Harness**, while composer selectors should remain **Profile** / **CLI Profile**.
- Claude Code provider routing belongs to `CliProfile.claudeCode.provider`. Keep Bedrock AWS runtime values in profile `env`, keep Bedrock inference profiles in structured `claudeCode.bedrock.inferenceProfiles`, and use `baseModelId` only for Agent Cockpit metadata/effort/pricing mapping rather than as the runtime model sent to Claude Code.
- Data migration treats `AGENT_COCKPIT_DATA_DIR` as the package unit. Export/import changes must preserve the full-bundle contract, destructive replace-after-backup semantics, exact `REPLACE` confirmation, manifest checksum verification, runtime-file exclusions, and post-import checks for workspace paths, Memory, KB SQLite/PGLite, Ollama embeddings, CLI auth, Pandoc, and LibreOffice.
- For usage-pricing work, keep provider-specific rules in focused calculators under `src/services/usagePricing/`. Do not collapse Codex/OpenAI service tiers, Claude token/cache pricing, Kiro credits, or future CLI pricing into one generic formula when provider behavior differs.
- For Workspace Context work, keep `src/services/workspaceContext/service.ts` as the coordinator. Keep markdown storage, instruction management, source planning, processor prompting, run state, and scheduling inside focused modules under `src/services/workspaceContext/` as the feature grows; do not reintroduce graph, candidate-review, MCP subsystems, or the old Memory Review scheduler/UI workflow unless a new ADR supersedes the markdown-first design. Workspace Context maintenance is the automatic path that consumes accepted active Memory inbox entries and deletes them after folding them into context markdown.
- For Workspace Routines work, keep Agent Cockpit as the infrastructure layer under `src/services/routines/`: authoring contracts, proposal validation, scheduling, run folders/history, and outreach. Keep task-specific intelligence in routine markdown executed by the selected harness, and keep shared route/client validators in `src/contracts/routines.ts`. Routines are opt-in per workspace through `WorkspaceIndex.routinesEnabled`; disabled workspaces must not install managed `AGENTS.md` instructions, create routine scaffolding from passive reads, or run scheduled routines.
- Put shared request/response shapes and runtime validators in `src/contracts/` whenever routes, clients, tests, or specs need the same boundary. Contract files imported by web or mobile must stay browser-safe and must not import server-only modules.
- Server type definitions live in declaration-only domain modules under `src/types/` and are re-exported through `src/types/index.ts`; contracts keep importing exactly `../types`, and new server-only types should go in the matching domain file rather than the barrel.
- Keep browser-visible stream frames in `src/contracts/streamFrames.ts`. Backend adapters may use broader server-only `StreamEvent` shapes, but web/mobile clients should consume only the browser-safe frame union. Desktop stream-frame state changes belong in the pure reducer under `web/AgentCockpitWeb/src/stream/`; keep `streamStore.js` as the socket/API/timer effect adapter.
- Web and mobile clients should import shared types only from browser-safe contracts. Do not reach into backend services, route modules, filesystem helpers, or server-only types from frontend code.
- Keep large UI entrypoints as composition layers. Move pure projection, parsing, state-provider, viewport, and formatting behavior into focused modules or hooks with direct tests.
- Prefer behavior-oriented frontend tests for parsing, projection, state updates, and user-visible outcomes. Use source-string/static tests only for route registration, build guards, or import-boundary checks where runtime coverage is impractical.
- Keep Jest coverage thresholds in `jest.config.js` aligned with the measured backend baseline. When meaningful coverage is added, raise thresholds in the same PR; do not lower thresholds just to merge a regression.
- Use `src/utils/logger.ts` for backend logging in touched code. Do not add new backend `console.*` calls unless the file is an intentional CLI/test/build script or already documented as an allowed exception.
- When adding or changing an ownership boundary, update the relevant spec docs and add focused tests for the new module instead of only testing through the largest facade.
- Before opening a PR, run `npm run lint`, `npm run maintainability:check`, and `npm run spec:drift` in addition to the existing required verification commands.
- Treat `npm run lint` as a zero-warning gate. Do not leave new warnings behind; every intentional `react-hooks/exhaustive-deps` inline disable must include a written reason.

# Claude Code Interactive Compatibility

Claude Code Interactive depends on private Claude CLI terminal and transcript behavior. Any change to its protocol implementation must evaluate and update the real-Claude compatibility suites:

- Review `test/claudeCodeInteractive.e2e.test.ts` whenever touching `src/services/backends/claudeCodeInteractive.ts`, `claudeInteractivePty.ts`, `claudeInteractiveTerminal.ts`, `claudeInteractiveHooks.ts`, `claudeTranscriptEvents.ts`, `claudeTranscriptTailer.ts`, Claude Code profile protocol resolution, or Claude CLI update/compatibility warnings.
- Review `test/e2e/claudeCodeInteractive.ui.pw.ts` whenever touching the Claude Code Interactive composer/profile UI, reset/abort flow, or browser stream rendering. Keep this Playwright suite aligned with user-visible protocol behavior.
- Keep the suites aligned with the behavior being changed. Add or adjust real-CLI scenarios when changing prompt submission, PTY lifecycle, hook handling, transcript parsing, tool mapping, goal handling, abort cleanup, browser composer/profile selection, reset, or version compatibility.
- For Claude CLI version compatibility checks on a dev machine, run `npm run e2e:claude-interactive:report` and `npm run e2e:claude-interactive-ui:report` with an authenticated real `claude` CLI. These suites are intentionally not part of normal CI and should not be replaced with mocks for version-drift validation.

# Codex Protocol Compatibility

Codex App Server behavior is split across `src/services/backends/codex.ts`, `codexRuntime.ts`, `codexProtocol.ts`, `codexEvents.ts`, `codexStreamDispatch.ts`, `codexArtifacts.ts`, `codexAttachments.ts`, `codexUsage.ts`, `codexModels.ts`, `codexExec.ts`, and `codexProcess.ts`. `codex.ts` remains the public facade and compatibility re-export surface.

- Review and extend `test/codexBackend.test.ts` whenever touching those Codex modules, especially protocol shapes, notification dispatch, turn ownership, subagent demux, usage accounting, process lifecycle, or `codex exec` invocation behavior.
- When changing hand-typed Codex app-server protocol shapes, run or document the `codex app-server --enable goals generate-ts --out <DIR>` drift-diff procedure from `docs/spec-backend-services.md` and inspect `codexProtocol.ts`, `codexEvents.ts`, `codexModels.ts`, and `codexStreamDispatch.ts`.
- No real-CLI Codex e2e suite exists today. Do not imply one is part of normal drift validation; creating one is separate scope unless a future issue or ADR adds that requirement.

# GitHub Copilot Protocol Compatibility

Review `test/copilotBackend.test.ts` and `test/copilotUsage.test.ts` when changing
Copilot JSONL parsing, tool restrictions, native session recovery, runtime
resolution, or usage. Run `npm run e2e:copilot` with an authenticated real
`copilot` for native text/stream/resume/usage validation; the opt-in suite uses
temporary synthetic workspaces and does not update the CLI. Keep restricted
one-shots on `--available-tools none` (an empty value exposes tools), preserve
UTF-8 stream decoding, and subtract the saved native usage checkpoint before
charging resumed-session totals. Keep usage parsing under
`src/services/backends/copilotUsage.ts`. See ADR-0094.
Keep process-tree containment in `copilotProcess.ts`, test real npm launcher
topologies in `test/copilotProcess.test.ts`, and preserve root/child ownership
in both streaming and one-shot responses. Hidden child tools must still block
prompt replay; usage remains session-wide. Auto/unverified media must fail
closed. See ADR-0095 for the smaller initial scope and evidence boundaries.
Adapter shutdown/reset may return promises. Await `BackendRegistry.shutdownAll()`
before server exit or post-update reuse, and await reset cleanup before replacing
a native session. Keep descendant discovery rooted in every live tracked
PID/start identity, including after its launcher exits.
Preserve the owned detached group after leader exit to catch between-scan
children. Server exit uses permanent shutdown and blocks request admission;
CLI updates use reusable shutdown, which blocks starts only while draining.
Retain verified child-led groups after leader exit as well, and cancel one-shot
controllers before termination so a clean launcher close cannot accept partial
output as success.
Keep a fresh inherited `AGENT_COCKPIT_COPILOT_SCOPE` marker per chat/one-shot
spawn so cleanup can recover orphans whose detached leader was never observed.
Environment snapshots are bounded, current-user-only, used only during cleanup,
and must never be logged. Keep PID/start and verified-group checks as well.
Reserve the conversation/workspace before asynchronous reset cleanup, drain all
ending backends before changing any session or Git checkout, and release the
reservation on every exit path. See ADR-0096.
Archive/delete share that reservation and await backend cleanup before changing
archive state or deleting a checkout. A Copilot turn sent immediately after Stop
must await aborted scopes for its conversation before resuming native work.
Send/goal admission blocked by a reset uses temporary `503` with `Retry-After`,
while active-stream conflicts retain `409`; clients interpret `409` as an
existing stream and must not attach to a reset reservation.
For Copilot Memory/Workspace Context/KB/Routine changes, run the normal-CI
application suites in `test/copilotMemoryContext.test.ts` and
`test/copilotKbRoutines.test.ts`, then native `npm run e2e:copilot-workflows`.
Optionally select the CLI with `COPILOT_WORKFLOW_CLI`. The POSIX native suite
uses isolated temporary auth and fixed local model replies to test production
MCP, governance, persistence, managed Context files, JSONL KB processors and
Routine output/history. Native tools must read the actual processor sources;
cancelled workers and detached children must exit before retry. The runner saves
CLI/SDK/OS/revision, test results, file-access receipts and recorded PID cleanup
under a temporary `copilot-workflows-compat-*` report directory. Keep this
evidence separate from hosted-model reasoning, account auth, embedding quality,
browser UX and native Windows/Linux certification.
Windows Copilot spawns use `copilotWindowsProcess.ts` to assign a hidden wrapper
to an unnamed kill-on-close Job Object before launching native work. Preserve
its sole non-inheritable job handle, fail startup if containment cannot be
established, and pass raw standard handles with `CreateProcessW`; no-console
`ProcessStartInfo` launches lose the inherited JSONL pipes. Keep
`test/copilotWindowsProcess.test.ts` passing on native Windows CI. Those Node
process fixtures do not certify the real Windows Copilot CLI. See ADR-0097.
Run `test/copilotContextTriggers.test.ts` and `test/copilotKbRoutines.test.ts`
for automatic Context and processor workflow changes. Run
`npm run e2e:copilot-ui` for desktop/mobile lifecycle changes; it uses real
Copilot with fixed local model replies, isolated auth/data, and its own PM2
home. Keep full Jest asset-build fixtures separate from browser runs and rebuild
production assets after the full suite before checking the bundle budget.

For the SDK runtime foundation, review `test/copilotSdkRuntime.test.ts` and run
`npm run e2e:copilot-sdk` with the selected real CLI (optionally set
`COPILOT_SDK_CLI_PATH`). Keep SDK connections attached to a Cockpit-owned
headless process with a fresh loopback connection token; never select the SDK's
bundled/in-process runtime or bypass the existing process/Windows Job boundary.
The native suite isolates auth and uses fixed local replies, so it is not
hosted-account or model-judgment evidence. Record actual CLI/SDK/OS/revision.
Keep the pinned `vscode-jsonrpc` compatibility shim in `copilotJsonRpc.ts`:
disable recurring partial-message diagnostics through the public reader option
only within our SDK connection's async scope. Preserve other readers' defaults
and Cockpit's actual request/startup deadlines. Review `test/copilotJsonRpc.test.ts`
and the partial-frame exit case before removing this workaround after upgrades.
SDK conversation ownership lives in `copilotConversations.ts`; keep native event
projection pure in `copilotSdkEvents.ts` and shared model/tool/config helpers in
their focused Copilot modules. Review `test/copilotConversations.test.ts`,
`test/copilotInputs.test.ts` and `test/chat.inputs.test.ts` for correlated input
changes. Keep native callbacks and steering ownership in `copilotInputs.ts`.
Probe queue controls only after initial prompt acknowledgement and root turn
start; a send acknowledgement does not prove execution has started. Release
the probe pause, then hold a pause only around a pending steering transaction.
Native background-completion notifications also need that queued lane. Accept
steering only on its native delivery event; poll pending items to withdraw an
exact promoted correction before releasing the pause, including before idle.
Never replay an input or turn a stale
question into a new message. Stop force-closes the SDK connection before
rejecting callbacks so native question errors cannot continue work. Run both
native SDK and desktop/mobile browser suites for these changes.
Keep SDK delegated ownership in the pure `copilotAgents.ts` reducer, with direct
`test/copilotAgents.test.ts` coverage. Native envelope `agentId` identifies the
child, `data.parentId` its parent, and `toolCallId` belongs to the parent's
scope. Namespace tools by turn/owner/raw ID, flatten descendants to the top card,
and retain child summaries without leaking child prose into root answers.
Background task acknowledgement is not completion; native child lifecycle owns
outcomes and session idle owns turn completion. Stop/error must settle pending
cards as cancelled/interrupted. Keep session-wide usage counting children once.
Review `test/copilotSdkEvents.test.ts` and `test/copilotSessionConfig.test.ts` before
switching chat dispatch. Session idle drains attached background work; model
replies, loop ends and child idle do not. Drain late startups and failed cleanup
before admitting replacements. Resume must not continue interrupted tool work;
recovery is permitted only before sending a prompt and before observable work.
Normal chat dispatch uses the SDK owner; opaque explicit command overrides stay
on JSONL unless their provider configuration is visible in the merged runtime
environment. Never retry an SDK failure through JSONL. Review
`test/copilotAdapterRuntime.test.ts` for shared admission and Stop/reset/shutdown
across transports. SDK usage reads native metrics before submission and after
root idle; model input includes both cache buckets, and provider/model/agent
maps overlap. Keep parsing in `copilotUsage.ts`, subtract the native baseline,
and never convert nano-AIU to premium-request credits or USD. Keep live checkpoint
reconciliation in `copilotLiveUsage.ts` and profile/runtime/auth-scoped quota reads
in `copilotQuota.ts`; review their focused tests plus `copilotUsageRoutes.test.ts`
and `copilotUsageUi.test.ts`. Preserve native complete/partial/unavailable billing
coverage, separate Copilot premium requests from other harness credits, and skip
the ledger for replaceable context-only snapshots. Unknown quota units/balances
must stay unknown; quota reads create no session or model work and adapter
shutdown/profile refresh must drain their owned processes. Native workflow
and browser fixtures must configure the server environment and assert SDK
dispatch: Settings intentionally strips Copilot profile-local env values.
Keep profile/runtime model discovery and its bounded cache in `copilotCatalog.ts`;
map native model capabilities in `copilotModels.ts`. Review
`test/copilotCatalog.test.ts`, `test/copilotCatalog.integration.test.ts`, and
`test/chat.copilotCatalog.test.ts` when changing catalog scope or validation.
Preserve missing saved model IDs in both clients, expose fallback provenance,
and never infer new media support from a native vision flag alone.
Keep upload parsing and transport gates in `copilotMedia.ts` and explicit native
tool-byte projection in `copilotArtifacts.ts`. SDK PDF transport needs its own
provider/model evidence; a CLI attachment flag or vision capability is insufficient.
Deduplicate overlapping native output views per owned tool, preserve scoped
`sourceToolId`, and send bytes through the shared artifact store. Never scrape
tool text or fetch resource links to invent an artifact. Review
`test/copilotMedia.test.ts`, `test/copilotArtifacts.test.ts`,
`test/chat.copilotArtifacts.test.ts`, and native SDK/browser media cases.
Review `test/copilotProfileStatus.test.ts`, `test/cliProfileAuthService.test.ts`
and the profile-auth route tests for credential/catalog checks. Preserve the
distinction between installed CLI, authenticated credentials and enabled-model
access; static fallback metadata must not overwrite native access failures.
Await auth-service shutdown so pending SDK probes cannot outlive server cleanup.
Keep guided shared-terminal device login in `copilotDeviceAuth.ts`. Serialize
login across all Copilot profiles and drain cancelled login/probe trees before
replacement or shutdown; unproved cleanup must retain its admission barrier.
Invalidate owned catalog/quota caches after every auth outcome. Auth cleanup
failures must not prevent the chat router/server from draining other owners. Never claim
account isolation from a config home or automatically approve native plaintext
credential storage. Review `test/copilotDeviceAuth.test.ts` and
`test/chat.copilotAuth.test.ts`; run `npm run e2e:copilot-auth` for native
logged-out/device-code/cancellation checks. That opt-in suite uses temporary
auth and never authorizes the code, so it does not certify hosted entitlement,
successful OAuth completion or two-account isolation.
Goal routing uses pure `getGoalCapability({cliProfile})`, not model discovery on
polls. Keep Copilot native projection/commands in `copilotGoals.ts` and controls
inside the conversation owner. Polling and streams must share the atomic
terminal-card boundary in `src/services/chat/goalEventPersistence.ts`; review its
focused regressions when changing goal persistence. Review `test/copilotGoals.test.ts`,
`test/copilotGoalRoutes.test.ts`, native SDK goal cases and desktop/mobile goal
browser cases when changing them. Native autopilot mode alone is not goal-action
parity: 1.0.105 removes Clear, and switching autopilot on does not resume a paused
objective. Resume requires an explicit fresh AI-credit window; never translate
credits to token budgets, invent elapsed time, edit objective storage to fake
Clear, or create/recover history on status/pause/resume. See ADR-0098.
SDK dependency upgrades must keep the app Node engine, all platform installer
eligibility checks, Install Doctor and self-update engine-floor validation
aligned. Preserve major-only legacy manifests and test macOS activation when
changing runtime requirements.

# Grok Build Protocol Compatibility

Grok Build uses ACP plus native extensions through the focused
`src/services/backends/grok*.ts` modules. Review and extend the focused Grok
transport/event/backend/integration/process tests when changing protocol shapes,
session ownership, questions/plans, goals, usage, or process lifecycle. Run
`npm run e2e:grok-build` with an authenticated real `grok` for version-drift
validation; it is opt-in and uses temporary fixture workspaces. Current native
compatibility evidence is Grok Build 1.0.52 on macOS arm64. Windows resolver and
wrapper tests do not replace native Windows/Linux runs.

`BackendRegistry.shutdownAll()` also runs after CLI updates and is awaited by
both callers. Keep adapter shutdown reusable for later runtimes, return a
Promise when cleanup is asynchronous, and close startups that complete after
their conversation was reset. The native Grok suite verifies goal controls,
full autonomous completion, and real Memory/KB/Workspace Context/Routine paths.
Run `npm run e2e:grok-build-ui` for native desktop/mobile compatibility; its
fixture server is PM2-managed and isolated from normal server data. Both runners
emit temporary reports with CLI/OS/revision evidence. Small native goals can take
several minutes; retain the external completion deadline and drain updates after
the complete notification. Configured API keys require headless `xai.api_key`
authentication even when 1.0.52 omits that method from its advertised list; cached
terminal credentials take precedence. Real valid-key/two-account runs remain
separate from missing-auth/invalid-key fixtures.

Preserve the zero-tool preflight and text wrapping for restricted one-shots,
so native slash commands cannot bypass tool restrictions. Native shell groups
may detach: root-group termination alone is insufficient. Keep descendant
identity tracking and background-child/parent completion draining, and never
automatically retry interrupted tool work. Keep auth isolation separate from
the shared CLI executable/update location. See `docs/spec-grok-build.md` and
ADR-0092.

# Cortex Code (CoCo) Compatibility

CoCo is registered for durable chat. Setup work must preserve the
verified `CORTEX_OAUTH_MANUAL=1` flow: show the native login URL, accept the full
loopback redirect from another machine, retain shared terminal auth, and verify
the result from a fresh process. ACP initialization/session creation alone is
not authentication evidence. Handle native login timeouts and retain the active
job's callback ownership. See `docs/research/cortex-code-acp-evaluation.md` for
the 1.2.35 protocol findings and implementation gates.

Phase 0 evidence is retained under `test/fixtures/cortex/1.2.35`. Run the
opt-in `scripts/probe-cortex-phase0.ts` as documented in the research report
for native startup/cancel/root-exit/restriction checks. This is research
scaffolding, not a registered adapter or full compatibility suite. Keep strict
tool-free processors gated until zero-tool execution is demonstrated; an
allowlist or denied approval alone does not establish that boundary. See
Proposed ADR-0099 and `docs/design/cortex-code-implementation-plan.md`.

P1 profile/capability, P2 transport/runtime and P3 internal turn mapping are specified in
`docs/spec-cortex-code.md`; P5 now registers the chat adapter. CoCo owns its
dedicated `cortexProtocol.ts`, `cortexRuntime.ts`, `cortexSessions.ts` and
`cortexProcess.ts` modules; production code must not import Grok/Kiro adapters.
Review the focused `test/cortexProtocol.test.ts`, `test/cortexRuntime.test.ts`
and `test/cortexProcess.test.ts` when changing those boundaries. Run the opt-in
`scripts/probe-cortex-runtime.ts` for native runtime drift, as documented in
`docs/spec-testing.md`; it is not yet a full Cockpit adapter/UI suite. Retain
generation-safe reusable shutdown and identity-checked descendant cleanup.
Disable account-managed MCP auto-discovery in the child runtime through
`CORTEX_CODE_EXPERIMENTAL_FEATURES` / `managedMcpDiscovery:false`, retaining
other JSON env options and explicit Cockpit MCP plugins. Native
`--only-explicit-mcp-servers` does not disable account discovery; 1.2.37 can
stall session setup there despite valid terminal credentials. Keep this policy
independent of version allowlists and never edit shared native settings/auth.
Keep descendant scans at the normal 250 ms POSIX / 1 s Windows cadence until
runtime close, including cached idle sessions. Prompt completion does not prove
background tools finished; slowing scans can lose a detached child's ancestry.
CoCo event, interaction, model, error, usage, attachment and artifact ownership
lives in the focused `cortex*.ts` modules. Review the corresponding focused
tests and run opt-in `scripts/probe-cortex-events.ts` for native mapping drift.
Keep decision generation separate from native RPC/tool IDs, use native auto for
override reset, hold terminal error text until classified, and retain unknown
Snowflake pricing. Artifacts require explicit delivery markers/resource links;
ordinary code diffs remain tool outcomes. Model catalog discovery is not auth
evidence; an empty auth home can omit the model option before inference.
Shared role/media selection policy belongs
in browser-safe `src/contracts/backendCapabilities.ts`, with the backend media
module kept as a compatibility facade. Configuration completeness is distinct
from registered runtime availability and successful authentication.

P4 setup/auth is implemented behind `CliProfileAuthService` through dedicated
`cortexConnections.ts`, `cortexOAuth.ts`, `cortexLogin.ts`, `cortexAuth.ts` and
`cortexAuthVerification.ts` modules, with browser-safe contracts in
`src/contracts/cortexAuth.ts`. Keep native connections create-only and preserve
existing TOML bytes/comments. Keep login URLs/state/codes in the active job
only, bind redirect submissions to its generation/callback/state/issuer, and
retain the shared-home reservation until native descendants drain. Server
shutdown must await auth/check draining, including abortable version
detection and late startups. Native
first-run login needs a PTY; its parser is version-gated to 1.2.35. Saved login
must pass one exact-response fresh inference check, never model discovery alone.
Use `authenticationCheck:true` runtime resolution for that minimal no-tools
probe, skipping the optional native SQL guardrail catalog through child-only
`restrictedSessionScope:false`. Slow catalog SQL can exceed ACP startup's
deadline even after account MCP discovery is disabled. Preserve normal chat
guardrails, shared native settings, deadlines and the no-retry inference policy.
Review the focused connection/OAuth/PTY/auth/verification/route/React suites and
run opt-in `scripts/probe-cortex-auth.ts` for native saved-auth/UI drift. It uses
an isolated PM2 fixture and normal terminal credentials, without forcing logout.
The actual human remote-browser handoff through Cockpit remains C26 pending;
fixture ownership checks and the earlier research handoff do not close that gate.
Settings CoCo setup belongs inside the owning CLI Profile card. Save before
using that exact profile's test/auth routes, recover only its own active handoff,
and never create a separate setup profile from a card action. Welcome retains
its standalone setup shortcut; isolated-home checks remain profile-specific.
Unconfigured profiles must not become defaults. Processor execution, native
goals, agents and steering remain gated independently of chat registration.

P5 chat orchestration belongs to `cortex.ts`; private native MCP manifest/env
generation and conservative abandoned-owner cleanup belong to `cortexPlugin.ts`.
Keep secrets in child env placeholders, use Cockpit's actual Node executable
for the Memory/KB shims, dispose descendants before deleting plugin directories,
and refresh changed tokens/endpoints/instructions/profile/cwd only at a safe
turn boundary. Load failures recover only on the version-tested missing-session
signature; auth/transport failures must never cause prompt resend. Chat prompts
have no fixed deadline (Stop/reset own cancellation) but stop after an hour
without native activity; pending decisions never count as inactivity. A failed
native config change retires that runtime so the next turn reloads its saved
session. Preserve
opaque decision generations through REST/WS and both clients; native RPC/tool
IDs are separate. Review `test/cortexBackend.test.ts`, `test/cortexPlugin.test.ts`
and `test/cortexIntegration.test.ts`, and run opt-in
`scripts/probe-cortex-chat.ts` for native app/MCP/resume/artifact compatibility.
This isolated HTTP/WS fixture is not full native browser/process-manager or
Windows/Linux acceptance. See `docs/spec-testing.md` for exact limits.

P6 ephemeral processor ownership belongs to `cortexShots.ts`. Require explicit
`allowTools:true`, preserve a single deadline across startup and sequential
prompts, never replay/retry interrupted work, and await cancellation/shutdown
cleanup before releasing the job. Headless questions/plans must fail rather
than invent a human response. Processor image paths are server-owned and reuse
the version/model/PNG byte gates in `cortexAttachments.ts`; chat keeps its upload
root boundary. Review `test/cortexShots.test.ts`, `test/processorProfiles.test.ts`,
`test/memoryProcessorSelect.test.ts` and the restored CoCo Memory case in
`test/memoryMcp.test.ts`. Run opt-in
`scripts/probe-cortex-processors.ts` for native sequential/headless/OCR/cancel
drift. Full client/platform acceptance remains separate; a successful primitive
or OCR run does not close that gate.

P6 C37/C38 certifies native KB workflows through `scripts/probe-cortex-kb.ts`
(opt-in, isolated SQLite/PGLite/HTTP fixture, real Ollama/Pandoc/LibreOffice,
shared terminal auth). `BaseBackendAdapter.allowAutomaticOneShotRetry` defaults
to true; CoCo overrides false. KB conversion/dreaming wrappers must honor it for
execution errors and unusable output (empty, unparseable, wrong shape or no valid
items); never mark such CoCo batches processed or automatically resend
interrupted tool work. Partially valid output applies once like other adapters. Processor image format
policy is `oneShotImageFormat` (CoCo: png); prepare `.ai.png` siblings in the KB
image helper while preserving original bytes/media records and native image
gates. Review `test/cortexKbIntegration.test.ts`, the page-conversion/handler/
dreaming suites and CoCo backend tests. Native workflow success does not certify
Windows/Linux, full browser/PM2 acceptance, C26, or strict Memory execution.

P6 C39 certifies Workspace Context through the actual service/scheduler and
`scripts/probe-cortex-context.ts` (opt-in, isolated HTTP/data/workspace fixture,
shared terminal auth). Review `test/cortexContextIntegration.test.ts` and the
Workspace Context service/route suites when changing profile/model/effort
resolution, direct markdown updates, eligible Memory action validation/deletion,
cancellation, scheduler cadence, zero-source runs, disabled passivity or run
retention. Stopped/invalid runs must retain unaccepted Memory and must not resend
tool work. Direct context edits before failure are not rolled back. This
tool-enabled workflow does not enable strict CoCo Memory processors or close
the full client/PM2/platform gates.

P6 C40 certifies Routine proposal/chat/install and manual/scheduled execution
through `scripts/probe-cortex-routines.ts` (opt-in, isolated HTTP/data/workspace,
shared terminal auth, injected outreach stub). Review
`test/cortexRoutinesIntegration.test.ts` and the Routine service/route suites
when changing authoring, opt-in instructions, manifest configuration, runtime
folders/history/persistent state, schedules, timeout or notifications. Preserve
one native attempt on failure, drain timeout/shutdown before releasing ownership,
retain partial files without delivering failed-run notify.md, and keep actual
outreach disabled in compatibility probes. The native probe exercises the real
one-minute manifest deadline; deterministic tests fire the registered timer.
This does not certify a new stop API, full browser/PM2/platform acceptance,
C26, or strict CoCo Memory processing.

P6 C41 processor selection policy is shared in
`src/contracts/backendCapabilities.ts`. Preserve explicit processor profile IDs
through global/workspace normalization, restore and import even when missing,
disabled or incomplete; never erase them into a backend/default fallback.
Preflight registered static roles before discovery/invocation (restricted Memory,
tool-enabled workflows and sequential gleaning), while retaining native adapter
guards. Resolve/validate re-dream processors before wiping synthesis, and record
Context resolution failures as failed runs. Frontend projections/controls in
`screens/processorProfiles.ts` and `memoryProcessorSelect.jsx` retain unavailable
saved choices and require explicit changes. Review
`test/cortexProcessorSelection.test.ts`, the projection/rendered selector tests,
Memory/dreaming suites and full-bundle import coverage when changing these rules.
Unset defaults/legacy migrations and strict zero-tool Memory gates remain intact.

P7 C42 desktop profile/catalog projection lives in `profileCatalog.js`, catalog
ownership in `useProfileBackends.js`, and lazy composer controls in
`chat/composerPicks.jsx`. Settings/auth saves invalidate catalogs; retain pending
request generation checks in both the hook and API cache. Same-ID connection
changes and late/unmounted completions must not restore another catalog. Preserve
saved CoCo model/effort through unavailable discovery; discovery is not auth proof.
Keep CoCo remote OAuth in the dedicated setup panel rather than the generic
account log box. Review `test/cortexDesktopSelection.test.ts`,
`test/cortexProfileEditor.test.ts`, `test/profileMetadataCache.test.ts` and the
expanded `scripts/probe-cortex-auth.ts` for native responsive
profile/catalog/fresh-chat drift. This scoped desktop probe does not certify the
broader P7 decisions/queues/usage/mobile cases or C26's human handoff.

P7 C43 decision controls use shared `planRevision` role eligibility on conversation
metadata in both clients. Preserve rendered decision IDs, synchronous duplicate
exclusion and newer interaction/draft ownership across delayed replies/errors.
The verified native 1.2.35 planning-entry approve/decline schema may enter planning
in tool-enabled chat; it never grants finished-plan execution. Headless/restricted
or unknown entry stays denied. Rejection can end in text or another native gate;
never synthesize a permission card or resend a prompt. Review
`test/cortexInteractionUi.test.ts`, the interaction/store/mobile pipeline suites,
and `plan-entry.json`; run opt-in `scripts/probe-cortex-interactions.ts` for native
desktop/mobile questions/revision/rejection/approval drift. Its isolated PM2
fixture uses production assets and shared terminal auth. Do not run asset-mutating
full Jest concurrently with native browser checks. C26, C44 queue/reconnect,
usage/full mobile and platform acceptance remain independent.

P7 C44 pauses queues synchronously when Stop begins, before cancellation can
emit terminal frames or an older refresh can appear idle. Keep desktop Stop
available with drafts; mobile queue save/drain ownership belongs to
`useSendPipeline.ts` with current options and per-conversation suspension.
Preserve newer drafts/uploads and recheck pending/conversation/Stop state after
queue persistence. Explicit Resume sends queued follow-ups without replaying
interrupted work. Matching completion IDs resolve only `decisionBound` cards;
clients key off that frame flag and the input route off the adapter's
`decisionsRequireActiveTurn` policy, never the decision ID text; mobile
socket callbacks must retain current socket/conversation ownership. Review
`test/cortexQueueUi.test.ts`, `test/mobileStreamOwnership.test.ts`, the desktop
store/reducer and CoCo integration suites. Run opt-in
`scripts/probe-cortex-queue.ts` for native desktop/mobile question/queue/reconnect/
abort/resume drift, and the interaction probe when plan completion changes.
Persisted queues survive reload; mobile drafts retain their existing in-memory
scope. C26, strict Memory, C46/C47 and platform gates remain separate.

P7 C45 usage display policy lives in browser-safe
`src/contracts/usagePresentation.ts`; calculators remain provider-specific.
Keep CoCo Snowflake pricing unknown, cache buckets in total tokens, context
snapshots distinct from accumulated usage, and mixed ledger totals explicitly
incomplete. Desktop CoCo cards, Settings projection and mobile usage composition
belong to `chat/cortexUsage.jsx`, `screens/usageStats.js` and `usageBar.tsx`.
Review `test/cortexUsageUi.test.ts`, the CoCo integration/usage suites and run
opt-in `scripts/probe-cortex-usage.ts` for native client/reload/isolated PM2
restart evidence. Run browser probes separately from asset-mutating full Jest;
this scoped acceptance does not close C26, strict Memory, C46/C47 or platforms.

P7 C46 mobile attachment ownership belongs to `usePendingAttachments.ts`.
Chat uploads travel as explicit filename references in `contracts/streams.ts`;
resolve server-owned metadata under the conversation upload root in
`chat/attachments.ts` before accepting a turn. Never derive native media from
paths in prose, trust client paths/kinds, or admit symlink/cross-conversation files.
Both clients must retain these references for queued as well as immediate sends.
Keep selected OCR model/effort invocation-only in `contracts/uploads.ts` and the
upload route; preserve the stored chat selection and native media gates. Bind
late OCR to job/conversation/session/attachment identity and preserve current
drafts/selections; require explicit retry after failure. CoCo named-model effort
storage belongs to `chat/conversationPolicy.ts`: retain valid explicit values
without inventing a static catalog or loading native metadata under index locks;
native configuration validates profile-local support. Review the focused mobile
attachment/selection, contract/route/store/policy and CoCo integration tests.
Keep `test/chatAttachmentResolution.test.ts` aligned with the upload boundary.
Run opt-in `scripts/probe-cortex-mobile.ts` for native media/history/recovery and
the interaction probe for decision regressions. This browser/macOS evidence does
not certify physical mobile platforms, C26, strict Memory or Windows/Linux.
Dismiss the Conversation actions sheet when opening session history and keep
the read-only viewer below preview modals; retain real pointer checks in the probe.

P7 C47 extends `scripts/probe-cortex-auth.ts` with synthetic clipboard/lifecycle
checks on responsive Welcome/Settings. Keep synthetic callbacks browser-local,
report them separately from native fresh inference, and retain C26 as the human
handoff gate. Check complete URL/redirect transfer, terminal/reload clearing and
no persistent browser storage/history; active UI memory and clipboard are
transient transfer state. Run full Jest before rebuilding assets/browser probes.
Use the native URL's textbox role/accessible name in browser checks; exact HTML
label text can include the textarea value and falsely report absence.

P8 C48 optional install policy belongs to `src/services/cortexInstallation.ts`;
Install Doctor/Welcome use fresh shared-runtime discovery and require a responding
Cortex version after official standalone installation. Never treat it as login
proof or assume an npm package. Keep stable/noninteractive/skip-PATH invocation,
download-before-execute/temp cleanup, and disclose native shell-completion setup.
Review `test/cortexInstallation.test.ts` and
`test/cortexWelcomeInstallation.test.ts`; run opt-in
`scripts/probe-cortex-install.ts` for disposable macOS installation with spaced
home/app/override paths. Preserve existing macOS installer/release/update suites.
Windows stays documentation-only; Linux action policy is not native acceptance.
C49 update management and C51–C53 platform evidence remain separate.

P8 C49 updater policy/discovery/version projection belongs to
`src/services/cortexUpdates.ts`. Enable updates for the official macOS native
activation at `~/.local/bin/cortex`, with matching versioned distribution metadata.
Do not add per-version updater allowlists: new patch/minor/major releases retain
managed updates, as with Codex and Claude. Keep updater eligibility separate from
chat/login/media/strict-processor gates; show nonblocking compatibility cautions
only for differing stable targets. The native update probe can
copy a retained distribution via `CORTEX_UPDATE_TEST_COMMAND`; both HOME and
SNOWFLAKE_HOME must stay disposable. Update-row-only browser checks have no
version gate; the full auth probe retains its independent version gate.
Keep profile auth homes/secrets/channel out of the updater env, group the pinned
shared executable, and pass the checked full stable distribution to native
`update <target>`; passive checks must never run an updater. Revalidate before
mutation, reserve during preflight, recheck active chat, and await CoCo runtime
draining after successful or failed attempts. Verify fresh activation/version;
never automatically retry failures. Review `test/cortexUpdates.test.ts`,
`test/cortexUpdateRoutes.test.ts` and existing CLI/runtime/macOS regressions; run
opt-in `scripts/probe-cortex-updates.ts` for disposable native download/activation/
shutdown/failure/retry evidence. Its older build metadata and missing target are
synthetic controls, not old-release or authentication evidence. Other layouts
and native Windows/Linux remain manual until certified. Use
`CORTEX_UPDATE_UI_PROBE=1 npx tsx scripts/probe-cortex-auth.ts` for independent
update-row acceptance; its explicit scope is never a full auth-suite pass.

P8 C50 CoCo migration policy belongs to `src/services/cortexMigration.ts`.
Keep full-root bundles/checksums/backup/REPLACE unchanged. Exclude reserved native
plugin/login/verification temp folders on export and reject them on import,
including empty directories. OAuth jobs remain memory-only. Post-import checks
must be passive: resolve the runtime and safely inspect the selected connection,
never execute imported commands or start login/inference. Present files are not
auth proof; direct users to Check login. Keep shared/custom home semantics and
stale absolute paths explicit; never rewrite profile/processor choices during
import. Review `test/cortexMigration.test.ts`, `test/cortexDataMigration.test.ts`
and existing migration/route suites. Native cross-machine credentials, C26 and
C51–C55 acceptance remain separate.

P8 C51 passive CoCo version detection must use `--no-auto-update --version`
in runtime, Install Doctor and CLI Update. Preserve native user settings/auth.
Pin runtime commands to the captured executable realpath so version checks and
ACP/login launch the same retained distribution despite activation changes.
Keep profile command storage and updater activation discovery unchanged.
Keep `acp serve` and explicit `update <target>` prefixes exact: 1.2.35 sends a
prefixed root flag into terminal onboarding and rejects it on ACP. The login PTY
already disables automatic updates. Review runtime/doctor/updater/fixture tests
and rerun native install/update probes when changing this boundary.
`scripts/probe-cortex-macos.ts` exercises a local release package, real installer
helpers, a unique current-user LaunchAgent/private PM2, shared fresh auth,
desktop chat/restart/resume/Stop and owned cleanup. Its CLI is pinned;
retain both terminal HOME and SNOWFLAKE_HOME for shared credentials. A failed
isolated-HOME auth check is not evidence of a supported account-isolation flow. Its explicit kickstart does
not prove a new login event; public release/private Node bootstrap, macOS x64,
C26 and other platforms remain separate. Never run full Jest alongside browser
probes; rebuild assets afterward. Keep native activation snapshots and do not
silently certify an automatically downloaded CLI version.

C51 chat abort must await native runtime close before CortexTurn terminal done, even when
session/cancel acknowledges: native background shells can otherwise continue.
The next explicit turn reloads its saved session in a fresh process; never replay
interrupted work. Retained abort handles must match the current owner. Review
backend/turn/shots/integration/queue suites and rerun the native macOS and
queue probes when changing this boundary; keep low-level cancellation separate
from durable chat lease teardown.

C52 Ubuntu acceptance preparation is `scripts/probe-cortex-linux.ts` (opt-in).
Its preflight and generated-helper tests on macOS are not Linux evidence. Use
Ubuntu 24.04 x64/glibc as a regular logged-in user with a real systemd user
manager. The fixture uses a unique user unit/private PM2 and must not import the
terminal's HOME, D-Bus or credential environment into that manager. Fresh service
inference must prove saved credential reuse. Official Linux CoCo install/update,
credential-store behavior and new-login acceptance remain separate C52 gates;
the prepared runner alone does not certify them or enable managed Linux updates.
See `docs/research/cortex-code-linux-acceptance.md`.

C53 Windows x64 runtime preparation uses the shared CLI resolver for standalone
`%LOCALAPPDATA%\cortex\cortex.exe`, PATH and explicit `.exe` commands. Never
route CoCo through npm/Node/script shims. Normalize Windows child env and auth
scope case-insensitively; keep managed controls last and shared terminal auth.
Windows identity snapshots/handle-checked termination belong to
`cortexWindowsProcess.ts`; do not use POSIX groups or unchecked tree kills.
Cleanup failures must reject draining rather than authorize new work. Review
`test/cortexWindows.test.ts`, `test/cortexWindowsLaunch.test.ts` and
`test/cortexWindowsProcess.test.ts` alongside runtime/process/auth/doctor/update/
migration suites. Native PowerShell/ConPTY/auth/process/update acceptance is
still pending; simulated tests do not close C53. Keep Windows install/update
manual, other harness private-Node wrappers and appDir/macOS activation intact.
See `docs/research/cortex-code-windows-acceptance.md`.

C54 consolidated native commands are `CORTEX_CODE_E2E=1 npm run e2e:cortex-code`
and `CORTEX_CODE_E2E=1 npm run e2e:cortex-code-ui`. Use `-- --list` without
opt-in to inspect their catalogs; `-- --probe <id>` is a selected-scope run.
The shared runner pins retained 1.2.35, serializes ownership with a temporary
lock, isolates PM2/TMPDIR, supervises probe descendants and never retries failed
work. Keep the fixture root directly under `/tmp`: deep system-temp paths exceed
macOS tsx/PM2 socket limits. Track the private daemon separately from the probe's
ancestry and drain it without starting a replacement for stale PID files.
Share only `compatibility-report.json`; raw logs/native fixtures stay
private. Never remove an active lock or automatically clear a stale one without
checking its recorded owner and fixture cleanup. Freeze source during full V8
coverage collection; changing it can mix coverage mappings. Run full Jest before UI probes;
the UI runner rebuilds both clients. Its macOS catalog does not close C26,
strict Memory, Ubuntu/Windows, complete workflows or physical mobile gates.
Review `test/cortexCompatRunner.test.ts`, `test/cortexCompatProcess.test.ts` and
the consolidated-runner section in `docs/spec-testing.md` when changing it.

C54's native mobile run exposed Stop finishing its HTTP finalizer before the
CoCo stream consumer released its turn. CoCo may accept a new explicit turn
behind an aborted owner, but it must await native reset/drain, retain earlier
drains across another Stop, and never start a cancelled waiting prompt or clear
a newer owner from an older iterator. Healthy overlapping turns still reject;
cleanup failures do not start work. Keep the focused backend regression tests
and native queue/mobile probes aligned with this admission rule. Track pending
reset/drain promises independently of session-map entries, and include them and
previous cleanup in reset/shutdown completion even when no consumer is active.

C55 complete native workflows use `CORTEX_CODE_E2E=1 npm run
e2e:cortex-code-workflows` (chat, KB, Context, Routines, mobile/OCR). Keep the
separate `e2e:cortex-code-auth-control` expected-failure catalog free of saved
account selection; an empty native home can omit the model catalog, so preserve
Cockpit's configuration guard and check native inference separately. Never
weaken production guards to reach a missing-auth prompt. Validate each fixed
workflow outcome in `cortexCompatReports.ts`, not just a top-level pass.
The browser fixture is isolated and PM2-managed; real-adapter service fixtures
remain in-process. Chat's governed Memory uses a separate authenticated Claude
processor; C35 separately certifies CoCo strict Memory through its native
headless path below. KB needs real Ollama/Pandoc/
LibreOffice; Routine outreach stays a stub. Missing dependencies must fail,
never silently skip, mock or retry. Preserve short temporary roots, shared auth,
private report material and full-Jest-before-browser ordering. See the C55
matrix in `docs/spec-testing.md`; no full browser coverage of every workflow,
physical mobile, human OAuth or additional platform support is implied.

C56's explicit capability deferrals and evidence needed to lift them live in
`docs/research/cortex-code-capability-decisions.md`. Keep current vendor docs,
native terminal features and Cockpit's version-tested contracts distinct. Never
enable goals/agents/steering, additional media, pricing, account isolation or
strict Memory from a documentation claim alone. Public setup is documented in
`docs/user/cortex-code.md`; C59 ADR/mobile/PR preparation and final evidence live
in `docs/design/cortex-code-review.md`. ADR-0099 remains Proposed until merge
under ADR-0001. Review preparation does not publish a PR or release.

C35 restricted text ownership lives in `cortexRestricted.ts`,
`cortexRestrictedPolicy.ts` and `cortexRestrictedStream.ts`, separate from ACP.
Default/false allowTools must use the native headless zero-tool path; never
upgrade it to ACP/tool-enabled execution. Admit only macOS arm64 and standalone
1.2.35+191333.f82de3d91715 after passive pinned version/distribution checks.
Keep the private CORTEX_HOME **and cwd**, disable hooks via private hooks.json,
MCP/skills/auto-profiles, force standard mode, retain all 48 exact deny names,
and require empty tool/skill/plugin/MCP/slash startup catalogs before prompts.
Wrap arbitrary input as literal JSON text so native slash/shell dispatch cannot
run it. Preserve terminal HOME/SNOWFLAKE_HOME auth; this is not account isolation.
Unexpected tool/control/session/result frames fail closed. One deadline covers
startup/sequences; never replay, and await owned cleanup before temp deletion.
Review the focused restricted process/stream, Memory/selector and migration tests;
run `CORTEX_RESTRICTED_PROBE=1 npx tsx scripts/probe-cortex-restricted.ts` or the
workflow catalog's `--probe restricted` for native drift. Preserve actual outgoing
zero-schema/resource capture, working hook/MCP positive controls, real governance/
extraction/consolidation and active abort/fresh inference evidence. Other builds
and platforms stay gated. Titles/summaries retain fallback. This C35 proof
supersedes earlier strict-Memory deferrals only in the exact scope documented in
[the C35 report](docs/research/cortex-code-restricted-processors.md).

# Google Antigravity Compatibility

Approved local chat now registers `AntigravityAdapter` for standalone macOS arm64
`agy` builds (`1.5.9` baseline, verified across live `1.5.9 -> 1.5.28` self-updates)
and shared terminal login. No VM/nofork/second CLI installation or credential copying. Historical foundation-only rules below
record earlier gates; local tracked-process cleanup is explicitly not universal
containment. Retain escape controls and cleanup-failure admission barriers.
Native owner/factory belongs in `antigravityNativeRuntime.ts`, turn orchestration
in `antigravityTurn.ts` and facade in `antigravity.ts`; production never imports
another harness or probe. Prepare prebuilt `native/` helper during development/
release build, never compile at startup. Pin before launch, capture root before
initialize, seal session/config synchronously and use runtime.configure for
intentional mutation. Unknown interactions retire owner, no replay/replacement.
Stop HTTP/runtime share one drain before terminal/finalization; duplicate Stop
waits it and transport cleanup failures must not become ordinary cancellation.
Native close snapshots observed ownership before root exit/reparenting, sends
identity-checked SIGSTOP parent-first and verifies stopped metadata for all live
tracked owners/new children before checked SIGKILL. Do not interrupt a child or
close native PTYs while its parent can continue a command sequence. Stopped is
live, not drained; failed quiescence still rejects after checked best-effort KILL.
Check deadlines per helper/snapshot; one KILL failure must not skip independently
checkable stopped owners. Keep checked KILL concurrency bounded and begin pipe
close waiting after scope cleanup settles, preserving both failures.
No SIGCONT, group signals or marker adoption. Actual app Stop/marker-absence/fresh
turn and full regression pass, as does selected desktop/mobile-view text/selection/
history/reload/private-PM2 cleanup. Selected browser decisions/Stop/queues/usage
now pass; background workflows and physical-mobile coverage remain separate. Historical primitive Stop receipts
do not certify the current drain.
Deferred client acceptance uses selected `ANTIGRAVITY_UI_SCOPE=decisions|lifecycle|
usage` in the same private-PM2 runner (default text). Scope reports require actual
desktop/mobile outcomes, not script preparation. The decisions6/lifecycle8/usage4
turn scopes pass exact supported outcomes, not richer forms/plans/workflows.
Mobile Stop precloses WS; assert HTTP drain/history/process absence and a new
explicit queued-turn terminal, not receipt of done on the closed socket.
Keep scenario mechanics in
`antigravityUiScenarios.ts`, fixture/native ownership in `probe-antigravity-ui.ts`.
Fixed-choice desktop answers must include their rendered decision ID to reject
stale callbacks. Antigravity desktop usage has its own cache-inclusive chip/card;
mobile shows all four counters and unknown price, never Snowflake-specific copy
or occupancy-as-consumption. Freeze source/full tests before production assets/
browser scopes; no normal service restart or new capability enablement implied.
Preserve explicit profile/model/effort, deny auto-default promotion independently
of implementation, never fallback missing/reset identities to another provider.
Fresh Check login uses owned one-shot nonce only; discovery is not authentication.
Readiness lives in `antigravityReadiness.ts`; only exact verified auth-required RPC
evidence means signed out, all unknown request failures keep authentication null.
Preserve fixed typed reasons through wrappers, never raw native text/data. Reuse
the check-session catalog; no redundant test-route native owner. Model discovery
uses confirmed inference-free configuration and preserves original default model.
Cache selected-model effort separately from baseline models and other model queries;
keep omitted effort native-default. Failed saves cannot launch login checks and
same-ID profile edits must retire late readiness. Catalog/check cleanup rejection
must preserve admission barriers, not resolve into ordinary cancellation/success.
`AntigravityAdmission` (`BackendCleanupError`) is the single cross-owner failed-drain
authority shared across `AntigravitySessions` (including `bindAdmission` and spontaneous
`client.closed` idle/turn failures), `AntigravityShots`, `AntigravityAdapter` (Stop,
reset, catalog, idle eviction and shutdown) and `CliProfileAuthService` /
`checkAntigravityProfile`. Active-turn `onSessionReset` and `shutdown` share `cancelOwner`
with Stop so `turn.abort()` suppresses buffered positive output until native drain.
HTTP chat preflight (`streamRoutes.ts`) checks `assertSendAdmission()` and returns `503`
without `Retry-After` before persisting a user message or minting MCP tokens when
cleanup failed or permanent shutdown closed admission; OCR (`uploadRoutes.ts`) catches
metadata discovery rejections as `502`. Reusable shutdown gates catalog/processors while
draining and reopens cleanly when no failure latched.
The exact Settings/catalog scope passes with one fresh check runtime and zero chat/
OCR sends. Use `ANTIGRAVITY_UI_SCOPE=catalog` after frozen full tests/rebuilds. A
nondefault native model can legitimately lack recognized effort choices; require
absence, never copy default-model efforts. Clear saved effort with wire null on
immediate/queued sends; omission alone retains server state. Preserve failed native
receipts and correct only demonstrated probe mechanics, never replay an inference.
Managed login/install/update, restricted Memory/other media/goals/plans/agents/steering remain
gated. Review native-runtime/turn/backend/integration/lifecycle/HTTP-stop suites,
run full Jest before rebuilding browser assets, then selected real application/
MCP/UI probes separately. Public policy/platform/account isolation/escaped safety
remain limits, not installation failures or confirmed ACP prohibitions.
A40 PNG support is exact `gemini-3.8-flash`/1.5.9/macOS arm64, with retained native
image capability and immutable server-owned upload bytes. Native primitive,
application chat/OCR/standalone KB and selected desktop/mobile-view media receipts
are distinct. Keep media scenarios in `antigravityMediaUiScenarios.ts`; require
actual OCR/cache/newer drafts, pixel-only replies, filename references, exact
question-tool success, queue reload/drain and checked private-PM2/native cleanup.
Pending questions still block composer queue admission; API queue evidence is not
that composer claim. Desktop OCR keeps job/session/path/selection/view ownership;
retired requests cannot insert/cache onto another owner or restore old metadata.
Reset retains non-reentrancy until the old request settles, then permits explicit
retry. Preserve model/effort in actual API serialization and use manual synthetic
fixture names without altering production naming. Review attachment/media/store/
rendered-OCR/request tests; full Jest precedes rebuild/native browser runs. A40
does not enable JPEG/PDF/audio/video/artifacts/strict Memory/visual Office formats,
physical devices, other models/platforms or normal service/Routine activation.
Unattended processor preparation belongs to `antigravityShots.ts` and
`antigravityProcessorTurn.ts`, never the human-chat turn owner or inherited
transcript replay. Require explicit allowTools:true/profile, one total deadline,
owned sequential ACP session and awaited failure/cancel/shutdown cleanup. A failed
cleanup must latch global admission, not only a throwaway unique job ID. Retain
native default mode; exact once-only command/configured-MCP grants require claimed
reply and observed owner correlation. Unknown questions/plans/grants, failed tools
and empty output fail even after native end_turn. No retry/strict Memory/media
enablement follows. A33/A34 actual native eightjob/nineprompt processor scope
passes and enables only explicit toolEnabled/sequential. Require structured
run_command exit_code0 even when native status is completed; raw malformed statuses,
changed default mode and changed input before grant fail. Full KB/Context/Routine
workflows remain separate, not certified by processor metadata.
For A35 actual KB text acceptance, use the production adapter/service/storage
boundary, never another harness's native fixture or output rewriting. Shared
gleaning uses literal NO_ADDITIONAL_ENTRIES for legitimate no additions; keep
legacy blank compatibility where the adapter permits it and fail nonempty
nonmarker prose without replacing existing entries. No-retry synthesis cold-
start/synthesis/new-topics with empty operations must retain pending entries;
non-synthesis empty results and partial application warnings retain existing
semantics. Dream Stop is cooperative, not active native cancellation; adapter
shutdown owns active drain. Text-only Pandoc/LibreOffice/Ollama/SQLite/PGLite/native
source-read/MCP evidence cannot enable media/OCR, Context/Routine, strict Memory
or new platform roles. Native probes require private data and bounded attempts,
no automatic resend and checked teardown before deletion. No normal settings
or routine activation is authorized by compatibility work.
Actual A35 text scope passes `ANTIGRAVITY_KB_PROBE=1` through
`scripts/probe-antigravity-kb.ts` with real Pandoc/LibreOffice/Ollama768/PGLite,
text format/reuse, native sequential glean/materialized topic membership/rebuild,
converted+entry read receipts, native KB searches/revoked tokenHTTP401 and
postdispatch cancelled digest/noentries/noretry/fresh response. This is not
executing-tool interruption, arbitrary application reasoning or image/OCR
certification; retain A35 media and A36/A37 separately. Fixed synthetic tool/
path budgets are fixture-only, never runtime grant overrides or fake outputs.
A36 Context preparation uses actual selected processor/service/scheduler and
run-owned AbortSignal, not a new harness coordinator. BackendCleanupError in the
shared backend base is the service-visible unproved-drain boundary; Context must
record/propagate it as failed even after caller abort, preserving admission latch.
Stop acknowledgement does not prove cleanup: await the active processing promise
and independently verify observed processes before replacement or fixture removal.
Zero-source visibility cancellation uses the same stopped boundary and must not
advance completed scan cadence. Accepted Memory action validation precedes service
consumption; exact references/assets and inactive/unaccepted Memory remain intact.
Direct Context edits before failure are not rolled back. Native Context evidence
must remain separate from processor/KB receipts, media/strict Memory and Routines.
A36 actual native `ANTIGRAVITY_CONTEXT_PROBE=1 ANTIGRAVITY_CONTEXT_EFFORT=high`
via `scripts/probe-antigravity-context.ts` passes6prompts: scan/uploadreads/context
writes, maintenance activeMemoryfold/service deletion/silentupdate/inactive-retain,
exact refs/assets, native Memory/reference reads, cadence/scheduler/retention,
Stop ack plus pendingrun/observed drain/inboxretention, fresh maintenance and
disabled passivity. Global/override native effort is high;24deterministiccases
separately prove low-to-high selection and failure/lateStop/mid-deletion behavior.
Unknown/incomplete failedtools remain strict. Native newfile diff can omitoldText;
accept as outcome only, neverartifact. Exact native503capacity error prose fails
processor completion withoutretry. Routines/A35media/strictMemory remain open.
A37 Routine acceptance reuses existing authoring/proposal/service infrastructure
and tool-enabled ephemeral owner. Keep every compatibility execution route bound
to the injected outreach stub; the main chat router has a separate real notifier.
Read the private installed authoring contract before native proposal creation;
only fixture-owned production routes install/schedule inside disposable data.
Native failed runs retain partial output/state but never deliver their notify.md.
Require real one-minute manifest deadline plus observed owner drain/fresh execution;
shorter processor/fired-timer evidence is not native Routine timeout acceptance.
No normal Routine activation or new Stop endpoint follows. Scheduler due counts
skip starting/running reservations and are not terminal-completion receipts.
A37 native `ANTIGRAVITY_ROUTINES_PROBE=1` through
`scripts/probe-antigravity-routines.ts` now passes4processorcalls/5prompts/6sessions:
actual authoringread/proposedfiles/install/manual/scheduled/history/state1/2/
stubnotification/explorer/retention, real minute timeout with fixed native command
WaitMsBeforeAsync120000 and live revalidated/bin/sleep in final deadline second,
retained partial output/no final/no notify/cursorunchanged/no finishedmarker,
original run+observed drain and fresh Routine/state3/disabledpassivity. No invented
Cwd input/command_status/retry or incomplete-tool relaxation. Review19integration
and21probe cases plus Routine service/routes when changing this boundary. Optional
Overwrite omission is fixture-admitted only for a new target, never existing
state. Failed earlier receipts remainfailed; broader client/platform/media/strict
Memory/publicpolicy/account/escapedcontainment remain independent. The failed-native
no-notify boundary is not transactional: generic post-success persistence/retention
can recordfailed after notification; A37 adds no outreach rollback.
A38 research-only `probe-antigravity-restricted.ts` now records G11 deferral:
custom agenttools[] retains60inittools, candidate hooksfire and attempted custom
Gemini loopback model route yields0wire captures. No shared-auth zero-tool proof,
MCP/plugin/slash positive certification or restricted Memory enablement. Native
ERROR/exit0 and missing captures neverpass. Keep private HOME/cwd, home/repo read
denial, keychain/externalnetwork denial, checked observed drain and exclusive0600
evidence writes; native internal request retries are separate from Cockpit prompt
resend. Review research report/tests; never import another harness's restrictions
or interpret formatterNONE as notools. A39 remainsdeferred.
Base native HTTP/WS chat, cold resume and command permission passed in local scope.
`ANTIGRAVITY_MCP_APPLICATION_PROBE=1` preserves the default `search` scope and adds
`ANTIGRAVITY_MCP_SCOPE=governed` (`scripts/antigravityMcpGovernedProbe.ts`), passing
governed `memory_note` (via a separate `restrictedText` Memory processor; Antigravity
strict Memory stays gated) + `kb_ingest`, stale-decision `409`, workspace-disabled
`403` on both Memory and KB MCP servers, `<cwd>/AGENTS.md` + `systemPrompt.append`
turn-boundary refresh (`antigravityAgentsDigest`), router shutdown/restart port+token
rotation, and Memory+KB `401` revocation across reset/archive/delete/workspace-archive/
shutdown. Do not claim Antigravity strict zero-tool Memory, Ollama semantic embeddings
or full browser workflows from this receipt. Keep actual
application results separate from earlier synthetic-loopback shim research.
A44 Antigravity migration policy lives in `src/services/antigravityMigration.ts`.
Keep full-root bundles, SHA-256 checksums, backup-before-replace and exact `REPLACE`
confirmation unchanged. Exclude reserved Antigravity `mkdtemp` check/probe/packaging
folders on export and reject them on import (including empty ZIP directories and
manifest-only entries). Post-import checks must remain passive: inspect `configDir`/
auth-env boundaries (without disclosing env values), reviewed 1.5.9 macOS arm64
executable SHA-256 and packaged helper manifest without executing imported commands
or starting ACP/login/inference; present binaries are never auth proof, so direct
users to Check login. Preserve explicit and unset defaults plus processor/chat/media
selections without auto-promotion. Review `test/antigravityMigration.test.ts` and
`test/antigravityDataMigration.test.ts` alongside `test/dataMigrationService.test.ts`.
A45 packaged macOS arm64 acceptance lives in `scripts/probe-antigravity-macos.ts`
(`ANTIGRAVITY_MACOS_PROBE=1 ANTIGRAVITY_MACOS_ASSETS_READY=1` after frozen-source
full Jest and both production client builds). Build the prebuilt helper into scratch,
package a local release archive with `--native-helper-dir`, verify `SHA256SUMS`,
extract under `<install>/releases/<packageRoot>` with `<install>/current` symlink,
materialize config/plist via real `scripts/install-macos.sh` helpers under a unique
current-user LaunchAgent label and private `PM2_HOME` inside `/tmp/ag-macos-*`, and
retain shared terminal `HOME` for Keychain credential reuse. Never compile at install
or startup, touch `com.agent-cockpit.server` or normal PM2 state, or claim public
release download, private Node bootstrap, new-login trigger, macOS x64, Linux/Windows,
account isolation or escaped-child containment from this receipt. Review
`test/antigravityMacosProbe.test.ts` alongside `test/macosInstallerScript.test.ts`,
`test/releasePackage.test.ts` and `test/updateService.test.ts`.
A41 explicit artifact and native image-generation delivery live in
`src/services/backends/antigravityArtifacts.ts` and `antigravityImageSubagent.ts`:
project completed owned-turn binary `resource.blob`, binary `image` blocks,
output/execute tool `file:` `resource_link` URIs, assistant `<!-- FILE_DELIVERY:... -->`
markers (only after completed output-capable tool work, max 10 markers, 20 MiB/artifact,
50 MiB/turn), and trajectory-scoped `generate_image` / `invoke_subagent`
(`TypeName: "image-generator"`, projected as `ImageGen` in `antigravityEvents.ts`)
outputs under `<HOME>/.gemini/antigravity-cli/brain/<sessionId>` (holding the 1.5.9
turn open across background `image-generator` completion + `transcript_full.jsonl`
wake-up text, isolating pre-turn baselines and verifying image magic bytes) via
`O_NOFOLLOW` + pre/post `BigIntStats` snapshots (`scripts/probe-antigravity-imagegen.ts`).
A42 standalone discovery/install lives in `src/services/antigravityInstallation.ts`
and `InstallDoctorService` (`antigravity-cli`, `antigravity-cli:official-install`):
discover `~/.local/bin/agy`, verify `darwin_arm64.json` `sha512` (or explicit archive
override `sha256`) before extraction, accept any valid standalone semver, and never
assume npm, modify shell profiles, overwrite existing `~/.local/bin/agy` or claim
auth proof (`Login has not been checked.`).
A43 Codex-style update policy lives in `src/services/antigravityUpdates.ts` and
`CliUpdateService`: inspect standalone Mach-O pin before passive `--version`
(`AGY_CLI_DISABLE_AUTO_UPDATE=true`), enable in-place `[pin.path, 'update']` on
user-writable standalone binaries without blocking version cautions (`blocksAutoUpdate: false`,
`updateCaution: null`, Homebrew `/Caskroom/`/`/Cellar/` marked `unknown`), strip
`AGY_CLI_DISABLE_AUTO_UPDATE` only on explicit `update`, gate updates on `hasActiveWork()`
across chat/processors/catalog/auth-checks, drain runtimes without retry, and verify
post-update standalone Mach-O + semver (`>= expectedLatestVersion`). Runtime ACP
launch (`antigravityRuntime.ts`, `antigravityNativeRuntime.ts`, `antigravityContinuity.ts`)
retains Mach-O + `verifyAntigravityExecutable` TOCTOU pinning and fingerprint recycling
across versions, captures `agentInfo.version` dynamically, normalizes `1.5.10+`
`mode` to `'default'` via `session/set_config_option`, and passes `1.5.26+`
`_meta.antigravity.eagerMcpServers` / `forceAllToolsEager: true` when MCP servers are attached.
A35/A40 PNG vision allowlists `gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-4-carbon`,
`gemini-4-neon` and `gemini-4-argon` across standalone CLI versions (`antigravityAttachments.ts`),
resolves omitted OCR/KB models to the verified model, enforces `<= 5 MiB` / `<= 20M px` in
`ensureAiReadyImage` and isolates LibreOffice `-env:UserInstallation` profiles (`probe-antigravity-kb-visual.ts`).
A30 read-only history/ownership strips `[Uploaded files: ...]` and `FILE_DELIVERY` in
`sessionsModal.jsx` with inline preview + generation cancellation, preserves drafts and
completed uploads across session reset and mobile conversation switches while aborting
in-flight XHRs, and omits `Pin` in `ReadOnlySessionScreen` (`antigravityHistoryUiScenarios.ts`).

## Shared boundaries and historical foundation evidence

Earlier foundations retained `harness:'antigravity'` without a runnable adapter;
that unavailable-only registration policy is superseded by approved local chat
above, not by an isolated primitive pass. Keep the implementation tracker in
`docs/design/antigravity-implementation-plan.md` current and distinguish research,
deterministic tests and native acceptance. Dedicated transport/types belong in
`antigravityProtocol.ts` and declaration-only `src/types/antigravity.ts`; do not
import another harness adapter. Preserve unavailable saved selections, block
automatic defaults and implicit legacy processor roles. Profile-local discovery
and fresh Check login use the reviewed native owner; managed login/install/update
remain unavailable independently.
Consumer OAuth eligibility requires vendor policy clarification; do not infer it
from official ACP support, extract tokens or impersonate an editor. Strict Memory
requires actual zero-tool evidence, and headless tool-denial SUCCESS does not
establish workflow completion. Retain the per-request/subscriber reply handle for
async ACP decisions, never answer by raw native ID; unsubscribe invalidates its
claims. An unavailable saved profile is not deleted: require explicit reset
replacement before another provider receives historical discussion. See
`docs/spec-antigravity.md` and Proposed ADR-0101.
`antigravityRuntime.ts` prepares filesystem-only candidates with native-format,
content and realpath identity pins; these are not vendor provenance or launch
authority. Keep candidate environment private. The registered factory adds
reviewed-build/platform launch admission; earlier filesystem-only/anonymous
receipts alone cannot enable discovery or certify stable updater suppression.
Format-only simulated platform tests do not certify native support.
POSIX process foundations live in `antigravityProcess.ts`. Keep fresh child-only
UUID ownership, 250ms idle scans, current UID/PID/start/group checks and private
transient environment inspection. Drain failures/observation gaps must reject
and retain admission barriers; root-only fallback is not success. Windows is
explicitly unavailable. Local Node process fixtures do not close native A14/G03.
Never adopt/signal by leaderless PGID or combined ps argv/environment marker alone.
Markers detect ambiguous survivors and reject; tracked UID changes reject too.
Use opt-in `scripts/probe-antigravity-native.ts` for pinned 1.5.9 macOS arm64
anonymous version/initialize/new/list/EOF evidence, not production start. Keep
disposable HOME, minimal env, tested outbound-denied/local-listener sandbox and private logs.
No login/model/tool/update requests; passing smoke cannot close A13/G02 or A14/G03.
Lifecycle ownership belongs in `antigravitySessions.ts`: the default factory still
rejects unavailability, while the registered adapter supplies the reviewed native
factory. Reserve before await, keep unique per-acquisition release handles and
publish shared drains before abort callbacks.
Injected factories register ownership before async preparation; close early/late
owners on cancellation. Cleanup failure retains admission barriers; shutdown
awaits all owners and distinguishes reusable from permanent. Fixture lifecycle
proof never certifies native updater/universal containment/public account eligibility.
`antigravityModels.ts` validates native catalogs and preserves per-model effort
defaults; set responses must confirm the full selected-model invariant or retire
the owner. `antigravityAuthVerification.ts` proves one fresh synthetic nonce only,
never retries, returns no native payload and does not certify strict zero-tool.
User-authorized shared-login research is separate from unresolved public setup
eligibility; official ACP documents personal/cached auth, not an isolation promise.
Per-turn event ownership lives in `antigravityEvents.ts`: exact generation/session,
no history/late updates, scoped tool IDs and one terminal. Invalid decoding must
poison/retire the owner, never become end_turn success. Tool content/diffs are not
artifact bytes; metadata usage is not accumulated billing. Synthetic native-read
acceptance remains separate from shell/Stop, decisions, workflows and registration.
ACP1.5.9 usage lives in `antigravityUsage.ts`: per-turn consumed totals, separate
cache input and thoughts already included in output. Never transfer headless's
cumulative baseline rule to ACP. Validate explicit counters/total equation,
charge once per generation and keep live context used/size out of token billing.
Historical primitive continuity and current base HTTP/WS cold resume have their
own scoped receipts; child usage overlap and prices remain unknown.
`antigravityInteractions.ts` owns the observed1.5.9 command permission schema and
explicit copied-native-name MCP admission described below.
Never auto-approve or use RPC/tool IDs as answer authority: require opaque browser
decision ID/generation and exact rendered Allow/Deny. Displayed command must match
literal rawInput.CommandLine. Unknown/restricted/plan schemas stay denied; supported
single-select elicitation belongs to the separate question module below. Native
synthetic Deny proof does not certify current Allow execution or Stop.
Single-form elicitation lives in `antigravityQuestions.ts`, distinct from permissions.
Keep unknown/multi/freeform/URL/plan schemas denied, native option const IDs private,
opaque browser generation, claim readiness and synchronous terminal retirement.
Exact synthetic Allow and observed shell/sleep Stop/root-crash are narrow research
proof, not escaped-child containment or durable browser acceptance. Use
`ANTIGRAVITY_E2E=1 npm run e2e:antigravity -- --probe <id> [...]` or
`--group <primitive|application|workflow|browser|platform>` for selected native
checks (`browser`/`platform` additionally require `ANTIGRAVITY_COMPAT_ASSETS_READY=1`
after frozen-source full Jest and client builds); `--list` has no launch. The runner
pins and re-verifies both `agy` 1.5.9 and the packaged native helper, scrubs inherited
`PM2_HOME`/`AUTO_UPDATER_TEST_MODE`/`COCKPIT_CORTEX_MCP_0_*` values, projects
`adapterRegistered:true` and `completeIntegrationCertified:false`, preserves failed/
unknown cleanup locks and never retries prompts. Residual mandatory gates/deferrals
live in `docs/research/antigravity-capability-decisions.md`; selected passes do not
certify deferred capabilities or non-macOS platforms. Updater locked test mode
proves exact branch only, not stable arbitrary-duration suppression.
macOS identity inspection lives in `antigravityMacProcess.ts` plus the C source helper.
Keep microsecond starts as exact strings, effective/real UID checks, individually
revalidated TERM/KILL and awaited signal failures. Native watches must not run ps;
cleanup retains private marker ambiguity checks, never marker-only kills. Build
the production helper only during development/release builds; historical research
compiles use private scratch. Pin helper before root spawn and do not impose
Xcode/npm-native dependencies on app startup. SDK compile/fixture pass does not
certify native agy cleanup or escaped-child containment.
The exact libproc EPERM path may read independent KERN_PROC_PID metadata only
after complete PID/start/bothUID/size/time validation. Never treat empty/denied
sysctl as disappearance, fall back on arbitrary errors or expose whole kinfo_proc.
Preserve native errno before kill0; mixed sources still require both pre-signal
identity checks. Run the native-mac C syscall-fault suite as well as wrapper/scope
tests. Observed Stop/root-crash passes do not eliminate PID TOCTOU or scan escape.
Session preparation lives in `antigravityContinuity.ts`: use history-free resume,
validate returned same ID/catalog/default permission mode and never automatically
replace a failed saved session. Resume can reset thinking effort; reapply explicit
model/effort before prompting. Native synthetic cold recall/turn-local usage does
not certify interrupted work, actual MCP or persisted application continuity.
Review both continuity suites and use the selected native `continuity` scope.
Prebuilt helper packaging lives in `build-antigravity-native.js` and
`antigravity-native-bundle.js`; compile only at build time, stage fixed verified
files through release packaging and passively pin through
`antigravityNativeHelper.ts`. Never impose compiler/PATH fallback at startup.
Review native-helper/escape and release-package/workflow/macOS installer suites;
use the opt-in packaging probe for local archive/admission/drain evidence.
Markerless escaped fixtures explicitly expose observed-only drain limits; do not
mark G03 closed or adopt by marker/group after a passing packaging check.
Mac helper terminating signals use public task-name audit tokens and
`proc_signal_with_audittoken`, not numeric kill. Bracket exact start/bothUID
metadata with matching tokens; release every acquired name right. Handle direct
errno return and never equate stale-token ESRCH with gone without independent
absence. Use BSM accessors, no private proc-info token construction/debug ports
or raw-kill fallback. Review syscall/audit native/escape suites and rebuild helper
package; native Stop/root-crash evidence stays separate from escaped discovery.
Normal ACP updater observations live in `antigravityUpdaterLifecycle.ts` and its
opt-in lifecycle probe. No test mode/prompts/login/update, private pinned copy/
HOME, bounded updater+last-check state and guarded idle/EOF/drain. Finite60-second
nonmutation does not certify suppression or15/30-minute/activation behavior;
review lifecycle/catalog/supervisor tests and keep G02 partial. Recheck interrupts
after asynchronous report/cleanup before publishing successful compatibility.
Explicit stdio preparation belongs in `antigravityMcp.ts`: array env, absolute
executables and actual app Node, bounded private copies and no ownership-marker
override. `antigravityContinuity.ts` sends current MCP plus optional native
`_meta.antigravity.systemPrompt.append` on new/resume, never top-level systemPrompt
for1.5.9. Review MCP/probe/continuity suites; native `instructions` passes refreshed
append only. Initial MCP turn failed closed on unverified permission activity.
Captured eager MCP `other` requests now require explicit copied native-name
admission, literal Run name title and bounded matching args/rawInput in
`antigravityInteractions.ts`. Only opaque rendered Allow/Deny grants decisions;
default [] denies MCP, unknown lazy/ask_permission wrappers remain denied. Native
research passed real copied shims against synthetic loopback responses and refreshed
scratch AGENTS after cold resume. Those historical receipts did not test actual
governed services/revocation/app wiring; the current app-search scope above is separate.
Probe grants only predefined exact inputs after observed pending ID/name/full-input
correlation and committed response; reject pre-grant progress, reused starts,
backwards states, premature terminal and sparse unknown updates. Review MCP/
interaction/compatibility suites. Never auto-approve production decisions or infer
complete G06/application acceptance from this narrow pass; native server identities
and broad grant targets are not inferred from titles or underscore-splitting names.
No-child feasibility lives in research `antigravityForkBoundary.ts`/native fixtures,
not runtime launch authority. Seatbelt no-fork blocks fork/spawn/escape but is
deprecated/private; child-only public RLIMIT_NPROC soft/hard0 blocks5 variants,
not arbitrary-child lifetime. Never set server/Jest resource limits or infer a
per-tree quota from UID counts. Pinned anonymous ACP passes no-fork; native shared
login fails at session/new because /usr/bin/security is denied. No token-copy/
plaintext-login/broad child exception workaround. Review fork-boundary/probe and
existing anonymous-owner tests; reuse guarded EOF/drain, validate copy digest
before launch and keep universal G03 containment uncertified. Approved local chat
uses observed identity-checked cleanup without these restrictions or a VM. Native
terminal --sandbox, launchd groups, coalitions and ES notifications do not close
the universal escaped-child containment gate.

# Server Management

NEVER run `node server.js` directly. This causes orphan processes and port conflicts.

Always use pm2:
- Start: `npx pm2 start ecosystem.config.js`
- Restart: `npx pm2 restart [sitename]`
- Stop: `npx pm2 stop [sitename]`
- Logs: `npx pm2 logs [sitename]`

# Commits & PRs

- Use the GitHub CLI (`gh`) for GitHub interactions: creating PRs, reading PR/issue state, commenting, requesting reviews, applying labels, and checking CI. Use local `git` for local repository operations such as status, diff, branch, add, commit, and push.
- Do not use GitHub web/API connectors for normal repository work unless `gh` cannot perform the required action or the user explicitly asks for a different tool.
- Submit normal ready-for-review pull requests. Do not create draft PRs unless the user explicitly asks for a draft.
- All commits, PRs, issue comments, and other GitHub-visible activity must be authored as Daron Yondem using the configured local git/GitHub account.
- Do NOT mention AI assistants, agents, automation, or generated output in commit messages, PR bodies, issue comments, branch names, or release notes.
- Do NOT add tool-generated co-author lines in commit messages.
- Do NOT add generated-by footers in PR bodies.
- Do NOT add `Co-Authored-By: Claude ...` lines in commit messages.
- Do NOT add "Generated with Claude Code" footers in PR bodies.
- **Never use auto-closing keywords (`Closes`, `Fixes`, `Resolves`) for an issue unless the user has explicitly said the PR fully resolves it.** Default to non-closing references (`Refs #N`, `Re #N`, or just `#N`). This repo uses merge commits, so the keyword in any individual commit message lands on `main` verbatim and closes the issue on merge - fixing only the PR body is not enough. When in doubt, ask whether the issue should close on merge.
- Before submitting a PR, always:
  1. Run existing tests and ensure they pass.
  2. Add new tests for any new functionality or endpoints.
  3. Update existing tests if behavior changed.
  4. Evaluate mobile PWA impact. For every feature or behavior change, explicitly consider whether `mobile/AgentCockpitPWA`, `public/mobile`, mobile UX, PWA metadata, tests, or specs need updates.
  5. Update the spec docs to reflect all changes (endpoints, methods, UI behavior, test file list).
  6. Evaluate whether `AGENTS.md` needs updates. If the change introduces or changes a recurring architecture convention, ownership boundary, verification command, or agent workflow, update `AGENTS.md` in the same PR.

# Releases

- Before triggering the production release workflow, follow [`docs/release-workflow.md`](docs/release-workflow.md).
- Installer, release packaging, install-state, install-doctor, and self-update changes must preserve existing macOS production behavior. When a change targets Windows or another platform, explicitly verify the macOS-compatible path with focused tests such as `test/macosInstallerScript.test.ts`, `test/releasePackage.test.ts`, and relevant `test/updateService.test.ts` coverage, or document why a macOS check was unavailable.
- Linux production release support targets Ubuntu 24.04 LTS x64/glibc first. Keep Alpine/musl, NixOS, WSL, Linux arm64, and 32-bit Linux unsupported unless a later tested decision changes the support matrix. Linux installer/updater changes must preserve the macOS symlink activation path and Windows appDir activation path.
- macOS and Linux installers must register current-user session startup by default while keeping PM2 as the app supervisor: macOS uses `~/Library/LaunchAgents/com.agent-cockpit.server.plist`, Linux uses the `agent-cockpit.service` systemd user unit, and `--no-auto-start` records intentional manual startup. Do not replace this with privileged LaunchDaemons/system services or no-login operation unless a future ADR changes the model.
- Windows Claude/Codex CLI detection and launch fixes must prefer installer-managed package entrypoints under `<installDir>\cli-tools` before npm `.cmd` shim fallbacks, persist that prefix to the current user PATH when Agent Cockpit installs CLIs or applies Windows production self-updates, prefer package entrypoints discoverable beside PATH-visible npm shims before spawning `claude.cmd`/`codex.cmd`, still detect self-installed Windows CLIs from the user's PATH, use the shared Windows runtime resolver across backend/auth/doctor/update paths, and keep the macOS direct-command path unchanged.
- Manual Windows development startup builds must invoke `npm.cmd` through the existing `.cmd` wrapper path; do not switch startup build preflight back to bare `npm` on Windows.
- Windows terminal wrappers for Agent Cockpit-managed CLIs must not require a global Node install. When Codex or Grok Build is installed under `<installDir>\cli-tools`, installer repair reruns, Install Doctor, self-update, and CLI update paths must repair `codex.ps1`/`codex.cmd` and `grok.ps1`/`grok.cmd` so they invoke the recorded private `node.exe` and package entrypoint directly; keep this Windows-only and do not add the private runtime directory to the user PATH unless a future decision explicitly changes that.
- Welcome setup-auth changes for Claude/Codex must preserve system-wide CLI auth reuse: setup profiles must not retain `configDir`, `CLAUDE_CONFIG_DIR`, or `CODEX_HOME`, so terminal `claude`/`codex` and Agent Cockpit share login state. Keep explicit non-setup account-profile isolation available for users who configure separate profiles.
- Windows Claude setup-auth verification must also complete Claude Code's terminal onboarding marker in the user's normal `%USERPROFILE%\.claude.json` after `claude auth status --json` reports `loggedIn: true`; otherwise `claude auth status` can pass while plain terminal `claude` still shows first-run login selection. Keep this Windows-only and do not write that global file for isolated profiles using `CLAUDE_CONFIG_DIR`.
- Production self-update restart health must prove the target release is actually serving `/api/chat/version` with the expected version, not merely that some process answers the port. Use app-local PM2 commands for Windows target and rollback releases; do not reintroduce `npx pm2` into Windows restart/rollback paths.
- Windows installer ZIP extraction should remain non-interactive in user-facing PowerShell. Use the installer `System.IO.Compression.ZipFile` helper instead of `Expand-Archive` when editing `scripts/install-windows.ps1`, unless a later tested implementation proves it does not reintroduce console progress stalls.
- Windows installer readiness probing should avoid `Invoke-WebRequest` against HTML pages; use a raw .NET HTTP request so PowerShell page parsing/security prompts cannot pause the install while waiting for `/auth/setup`.
- POSIX self-update restart launchers must not depend on the executable bit of
  `<dataDir>/restart.sh`: invoke through `sh`, chmod after every write, and keep
  macOS/Linux installer repair runs chmodding stale restart scripts before PM2
  starts the app.
- Release preparation is agent-owned: generate `docs/releases/v<version>.md` from commits, merged PRs, closed issues, and code changes between release versions, then share it with the human for review.
- Use [`docs/release-notes-prompt.md`](docs/release-notes-prompt.md) when generating the per-release document. Do not ask the human to draft release notes from scratch.
- Validate the GitHub Release body with `npm run release:notes -- --version <version> --out /tmp/agent-cockpit-release-notes.md` before triggering `.github/workflows/release.yml`.

# Specification Documents

The project specification lives under `docs/` as a wiki-style collection of markdown files. Start at [`docs/SPEC.md`](docs/SPEC.md) for the index and overview.

- These documents are the **single source of truth** for the project. They must contain every endpoint, data model, behavior, and implementation detail needed to rewrite the project from scratch.
- When making changes to the codebase, always update the relevant spec file(s) to reflect the new state.
- Include maximum detail - spec documents should be precise enough that a developer unfamiliar with the codebase can reimplement any feature from the spec alone.
- The root `SPEC.md` is a thin redirect; all content lives in `docs/`.
- Keep current canonical specs at the top level as `docs/spec-*.md`. Store
  supporting design plans under `docs/design/`, empirical research and findings
  under `docs/research/`, and obsolete compatibility/history notes under
  `docs/archive/`. Update `docs/SPEC.md` and `docs/spec-coverage.md` when moving
  or adding docs in these categories.

# Architecture Decision Records (ADRs)

Decisions about *why* the system is shaped the way it is live in [`docs/adr/`](docs/adr/README.md). SPEC documents describe *what is true now*; ADRs describe *why we chose this and what we rejected*. See [ADR-0001](docs/adr/0001-record-architecture-decisions.md) for the practice itself.

## When to write an ADR

Before opening any PR, evaluate whether it warrants an ADR. Write one if **at least one** of these applies:

- Hard to reverse (data model, public API, dependency choice, build system)
- Crosses multiple subsystems
- The obvious choice was rejected
- Sets a pattern future PRs will follow

**Skip otherwise**: routine bug fixes, small features inside one module, formatting changes, version bumps, dependency patch bumps, documentation-only changes, test-only changes.

When in doubt, lean toward writing one - but keep the bar honest. Over-writing produces noise.

## How to write one

1. `npm run adr:new -- "Short title in present tense"` - scaffolds the file with the next sequential ID and the standard frontmatter.
2. Fill the sections: **Context**, **Decision**, **Alternatives Considered**, **Consequences**, **References**. Keep it concise - a tight ADR is more useful than a thorough one nobody reads.
3. Set `tags` and populate `affects` with code paths and docs whose existence depends on this decision (lint validates each path exists unless the ADR is tagged `historical` or the path is under a retired prefix listed in `scripts/adr-lint.js`).
4. Update relevant SPEC sections to reflect the new state, and cross-link them to the ADR. SPEC says *what*; ADR says *why*. Do not duplicate.
5. Commit alongside the implementation in the same PR branch - the ADR is part of the PR, not a follow-up.
6. Set `status: Proposed` if you want to leave room for the maintainer to push back; default to `Accepted` once you and the maintainer agree on the direction.

## Rules

- Filename pattern: `NNNN-kebab-title.md` (zero-padded sequential ID).
- Status lifecycle: `Proposed` -> `Accepted` (on merge) -> optionally `Deprecated` or `Superseded` later.
- Once `Accepted`, content is immutable. Only `status` and `superseded-by` may change. Reversing or revising = a new ADR that supersedes the old.
- Link-only updates to Accepted ADRs are allowed when repository documentation
  is reorganized and the linked target moves. Do not use link maintenance as an
  excuse to change the recorded decision text.
- Do **not** edit `docs/adr/README.md`. CI regenerates it from frontmatter on every PR touching `docs/adr/**`.
- The lint job (`npm run adr:lint`) validates frontmatter, filename, status/superseded-by rules, required sections, and that every path in `affects:` exists unless the ADR is tagged `historical` or the path is under a retired prefix listed in `scripts/adr-lint.js`. Run it before pushing if you want fast feedback.
