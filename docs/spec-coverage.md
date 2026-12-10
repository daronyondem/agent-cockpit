# Documentation Coverage and Feature Flows

[<- Back to index](SPEC.md)

---

This document is the coverage map for the repository documentation. The source
of truth is the current working tree. The canonical behavior remains in the
feature specs linked below; this file records how docs, source files, tests, and
diagrams line up so future changes can see what must be updated.

## Audit Method

1. Inventory tracked documentation with `git ls-files '*.md' '*.mdx' '.kiro/**'`.
2. Inventory source files under `server.ts`, `src/**`, `public/**`,
   `mobile/AgentCockpitPWA/**`, `scripts/**`, and `test/**`.
3. Compare route declarations in `server.ts`, `src/middleware/auth.ts`, and
   `src/routes/chat.ts` against `docs/spec-api-endpoints.md`.
4. Compare environment/config usage against `docs/spec-server-security.md` and
   `README.md`.
5. Compare top-level test files against `docs/spec-testing.md`.
6. Check each feature subsystem below has at least one canonical spec section,
   source path set, test evidence, and diagram coverage.

## Documentation Inventory

A18/A19/A28 readiness owns `antigravityReadiness.ts`, typed fixed local reasons and
browser-safe `contracts/antigravity.ts`; model queries use
`contracts/profileMetadata.ts`. Native preparation preserves safe reason evidence,
not RPC text/data. Profile test reuses its check-session catalog, while selected-
model discovery has no inference. Focused server/route and client behavior tests
cover default/effort ownership, per-model cache partitioning, stale completions,
failed saves and preserved unavailable choices. Native browser acceptance remains
separate from deterministic tests and cannot certify arbitrary error signatures.
Native `ag-ui-2g5uSD` now passes Settings discovery/fresh check, both client catalogs,
saved unavailable/reload/race outcomes and checked private-PM2 cleanup. Exact one
check runtime proves no redundant test-route owner. Nondefault absent-effort and
explicit default-model controls are separately asserted; no hosted access follows.

A40/A35 PNG media owns `antigravityAttachments.ts` (`gemini-3.8-flash` and
`gemini-4-hydrogen`), native initialization image capability, model catalog
projection, omitted-model forwarding (`uploadRoutes.ts`, `ingestion.ts`), bounded
`.ai.png` downscaling (`ensureAiReadyImage`), isolated LibreOffice slide profiles
(`pptxSlideRender.ts`), and `probe-antigravity-kb-visual.ts` (`ag-kb-Qx0J88`).
A41 explicit artifacts & native image generation own `antigravityArtifacts.ts`,
`antigravityImageSubagent.ts`, `probe-antigravity-artifacts.ts` (`ag-artifacts-Isy57Z`)
and `probe-antigravity-imagegen.ts` (`ag-imagegen-UaWeEn`). A42/A43 standalone discovery,
manifest `sha512`-verified non-overwriting install, Codex-style passive update checks +
in-place `agy update`, and active-work reservation own `antigravityInstallation.ts`,
`antigravityUpdates.ts`, `probe-antigravity-install.ts` (`ag-install-1OyQHf`) and
`probe-antigravity-updates.ts` (`ag-updates-sFCdix` via `agy-compat-4NQlcH`, plus live
`1.5.28` `chat` + `mcp-search` `agy-compat-HtRvXo`). A30 session history & composer ownership owns read-only file
stripping/preview in `sessionsModal.jsx`, mid-flight send-rollback guards, mobile
per-conversation draft/upload retention, and `antigravityHistoryUiScenarios.ts`
(`ag-ui-Kz9lWC`).
Focused byte/init/model/service/nativeprobe/browserhelper tests cover trusted
conversation upload-root versus server-owned processor parents, immutablePNG
limits, original/prompt bytes, OCR invocation-only selection and no-retry KB
image-only fallback. Native primitive1prompt and actual app3prompt receipts are
separate from the accepted browsermediascope. No new browser-safe contract or mobile
upload workflow; existing filename-only references/queue/OCR controls are reused.
Desktop late OCR ownership is guarded in `streamStore.js` and `chat/composer.jsx`
with job/session/path/selection and rendered-view retirement tests. Media browser
outcome guards also reject failed/foreign tool completion and incorrect question
answers before accepting queued-image success. No additional native capability
is enabled by these fixes; browser acceptance remains independently collected.
Native `ag-ui-CzXS5L` passes the bounded desktop/mobile-view media scope with8
original inferences, actualOCR/cache/drafts/uploads/pixelreplies/questioncompletion/
queue reload+drain and checked cleanup. `frontendOcrRequest.test.ts` verifies
desktop invocation model/effort serialization; no physical-device or broader-media
claim follows. Normal app data/service/auth are unchanged.

A38 adds research-only `probe-antigravity-restricted.ts` and focused evidence/
gateway/wrapping/cleanup tests plus `research/antigravity-restricted-processors.md`.
Native candidate remains unproved:0outgoing captures,60init tools and hookfired.
No production role/Memory/transport/UI contract change; A39 deferred on G11.

A37 adds `test/antigravityRoutinesIntegration.test.ts` for actual production
adapter/decoder over memory ACP plus private chat/Routine routes/files/history/
state/explorer. The19-case scope covers configuration, passivity/proposals,
scheduling, retained partial failures without retries/outreach, awaited cleanup
and failed-drain admission. The generic Routine scheduler now skips active
starting/running reservations before counting due starts, with an independent
held-run regression. Native Routine acceptance remains separate;
no new browser-safe contract, capability flag, mobile management or Stop API.
The native `ag-routine-FqTt1k`4call/5prompt/6session receipt passes actual authoring/
proposal/install/manual/scheduledfiles/state/history/stubnotification/retention,
real minute timeout/live sleep near deadline/failedpartial nooutreach/checkeddrain,
fresh run and disablepassivity. Deterministic19integration+21probe cases stay
separate from native reasoning/tool evidence. Real outreach/browser/platform/
strictMemory/media/account/policy/escapedcontainment remain independent.

A36 adds actual-adapter/in-memory ACP `antigravityContextIntegration.test.ts`
and bounded native `probe-antigravity-context.ts` with its preflight/privacy/tool-
scope tests. Context service uses generic BackendCleanupError, final-error sealing/
shared Stop persistence, cancellation-aware successful cursor finalization and
beforeeach accepted Memory consumption checks. Source planning/profile overrides,
active-inbox validation, exact reference/assets preservation, no-source/disabled
passivity, run/scheduler cadence and retention remain the existing architecture.
Direct markdown edits/in-flight deletion are not rolled back. Web/mobile share
the existing tool-enabled processor selector; no new UI contract or capability
is introduced. Native Context receipts remain independent of A35/strict Memory/
Routine/media/platform evidence.
Native sixprompt A36 Context scope now passes actual source/Memory/reference
reads, contextwrites, acceptedMemory service deletion, exact assets/reference
preservation, cadence/scheduling/retention, Stopack/pending-run/process drain/
inboxretention/fresh maintenance. Deterministic24integration+20probe tests remain
separate from native receipt. Omitted-oldText native creation diffs are outcome-
only; exact observed503capacity text is a processor failure even with end_turn.

A35 adds `test/antigravityKbIntegration.test.ts` and opt-in
`scripts/probe-antigravity-kb.ts`/`test/antigravityKbProbe.test.ts` for actual
adapter/service text workflows. Shared `knowledgeBase/digest.ts` uses explicit
NO_ADDITIONAL_ENTRIES for zero-addition gleaning and rejects nonempty noentry
garbage; `knowledgeBase/dream.ts` retains pending no-retry synthesis batches on
empty operations. Generic tests cover preserved old entries/source lineage,
one-attempt parse diagnostics and no-op pending state. Native conversion/vector/
MCP/source-read/application outcomes need separate receipts; image/OCR and A36/A37
remain outside this slice. Web/mobile selectors already use the declared explicit
toolEnabled/sequential metadata, so no new UI contract or capability is introduced.
Native A35 text scope passes actual local Pandoc/LibreOffice/Ollama/PGLite paths,
safe-text Office/PDF conversions/reuse, same-session glean, persisted synthesis
topics/memberships/rebuild, native source reads/KB searches/revocation and
postdispatch cancelled digest/no entries/no retry/fresh inference. Report uses
HTTP401 for the existing revoked-token handler. Local PDF backup raster is
explicitly not native media support; failed receipts remain failed and private.

Antigravity unattended processor ownership adds focused `antigravityShots.ts`
and `antigravityProcessorTurn.ts`, adapter overrides and declaration-only job
types. Deterministic suites cover explicit tools preflight, sparse inputs,
original same-session sequence, deadline/abort/shutdown cleanup and global failure
barriers, exact observed permission correlation and strict tool/result completion.
The opt-in native processor fixture uses actual installed ACP/native adapter and
application Memory lexical MCP; scoped evidence precedes capability registration.
Restricted Memory/media and complete KB/Context/Routine workflows remain separate.
Actual processor acceptance passes8jobs/9prompts with correlated grants, real
file output/sequence/failure/cancel/timeout/fresh/MCP receipts. Scoped role policy
now enables toolEnabled/sequential only; normal chat still requires human decisions.

Antigravity's approved installed-local chat now adds the registered native owner,
turn and adapter, explicit shared-login check/profile model catalog, real HTTP/WS
session/decision/Stop/persistence/MCP wiring and desktop/mobile saved selection
policy. Focused application/lifecycle tests and opt-in actual application/MCP/UI
probes accompany `docs/spec-antigravity.md`; independent deferred feature/public
policy/platform/universal-containment limits remain explicit. Earlier foundation
inventory below records historical unavailable status, superseded by this scope.

Deferred browser/usage coverage adds a focused Antigravity desktop usage card,
mobile four-counter breakdown and fixed-choice rendered decision ownership.
Behavior regressions live in `antigravityUsageUi.test.ts`,
`antigravityInteractionUi.test.ts` and `antigravityQueueUi.test.ts`; selected
native decision/lifecycle/usage scenarios live in `antigravityUiScenarios.ts`
under the existing private-PM2 `probe-antigravity-ui.ts` owner. Scenario preparation
does not imply native acceptance; each result stays scoped in the tracker.
Selected native decisions/lifecycle/usage now pass separately: 6/8/4 attempts,
checked private PM2 cleanup and unchanged normal service/settings. A29/A31/A32
close for their supported browser scope, not processors/richer forms/media/full
workflows/physical devices. Final settled-source aggregate is recorded after exit.

Antigravity's current foundations are specified in `docs/spec-antigravity.md`,
tracked in `docs/design/antigravity-implementation-plan.md`, and grounded by
`docs/research/antigravity-acp-evaluation.md`. Proposed ADR-0101 records dedicated
ACP ownership and independent capability/account-policy gates. Its profile,
admission, transport and client-selection suites verify deterministic boundaries,
not authenticated native chat or workflows. Source coverage includes shared
profile/role contracts, settings/runtime identity, auth/updater no-launch gates,
`antigravityProtocol.ts`, desktop/mobile unavailable-selection owners, Settings
retained profile cards and explicit reset-replacement projection. The transport's
per-request/subscriber reply handles invalidate nonclaiming observers, unsubscribed
owners and stale handles across native ID reuse.
`antigravityQuestions.ts`, native updater/question/containment probes and
`run-antigravity-compat.ts` add exact-build single-form ownership, automatic-update
branch controls and observed native descendant evidence; registration still gated.
The residual audit is `research/antigravity-capability-decisions.md`; public status
is `user/antigravity.md`. New suites cover question/containment/catalog/supervisor
boundaries, not native desktop/mobile or full provider compatibility.
`antigravityContinuity.ts` and its two focused suites add one exact native cold
resume, fresh turn-local usage and explicit effort reapplication without history
or prompt replay; production conversation/MCP persistence remains gated.
Native helper build/staging/admission is covered by `antigravityNativeHelper.test.ts`,
native escape limits by `antigravityEscape.test.ts`, and archive/workflow behavior
by release-package/workflow/macOS installer regressions. Canonical packaging is
specified in Antigravity/deployment specs; no production start is enabled.
Public task-name token signaling adds native `antigravityAuditSignal.test.ts`
and C fault controls for direct errors/stale versions/rights; no private ABI or
unchecked numeric terminating fallback, and no escaped-discovery certification.
Updater lifecycle observation adds bounded private state/normal anonymousACP idle
and distinct catalog receipts, with tests for finite scope and interrupted report
publication. It does not override G02 or assert a recurringACP updater schedule.
Explicit MCP preparation/real synthetic-loopback shim fixtures are covered by
`antigravityMcp.test.ts` and `antigravityMcpProbe.test.ts`; continuity tests add
current MCP and exact native instruction append parameters. Native append refresh
passes separately; exact native MCP decisions/actual shims and scratch AGENTS
refresh now pass new/coldresume with token/endpoint rotation. Unknown schemas stay
denied. G06 remains partial for governed services/revocation/broader instructions
and app wiring; production registration remains blocked.
No-child feasibility adds native fork/spawn/escape denial and child-local hard
resource-limit controls in `antigravityForkBoundary.test.ts`, plus passive copy/
pin and anonymous failure-report tests in `antigravityForkBoundaryProbe.test.ts`.
Anonymous no-fork startup passes; native keyring session preparation fails before
prompts. This rejected restriction is research, not G03/production containment.

| Documentation group | Files | Purpose |
|---|---|---|
| Project entry and setup | `README.md`, `ONBOARDING.md`, `BACKENDS.md`, `docs/README.md`, `docs/user/*.md` | Product overview, self-hosting, backend capability comparison, and end-user guides including local Ollama/OpenCode model setup and Workspace Routines. |
| Agent guidance | `AGENTS.md`, `CLAUDE.md`, `.kiro/steering/claude-md.md` | Repository instructions for coding agents and cross-tool compatibility. |
| Canonical spec index | `SPEC.md`, `docs/SPEC.md` | Thin root redirect plus the canonical spec table of contents. |
| Canonical feature specs | `docs/spec-data-models.md`, `docs/spec-api-endpoints.md`, `docs/spec-backend-services.md`, `docs/spec-grok-build.md`, `docs/spec-cortex-code.md`, `docs/spec-workspace-context.md`, `docs/spec-routines.md`, `docs/spec-server-security.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/spec-deployment.md`, `docs/spec-testing.md` | Current implemented behavior by area. |
| Coverage and diagrams | `docs/spec-coverage.md` | This traceability matrix and cross-feature flow diagrams. |
| Release operations | `docs/release-workflow.md`, `docs/release-notes-prompt.md`, `docs/releases/README.md`, `docs/releases/v*.md` | Agent-owned release preparation, release-note generation prompt, and per-release developer detail documents. |
| Design/planning docs | `docs/design/cortex-code-implementation-plan.md`, `docs/design/claude-code-interactive/*.md`, `docs/design/knowledge-base/*.md`, `docs/design/context-map.md`, `docs/archive/*.md` | Proposed CoCo harness implementation tracker, implemented design intent, and historical planning context. Archive files are historical support only; status headers point readers to current specs where behavior has moved. |
| Research/findings | `docs/research/*.md`, `docs/parity-decisions.md` | Durable empirical findings, review-cycle reports, intentional parity differences, the Grok Build ACP evaluation, the pre-integration CoCo evaluation in `docs/research/cortex-code-acp-evaluation.md`, and pending Ubuntu/Windows acceptance preparation in `docs/research/cortex-code-linux-acceptance.md` and `docs/research/cortex-code-windows-acceptance.md`. |
| ADRs | `docs/adr/*.md`, `docs/adr/README.md`, `docs/adr/_template.md` | Architecture decision history. Accepted ADR content is normally immutable, with link-only maintenance allowed during documentation reorganization when explicitly approved. |

## Source Coverage Matrix

Rows that cite `src/types/index.ts` cover the declaration-only server type
surface re-exported by that barrel, including the focused domain modules under
`src/types/`.

| Feature or subsystem | Source evidence | Canonical docs | Test evidence | Diagram coverage |
|---|---|---|---|---|
| CoCo C53 Windows runtime preparation | Shared CLI resolver; `cortexRuntime.ts`, `cortexWindowsProcess.ts`, `cortexProcess.ts`; auth/connection/doctor/update/migration boundaries | `docs/spec-cortex-code.md`, `docs/research/cortex-code-windows-acceptance.md`, `docs/spec-testing.md`, Proposed ADR-0099 | `test/cortexWindows.test.ts`, `test/cortexWindowsLaunch.test.ts`, `test/cortexWindowsProcess.test.ts`; existing Windows/macOS regressions | Windows x64 standalone discovery, hidden literal launch, case-insensitive auth/env and identity-checked cleanup are implemented with simulated tests. Native Windows acceptance remains open; manual install/update and existing appDir/private-Node wrappers remain intact. |
| CoCo P1 profile/capability foundations | `src/contracts/cliProfiles.ts`, `src/contracts/backendCapabilities.ts`, `src/contracts/chat.ts`, `src/contracts/responses.ts`, `src/types/cliProfiles.ts`, `src/types/backends.ts`, `src/services/cliProfiles.ts`, `src/services/settingsService.ts`, `src/services/chat/workspaceInstructionStore.ts`, `src/services/backends/mediaCapabilities.ts` | `docs/spec-cortex-code.md`, `docs/spec-data-models.md`, `docs/spec-api-endpoints.md`, `docs/spec-backend-services.md`, Proposed ADR-0099 | `test/cortexProfiles.test.ts`, `test/backendCapabilities.test.ts`, `test/mediaCapabilities.test.ts`, `test/settingsService.test.ts`, `test/chatService.workspace.test.ts`, `test/cliUpdateService.test.ts` | Current rule tables in CoCo spec; chat registration is specified under P5. |
| CoCo P5 durable chat/managed MCP | `src/services/backends/cortex.ts`, `cortexPlugin.ts`, `cortexSessions.ts`, `cortexErrors.ts`, `src/contracts/streams.ts`, `src/routes/chat/streamRoutes.ts`, `src/ws.ts`, desktop/mobile interaction projections | `docs/spec-cortex-code.md`, `docs/spec-api-endpoints.md`, `docs/spec-backend-services.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/spec-testing.md`, Proposed ADR-0099 | `test/cortexBackend.test.ts`, `test/cortexPlugin.test.ts`, `test/cortexIntegration.test.ts`, runtime/reducer/store/mobile suites, `scripts/probe-cortex-chat.ts` | Native macOS 1.2.35 real Memory/KB, separate Memory processor, idle/restart nonce and artifact probe passed. Fixtures cover refresh/recovery/worktrees/relocation/controls. Full native UI/OS restart/platform acceptance and processors remain later gates. |
| CoCo P4 shared authentication setup | `src/contracts/cortexAuth.ts`, `src/types/cliAuth.ts`, `src/services/cortexConnections.ts`, `src/services/cortexOAuth.ts`, `src/services/cortexLogin.ts`, `src/services/cortexAuth.ts`, `src/services/cortexAuthVerification.ts`, `src/services/cliProfileAuthService.ts`, `src/routes/chat/cliProfileRoutes.ts`, `web/AgentCockpitWeb/src/cortexSetup.jsx`, `scripts/probe-cortex-auth.ts` | `docs/spec-cortex-code.md`, `docs/spec-api-endpoints.md`, `docs/spec-data-models.md`, `docs/spec-backend-services.md`, `docs/spec-frontend.md`, Proposed ADR-0099 | `test/cortexConnections.test.ts`, `test/cortexOAuth.test.ts`, `test/cortexLogin.test.ts`, `test/cortexAuthVerification.test.ts`, `test/cortexAuth.test.ts`, `test/chat.cortexAuth.test.ts`, `test/cortexSetupUi.test.ts`, existing CLI auth/profile/runtime suites | Implemented setup; native saved-auth UI passes; actual human remote-browser acceptance C26 remains pending. |
| CoCo P6 ephemeral execution/OCR | `src/services/backends/cortexShots.ts`, `cortex.ts`, `cortexTurn.ts`, `cortexInteractions.ts`, `cortexAttachments.ts`, `src/types/cortex.ts`, `src/types/backends.ts`, `web/AgentCockpitWeb/src/screens/processorProfiles.ts` | `docs/spec-cortex-code.md`, `docs/spec-backend-services.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/spec-testing.md`, Proposed ADR-0099 | `test/cortexShots.test.ts`, `test/processorProfiles.test.ts`, turn/interaction/attachment/backend suites, restored-selection case in `test/memoryMcp.test.ts`, `scripts/probe-cortex-processors.ts` | C33/C34/C36 implemented and native 1.2.35/macOS probe passed. Restricted work remains gated; Full native client/platform acceptance remains open. C37/C38 evidence follows below. |
| CoCo P6 KB workflows | `src/services/backends/base.ts`, `cortex.ts`, KB `ingestion/pageConversion.ts`, visual handlers and `dream.ts` | `docs/spec-cortex-code.md`, `docs/spec-backend-services.md`, `docs/spec-data-models.md`, `docs/spec-testing.md`, Proposed ADR-0099 | `test/cortexKbIntegration.test.ts`, page-conversion/handler/dream suites, CoCo backend tests, `scripts/probe-cortex-kb.ts`, `test/helpers/cortexKbFixtures.ts` | C37/C38 passed native CoCo 1.2.35/macOS conversion/gleaning/dreaming/glossary/real embeddings/MCP/re-dream/interrupt acceptance. Full client/platform acceptance remains open. |
| CoCo P6 Workspace Context | `src/services/workspaceContext/service.ts`, existing CoCo ephemeral adapter/runtime | `docs/spec-cortex-code.md`, `docs/spec-workspace-context.md`, `docs/spec-testing.md` | `test/cortexContextIntegration.test.ts`, service/route suites, deterministic CoCo process fixture, `scripts/probe-cortex-context.ts` | C39 passed native CoCo 1.2.35/macOS scan/upload, profile/effort overrides, accepted Memory folding/deletion, references/assets, cadence/retention, stop/fresh inference. Strict Memory, C26, Full client/platform acceptance remains open. |
| CoCo P6 Routines | `src/services/routines/service.ts`, existing Routine contracts/routes and CoCo ephemeral adapter/runtime | `docs/spec-cortex-code.md`, `docs/spec-routines.md`, `docs/spec-testing.md` | `test/cortexRoutinesIntegration.test.ts`, Routine service/route suites, deterministic CoCo process fixture, `scripts/probe-cortex-routines.ts` | C40 passed native CoCo 1.2.35/macOS HTTP/WS proposal/install, manual/scheduled files/state, stub outreach, retention, real one-minute timeout without resend/delivery and fresh inference. Full client/platform acceptance remains open. |
| CoCo P6 processor selection | Shared `backendCapabilities.ts`, settings/workspace normalization, Memory/KB/Context/Routine/OCR preflights and focused frontend projections | `docs/spec-cortex-code.md`, `docs/spec-data-models.md`, `docs/spec-backend-services.md`, `docs/spec-api-endpoints.md`, `docs/spec-testing.md`, Proposed ADR-0099 | `test/cortexProcessorSelection.test.ts`, projection/rendered selector, Memory/dreaming and full-bundle migration suites; existing native processor probe | C41 preserves explicit unavailable IDs without fallback, enforces roles before discovery/work, retains failed state/data and visible disabled choices. Native CoCo 1.2.35/macOS processor/OCR/cancel/fresh probe passes; client/platform/strict Memory gates stay separate. |
| CoCo P7 desktop profiles | Shared config completeness, Settings profile cards, `profileCatalog.js`, `useProfileBackends.js`, API cache and lazy composer picks | `docs/spec-cortex-code.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/spec-testing.md`, Proposed ADR-0099 | Rendered desktop/editor/cache tests; expanded native PM2 auth/UI probe | C42 native macOS/1.2.35 editor/save/default/catalog/icon/hidden controls and browser inference passed. Same-ID changes and late responses cannot restore stale catalogs. C43–C47, C26, strict Memory and platform acceptance stay separate. |
| CoCo P7 decisions | Shared `planRevision` role policy, desktop cards/store, mobile cards/send pipeline and focused native interaction module | `docs/spec-cortex-code.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/spec-api-endpoints.md`, `docs/spec-testing.md`, Proposed ADR-0099 | `test/cortexInteractionUi.test.ts`, Grok UI/store/mobile pipeline/CoCo interaction and integration suites, sanitized `plan-entry.json`, opt-in `scripts/probe-cortex-interactions.ts` | C43 native macOS/1.2.35 production desktop/mobile questions, custom text, revised gates, rejection without execution, approval-controlled write, exact decision generations and one original prompt passed. Separate standard-chat entry does not authorize execution; headless/restricted entry denied. C26, C44–C47, strict Memory and platforms stay separate. |
| CoCo P7 queued input and cancellation | Desktop composer/store/pure reducer and mobile send/connection/card composition | `docs/spec-cortex-code.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/spec-api-endpoints.md`, `docs/spec-testing.md`, Proposed ADR-0099 | `test/cortexQueueUi.test.ts`, `test/mobileStreamOwnership.test.ts`, extended store/integration suites, opt-in `scripts/probe-cortex-queue.ts` | C44 native macOS/1.2.35 desktop/mobile queue/reconnect, held replies, one queued execution, cancellation/descendant drain, reload/resume and plan regressions passed. Stop pauses before cancellation; newer draft/upload/decision ownership survives late work. Full usage/mobile/platform acceptance remains independent. |
| CoCo P7 usage display | Shared `usagePresentation.ts`, desktop CoCo card/Usage projections and mobile `usageBar.tsx` | `docs/spec-cortex-code.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/spec-testing.md`, Proposed ADR-0099 | `test/cortexUsageUi.test.ts`, extended CoCo integration, pricing/usage suites; opt-in `scripts/probe-cortex-usage.ts` | C45 native macOS/1.2.35 desktop/mobile display, reload, isolated PM2 restart and ledger reconciliation passed; unknown Snowflake prices, all token/cache buckets, context snapshots and existing harness costs remain honest. Full mobile/setup/platform gates stay separate. |
| CoCo P7 current mobile acceptance | Shared stream/upload contracts, focused chat attachment/policy modules, mobile OCR/send/actions/session layers and desktop immediate/queue sends | `docs/spec-cortex-code.md`, `docs/spec-mobile-pwa.md`, API/backend/data/frontend/testing specs, Proposed ADR-0099 | Mobile attachment/selection/history tests, upload resolver, extended route/contract/store/CoCo integration suites; opt-in `scripts/probe-cortex-mobile.ts` plus C43/C44 rechecks | C46 native macOS/1.2.35 profile/model/effort, PNG/text/OCR/cache, thinking/tools/replay, immutable artifact/history preview/download and Stop/fresh inference passed. Shared terminal auth is retained; C26, strict Memory, C47 and physical/mobile/platform gates stay separate. |
| CoCo P7 consolidated client/responsive authentication | Existing responsive `cortexSetup.jsx`, expanded `scripts/probe-cortex-auth.ts` and full desktop/mobile behavior suites | `docs/spec-cortex-code.md`, frontend/mobile/testing specs, implementation tracker | Expanded `test/cortexSetupUi.test.ts`, 171-suite full V8 run, native saved-auth/browser inference and six synthetic clipboard/lifecycle/storage cases | C47 passes at 1280/390/320 px on Welcome/Settings. Native and synthetic evidence are separate; no runtime/API/PWA behavior change. C26, conditional strict Memory, C54 packaging and physical/native platform gates remain independent. |
| CoCo P8 optional installation | `cortexInstallation.ts`, Install Doctor/Welcome and `scripts/probe-cortex-install.ts` | CoCo/API/backend/frontend/mobile/testing specs, Proposed ADR-0099 | Focused installation and rendered Welcome suites; existing macOS installer/release/update regressions; real disposable macOS install | C48 covers native 1.2.35 install/refresh/discovery/spaced commands/auth-home separation. Version detection is not authentication; native Windows/Linux and C49 updates remain separate. |
| CoCo P8 native CLI updates | `cortexUpdates.ts`, CLI Update orchestration/route draining, `scripts/probe-cortex-updates.ts` | CoCo/API/backend/frontend/mobile/testing specs, Proposed ADR-0099 | Focused updater and real route tests, existing CLI/runtime/macOS regressions, disposable native update and saved-auth UI probes | Version-independent official macOS installation eligibility; future patch/minor/major and successive-version policy regressions. C49 native 1.2.35/1.2.37 download/activation/shutdown/reuse/failure/explicit retry evidence remains scoped to those binaries. Synthetic controls do not certify future native releases/auth; custom layouts/other native platforms remain manual. |
| CoCo P8 data-root migration | `cortexMigration.ts`, full-root migration service and existing routes | CoCo/API/backend/testing specs, Proposed ADR-0099 and ADR-0074 | Focused passive dependency tests, full-bundle round trip/tamper/runtime exclusion fixtures and existing route/auth/plugin regressions | C50 preserves durable profiles/selections/data, checksum/backup/REPLACE and external homes. Passive checks never execute imported commands or establish auth; native cross-machine credentials/platform acceptance remain separate. |
| Antigravity A44 data-root migration | `src/services/antigravityMigration.ts`, `src/services/dataMigrationService.ts` | `docs/spec-antigravity.md`, `docs/spec-backend-services.md`, `docs/spec-testing.md`, Proposed ADR-0101 and ADR-0074 | `test/antigravityMigration.test.ts`, `test/antigravityDataMigration.test.ts`, `test/dataMigrationService.test.ts` | Full-root export/preview/`REPLACE`/backup/checksum preservation, reserved `mkdtemp` export exclusion and import rejection, and passive post-import checks without command execution or secret disclosure. |
| CoCo P8 macOS acceptance | Passive version-query policy and `scripts/probe-cortex-macos.ts` | CoCo/backend/testing specs, Proposed ADR-0099 | Version-argv/ACP-prefix fixtures, doctor/updater/runtime/auth tests, native install/update/auth and packaged LaunchAgent/private PM2/chat/restart/Stop probe | C51 passes on macOS 26.5 arm64/Node26/CoCo1.2.35: retained executable/version pin, shared auth, package/LaunchAgent/PM2/restart/Stop and desktop/mobile queue recovery. Explicit kickstart is distinct from a new login event; x64, auto-downloaded versions, public release/private Node bootstrap and other platforms remain separate. |
| CoCo P9 consolidated compatibility runners | `scripts/run-cortex-code-*.ts`, `scripts/cortexCompatProcess.ts`, `scripts/cortexCompatReports.ts`, CoCo adapter admission and npm opt-in commands | `docs/spec-cortex-code.md`, `docs/spec-testing.md`, Proposed ADR-0099 | `test/cortexCompatRunner.test.ts`, `test/cortexCompatProcess.test.ts`, `test/cortexBackend.test.ts` and existing native runtime/event/processor/auth/client probes | Selected scope, physical CLI pin, metadata-only reports, private PM2/TMPDIR, deadlines and observed identity cleanup. Native results are recorded per catalog; C26/strict Memory/platform/workflow gates remain separate. |
| CoCo P9 complete workflow fixtures | Workflow/auth-control catalogs, existing chat/KB/Context/Routine/mobile probes and `scripts/probe-cortex-missing-auth.ts` | `docs/spec-cortex-code.md`, `docs/spec-testing.md`, Proposed ADR-0099 | Per-workflow required-outcome validation, separate expected-failure control, real native service and PM2 browser fixtures | Shared auth/data isolation, real conversion/embeddings/MCP/processors and no retry; strict Memory, human OAuth, native platforms, physical devices and real invalid/expired credentials remain separate. |
| CoCo Phase 0 research scaffolding | `scripts/probe-cortex-phase0.ts`, `test/fixtures/cortex/1.2.35/*.json` | `docs/research/cortex-code-acp-evaluation.md`, `docs/design/cortex-code-implementation-plan.md`, `docs/spec-testing.md`, Proposed ADR-0099 | Opt-in real native startup/cancel/root-exit/restriction/missing-auth probe; existing Grok protocol/process tests validate reused research helpers | Historical research evidence; current production ownership is specified under P2–P5. |
| CoCo P2 transport/runtime foundations | `src/types/cortex.ts`, `src/services/backends/cortexProtocol.ts`, `cortexRuntime.ts`, `cortexSessions.ts`, `cortexProcess.ts` | `docs/spec-cortex-code.md`, `docs/spec-backend-services.md`, `docs/spec-testing.md`, Proposed ADR-0099 | `test/cortexProtocol.test.ts`, `test/cortexRuntime.test.ts`, `test/cortexProcess.test.ts`, deterministic `test/fixtures/cortex/acp.cjs`, opt-in `scripts/probe-cortex-runtime.ts` | Native macOS 1.2.35 smoke passed; P5 adds server adapter registration. Lease/generation, replay suppression and descendant identity rules are specified in CoCo spec. |
| CoCo P3 internal turn mapping | `src/services/backends/cortexTurn.ts`, `cortexEvents.ts`, `cortexInteractions.ts`, `cortexModels.ts`, `cortexErrors.ts`, `cortexUsage.ts`, `cortexAttachments.ts`, `cortexArtifacts.ts` | `docs/spec-cortex-code.md`, `docs/spec-backend-services.md`, `docs/spec-testing.md`, Proposed ADR-0099 | `test/cortexEvents.test.ts`, `test/cortexModels.test.ts`, `test/cortexInteractions.test.ts`, `test/cortexTurn.test.ts`, `test/cortexAttachments.test.ts`, `test/cortexArtifacts.test.ts`, opt-in `scripts/probe-cortex-events.ts` | Native macOS 1.2.35 mapping probe passed; explicit delivery, scoped uploads/queue, generic artifact routes/storage and ledger verified; durable adapter registration is P5; full native UI acceptance remains P7. |
| Node runtime engine floor | `src/services/nodeRuntimeRequirement.ts`, `src/services/updateService.ts`, `src/services/installDoctorService.ts`, `scripts/install-macos.sh`, `scripts/install-linux.sh`, `scripts/install-windows.ps1` | `docs/spec-backend-services.md`, `docs/spec-deployment.md`, `docs/adr/0098-connect-copilot-interactive-sessions-through-an-owned-sdk-runtime.md` | `test/nodeRuntimeRequirement.test.ts`, `test/updateService.test.ts`, `test/macosInstallerScript.test.ts`, `test/linuxInstallerScript.test.ts`, `test/windowsInstallerScript.test.ts`, `test/installDoctorService.test.ts`, `test/releasePackage.test.ts` | Operations flow below. |
| Copilot context, quota and billing | `src/services/backends/copilotUsage.ts`, `src/services/backends/copilotLiveUsage.ts`, `src/services/backends/copilotQuota.ts`, `src/contracts/copilotUsage.ts`, `src/services/chat/conversationUsageStore.ts`, `src/services/chat/usageLedgerStore.ts`, `web/AgentCockpitWeb/src/chat/copilotUsage.jsx`, `web/AgentCockpitWeb/src/copilotPlanUsageStore.js`, `mobile/AgentCockpitPWA/src/copilotUsage.tsx` | `docs/spec-backend-services.md`, `docs/spec-api-endpoints.md`, `docs/spec-data-models.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/research/copilot-sdk-parity-evaluation.md` | `test/copilotUsage.test.ts`, `test/copilotLiveUsage.test.ts`, `test/copilotQuota.test.ts`, `test/copilotUsageRoutes.test.ts`, `test/copilotUsageUi.test.ts`, `test/planUsageStores.test.ts`, `test/chat.conversationUsageStore.test.ts`, `test/chat.usageLedgerStore.test.ts`, `test/copilotSdkRuntime.e2e.test.ts`, `test/e2e/copilot.ui.pw.ts` | Live checkpoint reconciliation, persisted context snapshots, distinct units and profile/auth-scoped read-only quota. |
| Copilot SDK runtime foundation | `src/services/backends/copilotRuntime.ts`, `src/services/backends/copilotSdkRuntime.ts`, `src/services/backends/copilotJsonRpc.ts`, `src/services/backends/copilotProcess.ts` | `docs/spec-backend-services.md`, `docs/research/copilot-sdk-parity-evaluation.md`, `docs/adr/0098-connect-copilot-interactive-sessions-through-an-owned-sdk-runtime.md` | `test/copilotSdkRuntime.test.ts`, `test/copilotJsonRpc.test.ts`, `test/copilotSdkRuntime.e2e.test.ts`, `scripts/run-copilot-sdk-compat.ts` | Normal chat uses SDK; opaque command overrides and one-shots retain JSONL. |
| Copilot media and tool artifacts | `src/services/backends/copilotMedia.ts`, `src/services/backends/copilotArtifacts.ts`, `src/services/backends/copilotAgents.ts`, `src/routes/chat/streamRoutes.ts`, `mobile/AgentCockpitPWA/src/liveArtifacts.ts`, `mobile/AgentCockpitPWA/src/chatStreamEvents.ts`, `mobile/AgentCockpitPWA/src/useChatStreamConnection.ts` | `docs/spec-backend-services.md`, `docs/spec-data-models.md`, `docs/spec-api-endpoints.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/research/copilot-sdk-parity-evaluation.md`, ADR-0098 | `test/copilotMedia.test.ts`, `test/copilotArtifacts.test.ts`, `test/chat.copilotArtifacts.test.ts`, `test/copilotConversations.test.ts`, `test/copilotAdapterRuntime.test.ts`, `test/chat.copilotCatalog.test.ts`, `test/mobileChatStreamEvents.test.ts`, native SDK/browser media cases |
| Copilot SDK conversations and facade dispatch | `src/services/backends/copilot.ts`, `src/services/backends/copilotUsage.ts`, `src/services/backends/copilotConversations.ts`, `src/services/backends/copilotInputs.ts`, `src/services/backends/copilotSdkEvents.ts`, `src/services/backends/copilotSessionConfig.ts`, `src/services/backends/copilotModels.ts`, `src/services/backends/copilotTools.ts` | `docs/spec-backend-services.md`, `docs/research/copilot-sdk-parity-evaluation.md`, `docs/adr/0098-connect-copilot-interactive-sessions-through-an-owned-sdk-runtime.md` | `test/copilotAdapterRuntime.test.ts`, `test/copilotConversations.test.ts`, `test/copilotInputs.test.ts`, `test/chat.inputs.test.ts`, `test/copilotSdkEvents.test.ts`, `test/copilotSessionConfig.test.ts`, `test/helpers/copilotSdkPeer.ts`, `test/copilotSdkRuntime.e2e.test.ts`, `test/copilotBackend.test.ts` | Production facade and owner tests cover shared admission/cleanup across transports and native reconciled usage; SDK controls and hosted/platform qualification remain separate. |
| Copilot SDK delegated work | `src/services/backends/copilotAgents.ts`, `src/services/backends/copilotSdkEvents.ts`, `src/services/backends/copilotInputs.ts`, `src/routes/chat.ts`, `src/types/tools.ts`, `src/contracts/streamFrames.ts`, `src/contracts/responses.ts`, `web/AgentCockpitWeb/src/chat/toolRuns.jsx`, `web/AgentCockpitWeb/src/stream/streamFrameReducer.ts`, `mobile/AgentCockpitPWA/src/agentTools.tsx`, `mobile/AgentCockpitPWA/src/liveToolActivities.ts` | `docs/spec-backend-services.md`, `docs/spec-data-models.md`, `docs/spec-api-endpoints.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/spec-testing.md`, ADR-0098 | `test/copilotAgents.test.ts`, `test/copilotSdkEvents.test.ts`, `test/copilotInputs.test.ts`, `test/copilotSdkRuntime.e2e.test.ts`, `test/agentTools.test.ts`, `test/chat.streaming.test.ts`, `test/streamStore.test.ts`, `test/e2e/copilot.ui.pw.ts` | Native and browser fixed local-provider evidence is separate from hosted-account/platform qualification. |
| Copilot native goals and lifecycle cards | `src/services/backends/copilotGoals.ts`, `src/services/backends/copilotConversations.ts`, `src/contracts/goals.ts`, `src/routes/chat/goalRoutes.ts`, `src/services/chat/goalEventPersistence.ts` | `docs/spec-backend-services.md`, `docs/spec-api-endpoints.md`, `docs/spec-data-models.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, ADR-0098 | `test/copilotGoals.test.ts`, `test/copilotGoalRoutes.test.ts`, `test/goalEventPersistence.test.ts`, `test/copilotSdkRuntime.e2e.test.ts`, `test/e2e/copilot.ui.pw.ts` | Native set/status/pause/resume; removed Clear stays unavailable; AI credits are distinct from tokens/USD. |
| Copilot runtime model catalog | `src/services/backends/copilotCatalog.ts`, `src/services/backends/copilotModels.ts`, `src/routes/chat/streamRoutes.ts`, `web/AgentCockpitWeb/src/chat/composer.jsx`, `mobile/AgentCockpitPWA/src/useRunSelection.ts` | `docs/spec-backend-services.md`, `docs/spec-api-endpoints.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/spec-testing.md` | `test/copilotCatalog.test.ts`, `test/copilotCatalog.integration.test.ts`, `test/chat.copilotCatalog.test.ts`, `test/frontendProfileMetadataCache.test.ts`, `test/e2e/copilot.ui.pw.ts` |
| Copilot credential checks and guided shared login | `src/services/backends/copilotProfileStatus.ts`, `src/services/backends/copilotDeviceAuth.ts`, `src/services/cliProfileAuthService.ts`, `src/routes/chat/cliProfileRoutes.ts`, `web/AgentCockpitWeb/src/screens/cliProfileAuthState.js`, `web/AgentCockpitWeb/src/screens/settingsScreen.jsx`, `web/AgentCockpitWeb/src/api.js`, `scripts/run-copilot-auth-compat.ts` | `docs/spec-backend-services.md`, `docs/spec-api-endpoints.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md` | `test/copilotProfileStatus.test.ts`, `test/copilotDeviceAuth.test.ts`, `test/chat.copilotAuth.test.ts`, `test/copilotAuth.e2e.test.ts`, `test/cliProfileAuthService.test.ts`, `test/chat.cliProfileAuth.test.ts`, `test/cliProfileAuthState.test.ts`, `test/frontendProfileMetadataCache.test.ts`, `test/e2e/copilot.ui.pw.ts` | Existing auth-job/test response fields; guided device login with fresh SDK verification and awaited shared cleanup. Independent accounts remain unsupported. |
| GitHub Copilot native protocol and usage | `src/services/backends/copilot.ts`, `src/services/backends/copilotUsage.ts`, `src/services/backends/copilotProcess.ts`, `src/services/cliCommandResolver.ts`, `src/services/cliProfileAuthService.ts` | `docs/spec-backend-services.md`, `docs/spec-data-models.md`, `docs/spec-mobile-pwa.md`, `docs/reference/backend-capabilities.md`, `docs/adr/0096-track-copilot-orphan-ownership-and-drain-before-session-changes.md` | `test/copilotBackend.test.ts`, `test/copilotUsage.test.ts`, `test/copilotProcess.test.ts`, `test/copilotOwnership.test.ts`, `test/copilotBackend.e2e.test.ts`, `test/cliProfileAuthService.test.ts`, `test/usagePricing.test.ts` | Adapter dispatch and shared desktop/mobile streaming flows below. |
| Copilot Memory, Workspace Context, KB and Routine workflows | `src/services/backends/copilot.ts`, `src/services/memoryMcp/index.ts`, `src/services/memoryMcp/stub.cjs`, `src/services/workspaceContext/service.ts`, `src/services/knowledgeBase/digest.ts`, `src/services/knowledgeBase/dream.ts`, `src/services/routines/service.ts` | `docs/spec-backend-services.md`, `docs/spec-workspace-context.md`, `docs/spec-routines.md`, `docs/spec-testing.md` | `test/copilotMemoryContext.test.ts`, `test/copilotWorkflows.e2e.test.ts`, `test/helpers/copilotWorkflowEnv.ts`, `test/helpers/copilotLocalProvider.ts`, `test/helpers/copilotProcessorProvider.ts`, `test/copilotKbRoutines.test.ts`, `scripts/run-copilot-workflows.ts` | Shared Memory and Workspace Context flows below; native JSONL KB processors, SDK KB MCP retrieval, Routine output/history and cancellation/retry. |
| Grok Build harness | `src/services/backends/grok*.ts`, `src/contracts/grokBilling.ts`, `src/services/cliProfileAuthService.ts`, `src/services/cliCommandResolver.ts`, `web/AgentCockpitWeb/src/grokPlanUsageStore.js`, `mobile/AgentCockpitPWA/src/grokBilling.tsx`, `mobile/AgentCockpitPWA/src/interactionCard.tsx`, `scripts/run-grok-build-e2e.ts`, `scripts/run-grok-build-ui-e2e.ts` | `docs/spec-grok-build.md`, `docs/spec-api-endpoints.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `BACKENDS.md`, ADR-0092 | `test/grokProtocol.test.ts`, `test/grokEvents.test.ts`, `test/grokBackend.test.ts`, `test/grokInteractions.test.ts`, `test/grokIntegration.test.ts`, `test/grokProcess.test.ts`, `test/grokWindows.test.ts`, `test/grokUi.test.ts`, `test/grokBuild.e2e.test.ts`, `test/grokWorkflows.e2e.test.ts`, `test/e2e/grokBuild.ui.pw.ts`, `test/planUsageStores.test.ts`, `test/streamStore.test.ts`, `test/mobileAppModel.test.ts`, `test/mobileSendPipeline.test.ts` | Backend/client flows below; module ownership table in Grok spec. |
| Server boot, config, sessions, security headers | `server.ts`, `src/config/index.ts`, `src/middleware/auth.ts`, `src/middleware/csrf.ts`, `src/middleware/security.ts`, `src/services/localAuthStore.ts`, `src/types/session-file-store.d.ts`, `src/utils/logger.ts` | `docs/spec-server-security.md`, `docs/spec-api-endpoints.md`, `docs/spec-deployment.md`, `README.md`, `ONBOARDING.md` | `test/auth.test.ts`, `test/localAuthStore.test.ts`, `test/graceful-shutdown.test.ts`, `test/frontendRoutes.test.ts`, `test/logger.test.ts` | Auth/session flow below; startup sequence in `docs/spec-server-security.md`. |
| Data-root export/import migration | `src/contracts/dataMigration.ts`, `src/services/dataMigrationService.ts`, `src/routes/chat/dataMigrationRoutes.ts`, `src/routes/chat.ts`, `server.ts`, `web/AgentCockpitWeb/src/api.js`, `web/AgentCockpitWeb/src/screens/settingsScreen.jsx`, `web/AgentCockpitWeb/src/screens/settingsMigrationTab.jsx` | `docs/spec-api-endpoints.md`, `docs/spec-data-models.md`, `docs/spec-backend-services.md`, `docs/spec-server-security.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/reference/data-layout.md`, `docs/adr/0074-use-data-root-bundles-for-migration.md` | `test/dataMigrationService.test.ts`, `test/chat.dataMigration.test.ts`, `test/frontendRoutes.test.ts` | Startup sequence in `docs/spec-server-security.md`; frontend/client flow below. |
| Conversation, workspace, session, message, queue, archive, unread, usage ledger, usage pricing | `src/services/chatService.ts`, `src/services/chat/sessionTransition.ts`, `src/services/chat/conversationPolicy.ts`, `src/services/chat/transcriptMarkdown.ts`, `src/services/chat/legacyMigrations.ts`, `src/services/chat/workspaceSessionStore.ts`, `src/services/chat/conversationLifecycleStore.ts`, `src/services/chat/conversationMessageStore.ts`, `src/services/chat/conversationUsageStore.ts`, `src/services/chat/workspaceMemoryStore.ts`, `src/services/chat/workspaceKnowledgeStore.ts`, `src/services/chat/messageQueueStore.ts`, `src/services/chat/workspaceArchiveStore.ts`, `src/services/chat/workspaceSnapshotService.ts`, `src/services/chat/usageLedgerStore.ts`, `src/services/claudeTranscriptUsageImportService.ts`, `src/services/usagePricing/*`, `src/services/chat/artifactStore.ts`, `src/services/chat/workspaceIdentityStore.ts`, `src/services/chat/workspaceFeatureSettingsStore.ts`, `src/types/index.ts`, `src/contracts/*.ts`, `src/contracts/workspaces.ts`, `src/routes/chat.ts`, `src/routes/chat/conversationRoutes.ts`, `src/routes/chat/workspaceArchiveRoutes.ts`, `src/routes/chat/workspaceLocationRoutes.ts`, `src/routes/chat/statusRoutes.ts`, `src/utils/atomicWrite.ts`, `src/utils/keyedMutex.ts` | `docs/spec-data-models.md`, `docs/spec-api-endpoints.md`, `docs/spec-backend-services.md`, `docs/spec-deployment.md`, `docs/adr/0069-estimate-usage-costs-from-persisted-pricing-catalog.md`, `docs/adr/0072-use-per-conversation-git-worktrees-for-workspace-isolation.md`, `docs/adr/0073-use-stable-workspace-identities.md`, `docs/adr/0080-archive-workspaces-with-optional-file-snapshots.md`, `docs/adr/0085-represent-claude-code-ultracode-as-a-provider-session-mode.md`, `docs/adr/0091-support-long-context-usage-pricing.md` | `test/chatContracts.test.ts`, `test/chatService.*.test.ts`, `test/chat.*.test.ts`, `test/chat.extractedModules.test.ts`, `test/chat.memorySearch.test.ts`, `test/workspaceSessionStore.test.ts`, `test/chat.conversationLifecycleStore.test.ts`, `test/chat.conversationMessageStore.test.ts`, `test/chat.conversationUsageStore.test.ts`, `test/chat.workspaceMemoryStore.test.ts`, `test/chat.workspaceKnowledgeStore.test.ts`, `test/chat.worktreeIsolation.test.ts`, `test/chat.usageLedgerStore.test.ts`, `test/claudeTranscriptUsageImportService.test.ts`, `test/usagePricing.test.ts`, `test/usagePricingStore.test.ts`, `test/chat.artifactStore.test.ts`, `test/chat.workspaceFeatureSettingsStore.test.ts`, `test/chat.workspaceIdentityStore.test.ts`, `test/messageQueue.test.ts`, `test/sessionStore.test.ts`, `test/usageProjection.test.ts`, `test/utils.*.test.ts` | Chat lifecycle below. |
| Streaming, WebSocket replay, abort, durable stream jobs, finalizers | `src/contracts/streamFrames.ts`, `src/ws.ts`, `src/services/streamJobRegistry.ts`, `src/services/streamJobSupervisor.ts`, `src/services/sessionFinalizerQueue.ts`, `src/routes/chat.ts`, `src/routes/chat/streamRoutes.ts`, `src/routes/chat/goalRoutes.ts`, `web/AgentCockpitWeb/src/stream/streamFrameReducer.ts`, `web/AgentCockpitWeb/src/streamStore.js` | `docs/spec-api-endpoints.md`, `docs/spec-backend-services.md`, `docs/spec-data-models.md`, `docs/spec-frontend.md`, `docs/adr/0077-keep-browser-stream-frames-in-a-shared-contract-and-reducer.md` | `test/processStream.golden.test.ts`, `test/chat.websocket.test.ts`, `test/chat.streaming.test.ts`, `test/chat.rest.test.ts`, `test/streamJobRegistry.test.ts`, `test/streamJobSupervisor.test.ts`, `test/sessionFinalizerQueue.test.ts`, `test/streamFrameReducer.test.ts`, `test/streamStore.test.ts` | Chat lifecycle below. |
| Backend adapters and CLI profiles | `src/services/backends/base.ts`, `src/services/backends/registry.ts`, `src/services/backends/toolUtils.ts`, `src/services/backends/mediaCapabilities.ts`, `src/services/backends/claudeCode.ts`, `src/services/backends/kiro.ts`, `src/services/backends/codex.ts`, `src/services/backends/codexRuntime.ts`, `src/services/backends/codexProtocol.ts`, `src/services/backends/codexEvents.ts`, `src/services/backends/codexStreamDispatch.ts`, `src/services/backends/codexArtifacts.ts`, `src/services/backends/codexUsage.ts`, `src/services/backends/codexModels.ts`, `src/services/backends/codexExec.ts`, `src/services/backends/codexProcess.ts`, `src/services/backends/opencode.ts`, `src/services/backends/copilot.ts`, `src/services/backends/copilotProcess.ts`, `src/services/backends/copilotWindowsProcess.ts`, `src/services/cliProfiles.ts`, `src/services/cliProfileAuthService.ts`, `web/AgentCockpitWeb/src/screens/cliProfileConfigDir.js` | `docs/spec-backend-services.md`, `docs/spec-api-endpoints.md`, `docs/spec-data-models.md`, `BACKENDS.md`, `docs/archive/cli-profiles-multi-account-plan.md`, `docs/adr/0076-add-opencode-cli-profiles.md`, `docs/adr/0093-add-github-copilot-cli-backend.md`, `docs/adr/0097-contain-windows-copilot-descendants-in-a-per-run-job.md`, `docs/adr/0085-represent-claude-code-ultracode-as-a-provider-session-mode.md` | `test/backends.test.ts`, `test/toolUtils.test.ts`, `test/mediaCapabilities.test.ts`, `test/kiroBackend.test.ts`, `test/codexBackend.test.ts`, `test/opencodeBackend.test.ts`, `test/copilotBackend.test.ts`, `test/copilotWindowsProcess.test.ts`, `test/copilotContextTriggers.test.ts`, `test/copilotKbRoutines.test.ts`, `test/e2e/copilot.ui.pw.ts`, `test/chat.cliProfileAuth.test.ts`, `test/cliProfileAuthService.test.ts`, `test/cliProfileConfigDir.test.ts` | Adapter dispatch flow below. |
| Backend goal mode | `src/services/backends/codex.ts`, `src/services/backends/codexRuntime.ts`, `src/services/backends/codexProtocol.ts`, `src/services/backends/codexEvents.ts`, `src/services/backends/codexStreamDispatch.ts`, `src/services/backends/codexModels.ts`, `src/services/backends/codexProcess.ts`, `src/services/backends/claudeCode.ts`, `src/services/chat/goalEventMessages.ts`, `src/routes/chat.ts`, `src/routes/chat/goalRoutes.ts`, `src/types/index.ts`, `src/contracts/responses.ts`, `web/AgentCockpitWeb/src/chat/composer.jsx`, `web/AgentCockpitWeb/src/chat/messageFeed.jsx`, `web/AgentCockpitWeb/src/streamStore.js`, `web/AgentCockpitWeb/src/goalState.js`, `mobile/AgentCockpitPWA/src/App.tsx`, `mobile/AgentCockpitPWA/src/useGoalState.ts`, `mobile/AgentCockpitPWA/src/useSendPipeline.ts`, `mobile/AgentCockpitPWA/src/chatStreamEvents.ts`, `mobile/AgentCockpitPWA/src/mobileChatScreen.tsx`, `mobile/AgentCockpitPWA/src/api.ts`, `mobile/AgentCockpitPWA/src/appModel.ts`, `mobile/AgentCockpitPWA/src/types.ts`, `mobile/AgentCockpitPWA/src/styles.css` | `docs/spec-api-endpoints.md`, `docs/spec-backend-services.md`, `docs/spec-data-models.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `BACKENDS.md`, `docs/adr/0032-use-codex-thread-goals-for-goal-mode.md`, `docs/adr/0057-represent-goal-mode-as-backend-capability-driven.md`, `docs/adr/0089-keep-codex-stream-dispatch-in-a-focused-module.md` | `test/codexBackend.test.ts`, `test/backends.test.ts`, `test/chat.rest.test.ts`, `test/frontendRoutes.test.ts`, `test/streamStore.test.ts`, `test/goalState.test.ts`, `test/mobileAppModel.test.ts`, `test/mobileChatStreamEvents.test.ts` | Adapter dispatch and chat lifecycle below. |
| Attachments, generated artifacts, OCR, file delivery | `src/contracts/uploads.ts`, `src/routes/chat.ts`, `src/routes/chat/uploadRoutes.ts`, `src/services/chat/dngPreview.ts`, `src/services/chat/uploadImageNormalization.ts`, `src/services/backends/*`, `web/AgentCockpitWeb/src/fileLinks.ts`, `web/AgentCockpitWeb/src/streamStore.js`, `web/AgentCockpitWeb/src/chat/chatLive.jsx`, `web/AgentCockpitWeb/src/chat/composer.jsx`, `web/AgentCockpitWeb/src/chat/attachments.jsx`, `web/AgentCockpitWeb/src/chat/fileViewerPanel.jsx`, `web/AgentCockpitWeb/src/chat/messageContent.jsx`, `web/AgentCockpitWeb/src/chat/messageFeed.jsx`, `mobile/AgentCockpitPWA/src/api.ts`, `mobile/AgentCockpitPWA/src/App.tsx`, `mobile/AgentCockpitPWA/src/usePendingAttachments.ts`, `mobile/AgentCockpitPWA/src/useFilePreview.ts`, `mobile/AgentCockpitPWA/src/useSendPipeline.ts`, `mobile/AgentCockpitPWA/src/mobileChatScreen.tsx`, `mobile/AgentCockpitPWA/src/mobileFileModals.tsx` | `docs/spec-api-endpoints.md`, `docs/spec-data-models.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/adr/0083-extract-dng-embedded-previews-for-chat-uploads.md` | `test/dngPreview.test.ts`, `test/fileLinks.test.ts`, `test/chat.rest.test.ts`, `test/chat.streaming.test.ts`, `test/streamStore.test.ts`, `test/frontendRoutes.test.ts` | Frontend/client flow below. |
| Workspace instructions and cross-CLI pointer files | `src/services/chatService.ts`, `src/services/chat/workspaceInstructionStore.ts`, `src/routes/chat.ts`, `src/routes/chat/workspaceInstructionRoutes.ts`, `src/types/index.ts` | `docs/spec-api-endpoints.md`, `docs/spec-data-models.md`, `docs/spec-backend-services.md`, `AGENTS.md`, `.kiro/steering/claude-md.md` | `test/chatService.workspace.test.ts`, `test/chat.rest.test.ts`, `test/frontendRoutes.test.ts` | Adapter dispatch and frontend flow below. |
| Workspace file explorer and Git changes | `src/routes/chat.ts`, `src/routes/chat/filesystemRoutes.ts`, `src/routes/chat/explorerRoutes.ts`, `src/routes/chat/gitRoutes.ts`, `src/contracts/explorer.ts`, `src/contracts/gitChanges.ts`, `web/AgentCockpitWeb/src/api.js`, `web/AgentCockpitWeb/src/filePreviewKinds.js`, `web/AgentCockpitWeb/src/screens/filesBrowser.jsx`, `mobile/AgentCockpitPWA/src/App.tsx`, `mobile/AgentCockpitPWA/src/useWorkspaceExplorer.ts`, `mobile/AgentCockpitPWA/src/mobileFileModals.tsx`, `mobile/AgentCockpitPWA/src/api.ts` | `docs/spec-api-endpoints.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/spec-server-security.md`, `docs/parity-decisions.md` | `test/chat.explorer.test.ts`, `test/chat.git.test.ts`, `test/chat.rest.test.ts`, `test/filePreviewKinds.test.js`, `test/frontendRoutes.test.ts` | Frontend/client flow below. |
| Workspace worktree isolation | `src/services/chat/worktreeIsolationService.ts`, `src/services/chat/worktreeIsolationToggle.ts`, `src/services/chat/sessionTransition.ts`, `src/services/chatService.ts`, `src/routes/chat/worktreeIsolationRoutes.ts`, `src/routes/chat/streamRoutes.ts`, `src/routes/chat/goalRoutes.ts`, `src/routes/chat/uploadRoutes.ts`, `src/routes/chat/gitRoutes.ts`, `src/contracts/worktreeIsolation.ts`, `src/contracts/responses.ts`, `src/types/index.ts`, `web/AgentCockpitWeb/src/api.js`, `web/AgentCockpitWeb/src/workspaceSettings.jsx`, `web/AgentCockpitWeb/src/chat/chatLive.jsx`, `web/AgentCockpitWeb/src/chat/messageContent.jsx`, `mobile/AgentCockpitPWA/src/api.ts`, `mobile/AgentCockpitPWA/src/appModel.ts` | `docs/spec-data-models.md`, `docs/spec-api-endpoints.md`, `docs/spec-backend-services.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/spec-server-security.md`, `docs/adr/0072-use-per-conversation-git-worktrees-for-workspace-isolation.md`, `docs/adr/0073-use-stable-workspace-identities.md` | `test/chat.worktreeIsolation.test.ts`, `test/chat.extractedModules.test.ts`, `test/chat.git.test.ts`, `test/frontendRoutes.test.ts`, `test/mobileAppModel.test.ts`, `test/fileLinks.test.ts` | Chat lifecycle and frontend/client flow below. |
| Workspace memory capture, MCP, search, consolidation, and Workspace Context consumption | `src/services/memoryWatcher.ts`, `src/services/memoryMcp/index.ts`, `src/services/memoryMcp/stub.cjs`, `src/services/chatService.ts`, `src/services/chat/workspaceMemoryStore.ts`, `src/services/chat/workspaceMemoryService.ts`, `src/services/chat/memoryMetadata.ts`, `src/services/chat/memorySearch.ts`, `src/services/chat/workspaceFeatureSettingsStore.ts`, `src/routes/chat.ts`, `src/routes/chat/memoryRoutes.ts`, `src/services/workspaceContext/service.ts` | `docs/spec-backend-services.md`, `docs/spec-data-models.md`, `docs/spec-api-endpoints.md`, `docs/spec-frontend.md`, `docs/adr/0081-make-workspace-context-consume-memory-inbox.md` | `test/memoryWatcher.test.ts`, `test/memoryMcp.test.ts`, `test/chat.memory.test.ts`, `test/chat.memorySearch.test.ts`, `test/chat.extractedModules.test.ts`, `test/chatService.workspaceMemory.test.ts`, `test/chat.workspaceMemoryStore.test.ts`, `test/workspaceContext.service.test.ts`, `test/frontendRoutes.test.ts` | Memory flow below. |
| Knowledge Base upload, conversion, handlers, document structure, source ranges, chunk planning, glossary | `src/services/knowledgeBase/ingestion.ts`, `src/services/knowledgeBase/workspaceTaskQueue.ts`, `src/services/knowledgeBase/handlers/index.ts`, `src/services/knowledgeBase/handlers/pdf.ts`, `src/services/knowledgeBase/handlers/docx.ts`, `src/services/knowledgeBase/handlers/pptx.ts`, `src/services/knowledgeBase/handlers/passthrough.ts`, `src/services/knowledgeBase/ingestion/pageConversion.ts`, `src/services/knowledgeBase/ingestion/pdfSignals.ts`, `src/services/knowledgeBase/ingestion/pptxSignals.ts`, `src/services/knowledgeBase/ingestion/pptxSlideRender.ts`, `src/services/knowledgeBase/libreOffice.ts`, `src/services/knowledgeBase/pandoc.ts`, `src/services/knowledgeBase/documentStructure.ts`, `src/services/knowledgeBase/sourceRange.ts`, `src/services/knowledgeBase/chunkPlanner.ts`, `src/services/knowledgeBase/glossary.ts`, `src/services/knowledgeBase/db.ts`, `src/services/knowledgeBase/db/*.ts`, `src/services/chat/kbStateSnapshot.ts`, `src/routes/chat.ts`, `src/routes/chat/kbRoutes.ts` | `docs/spec-backend-services.md`, `docs/spec-data-models.md`, `docs/spec-api-endpoints.md`, `docs/design/knowledge-base/ingestion-hybrid.md`, `docs/design/knowledge-base/vnext-implementation-plan.md` | `test/knowledgeBase.*.test.ts`, `test/chat.kb.test.ts`, `test/chat.extractedModules.test.ts`, `test/kbSearchMcp.test.ts`, `test/frontendRoutes.test.ts` | KB pipeline below and `docs/design/knowledge-base/ingestion-hybrid.md`. |
| Knowledge Base dreaming, synthesis, reflections, embeddings, vector search, MCP search tools, auto-dream | `src/services/knowledgeBase/digest.ts`, `src/services/knowledgeBase/dream.ts`, `src/services/knowledgeBase/dreamOps.ts`, `src/services/knowledgeBase/dreamMarkdown.ts`, `src/services/knowledgeBase/embeddings.ts`, `src/services/knowledgeBase/vectorStore.ts`, `src/services/knowledgeBase/autoDream.ts`, `src/services/knowledgeBase/db.ts`, `src/services/knowledgeBase/db/*.ts`, `src/services/kbSearchMcp/index.ts`, `src/services/kbSearchMcp/stub.cjs`, `web/AgentCockpitWeb/src/screens/kbBrowser.jsx`, `web/AgentCockpitWeb/src/synthesisAtlas.js`, `web/AgentCockpitWeb/src/stepper.css` | `docs/spec-backend-services.md`, `docs/spec-data-models.md`, `docs/spec-api-endpoints.md`, `docs/spec-frontend.md`, `docs/design/knowledge-base/vnext-implementation-plan.md`, ADRs 0029, 0033-0035, 0039 | `test/knowledgeBase.*.test.ts`, `test/kbSearchMcp.test.ts`, `test/synthesisAtlas.test.ts`, `test/frontendRoutes.test.ts` | KB pipeline below. |
| Workspace Context markdown operating memory, references, and assets | `src/services/workspaceContext/defaults.ts`, `src/services/workspaceContext/service.ts`, `src/services/chat/workspaceContextStatus.ts`, `src/routes/chat/workspaceContextRoutes.ts`, `src/contracts/workspaceContext.ts`, `src/routes/chat.ts`, `src/services/chatService.ts`, `src/services/chat/workspaceFeatureSettingsStore.ts`, `web/AgentCockpitWeb/src/workspaceSettings.jsx`, `web/AgentCockpitWeb/src/screens/settingsScreen.jsx`, `web/AgentCockpitWeb/src/fileLinks.ts`, `web/AgentCockpitWeb/src/streamStore.js`, `web/AgentCockpitWeb/src/chat/composerNotifications.jsx`, `web/AgentCockpitWeb/src/appShell.jsx` | `docs/spec-workspace-context.md`, `docs/spec-api-endpoints.md`, `docs/spec-data-models.md`, `docs/spec-backend-services.md`, `docs/spec-frontend.md`, `docs/adr/0081-make-workspace-context-consume-memory-inbox.md`, `docs/adr/0082-add-workspace-context-references-and-assets.md` | `test/workspaceContext.service.test.ts`, `test/chat.workspaceContext.test.ts`, `test/chat.extractedModules.test.ts`, `test/frontendRoutes.test.ts`, `test/fileLinks.test.ts`, `test/streamStore.test.ts`, `test/settingsService.test.ts`, `test/chat.workspaceFeatureSettingsStore.test.ts`, `test/chat.workspaceIdentityStore.test.ts` | Workspace Context flow below. |
| Workspace Routines markdown workflows and scheduled runs | `src/contracts/routines.ts`, `src/services/routines/service.ts`, `src/services/settingsService.ts`, `src/routes/chat/routineRoutes.ts`, `src/routes/chat/explorerRoutes.ts`, `src/routes/chat/statusRoutes.ts`, `src/routes/chat.ts`, `server.ts`, `web/AgentCockpitWeb/src/api.js`, `web/AgentCockpitWeb/src/screens/filesBrowser.jsx`, `web/AgentCockpitWeb/src/screens/settingsScreen.jsx`, `web/AgentCockpitWeb/src/workspaceSettings.jsx`, `web/AgentCockpitWeb/src/chat/messageParsing.ts`, `web/AgentCockpitWeb/src/chat/messageContent.jsx`, `web/AgentCockpitWeb/src/chat/chatLive.jsx`, `web/AgentCockpitWeb/src/styles/settings/shellForms.css`, `web/AgentCockpitWeb/src/styles/workspace/routines.css`, `web/AgentCockpitWeb/src/styles/chat/messages.css` | `docs/spec-routines.md`, `docs/spec-api-endpoints.md`, `docs/spec-data-models.md`, `docs/spec-backend-services.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/parity-decisions.md`, `docs/adr/0084-represent-workspace-routines-as-markdown-workflows.md`, `docs/user/workspace-routines.md`, `docs/reference/data-layout.md` | `test/routines.service.test.ts`, `test/chat.routines.test.ts`, `test/settingsService.test.ts`, `test/frontendRoutes.test.ts` | Workspace Routines flow below. |
| Desktop V2 frontend | `web/AgentCockpitWeb/index.html`, `web/AgentCockpitWeb/vite.config.ts`, `web/AgentCockpitWeb/tsconfig.json`, `web/AgentCockpitWeb/src/api.js`, `web/AgentCockpitWeb/src/streamStore.js`, `web/AgentCockpitWeb/src/stream/*.ts`, `web/AgentCockpitWeb/src/shell.jsx`, `web/AgentCockpitWeb/src/shellState.jsx`, `web/AgentCockpitWeb/src/chat/*.jsx`, `web/AgentCockpitWeb/src/chat/*.js`, `web/AgentCockpitWeb/src/syntaxHighlight.js`, `web/AgentCockpitWeb/src/*.jsx`, `web/AgentCockpitWeb/src/*.js`, `web/AgentCockpitWeb/src/*.ts`, `web/AgentCockpitWeb/src/*.css`, `web/AgentCockpitWeb/src/styles/**/*.css`, generated `public/v2-built/*`, `scripts/check-web-bundle-size.js` | `docs/spec-frontend.md`, `docs/spec-api-endpoints.md`, `docs/parity-decisions.md`, ADRs 0048, 0049, 0054, 0077, and 0085 | `npm run web:typecheck`, `npm run web:build`, `npm run web:budget`, `test/frontendRoutes.test.ts`, `test/streamFrameReducer.test.ts`, `test/streamStore.test.ts`, `test/planUsageStores.test.ts`, `test/tabIndicator.test.ts`, `test/synthesisAtlas.test.ts`, `test/webBundleBudget.test.ts` | Frontend/client flow below. |
| Shared static assets and install metadata | `public/favicon.svg`, `public/logo-full-no-text.svg`, `public/logo-small.svg`, `public/logo-text.svg`, `public/icons/*.svg`, `mobile/AgentCockpitPWA/public/manifest.webmanifest`, `mobile/AgentCockpitPWA/public/icon.svg`, `mobile/AgentCockpitPWA/public/icon-192.png`, `mobile/AgentCockpitPWA/public/icon-512.png`, `mobile/AgentCockpitPWA/public/apple-touch-icon.png` | `docs/spec-data-models.md`, `docs/spec-frontend.md`, `docs/spec-mobile-pwa.md`, `docs/spec-deployment.md`, `README.md` | `test/frontendRoutes.test.ts`, `npm run mobile:build` | Frontend/client flow below. |
| Mobile PWA | `mobile/AgentCockpitPWA/package.json`, `mobile/AgentCockpitPWA/tsconfig.json`, `mobile/AgentCockpitPWA/vite.config.ts`, `mobile/AgentCockpitPWA/index.html`, `mobile/AgentCockpitPWA/public/*`, `mobile/AgentCockpitPWA/src/main.tsx`, `mobile/AgentCockpitPWA/src/App.tsx`, `mobile/AgentCockpitPWA/src/appModel.ts`, `mobile/AgentCockpitPWA/src/chatStreamEvents.ts`, `mobile/AgentCockpitPWA/src/mobileComponents.tsx`, `mobile/AgentCockpitPWA/src/mobileConversationListScreen.tsx`, `mobile/AgentCockpitPWA/src/mobileChatScreen.tsx`, `mobile/AgentCockpitPWA/src/mobileModals.tsx`, `mobile/AgentCockpitPWA/src/mobileConversationModals.tsx`, `mobile/AgentCockpitPWA/src/mobileSessionScreens.tsx`, `mobile/AgentCockpitPWA/src/mobileFileModals.tsx`, `mobile/AgentCockpitPWA/src/mobileIcons.tsx`, `mobile/AgentCockpitPWA/src/mobilePrimitives.tsx`, `mobile/AgentCockpitPWA/src/useChatStreamConnection.ts`, `mobile/AgentCockpitPWA/src/useFilePreview.ts`, `mobile/AgentCockpitPWA/src/useGoalState.ts`, `mobile/AgentCockpitPWA/src/useListStreamMonitor.ts`, `mobile/AgentCockpitPWA/src/useMobileLifecycle.ts`, `mobile/AgentCockpitPWA/src/usePendingAttachments.ts`, `mobile/AgentCockpitPWA/src/useQueueEditor.ts`, `mobile/AgentCockpitPWA/src/useRunSelection.ts`, `mobile/AgentCockpitPWA/src/useSendPipeline.ts`, `mobile/AgentCockpitPWA/src/useSessionHistory.ts`, `mobile/AgentCockpitPWA/src/useViewportHeightVar.ts`, `mobile/AgentCockpitPWA/src/useWorkspaceExplorer.ts`, `mobile/AgentCockpitPWA/src/api.ts`, `mobile/AgentCockpitPWA/src/types.ts`, `mobile/AgentCockpitPWA/src/styles.css`, `mobile/AgentCockpitPWA/src/styles/mobile/**/*.css`, `mobile/AgentCockpitPWA/src/vite-env.d.ts`, browser-safe `src/contracts/*.ts` type imports, generated ignored `public/mobile-built/*` | `docs/spec-mobile-pwa.md`, `docs/spec-frontend.md`, `docs/parity-decisions.md`, ADRs 0025-0026, 0049, 0050, and 0085 | `npm run mobile:typecheck`, `npm run mobile:build`, `test/frontendRoutes.test.ts`, `test/mobileAppModel.test.ts`, `test/mobileChatStreamEvents.test.ts`, `test/mobileBuildService.test.ts` | Frontend/client flow below. |
| Self-update, install state, install doctor, release packaging, release notes, CLI updates, restart | `.github/workflows/release.yml`, `.github/workflows/version-bump.yml`, `scripts/install-macos.sh`, `scripts/install-linux.sh`, `scripts/install-windows.ps1`, `scripts/package-release.js`, `scripts/render-release-notes.js`, `docs/release-workflow.md`, `docs/release-notes-prompt.md`, `docs/releases/README.md`, `src/services/updateService.ts`, `src/services/installStateService.ts`, `src/services/installDoctorService.ts`, `src/services/webBuildService.ts`, `src/services/mobileBuildService.ts`, `src/services/cliUpdateService.ts`, `src/routes/chat.ts`, `web/AgentCockpitWeb/src/cliUpdateStore.js`, `web/AgentCockpitWeb/src/updateModal.jsx`, `scripts/auth-reset.ts` | `docs/spec-api-endpoints.md`, `docs/spec-backend-services.md`, `docs/spec-data-models.md`, `docs/spec-frontend.md`, `docs/spec-deployment.md`, `docs/release-workflow.md`, ADRs 0027, 0048, 0049, 0050, 0054, 0059, 0063, 0071, and 0075 | `test/updateService.test.ts`, `test/installStateService.test.ts`, `test/installDoctorService.test.ts`, `test/macosInstallerScript.test.ts`, `test/linuxInstallerScript.test.ts`, `test/windowsInstallerScript.test.ts`, `test/releasePackage.test.ts`, `test/releaseNotes.test.ts`, `test/releaseWorkflow.test.ts`, `test/webBuildService.test.ts`, `test/mobileBuildService.test.ts`, `test/cliUpdateService.test.ts`, `test/frontendRoutes.test.ts` | Update flow below. |
| Account plan usage and quota projection | `src/services/claudePlanUsageService.ts`, `src/services/kiroPlanUsageService.ts`, `src/services/codexPlanUsageService.ts`, `web/AgentCockpitWeb/src/planUsageStore.js`, `web/AgentCockpitWeb/src/kiroPlanUsageStore.js`, `web/AgentCockpitWeb/src/codexPlanUsageStore.js`, `web/AgentCockpitWeb/src/usageProjection.ts`, `web/AgentCockpitWeb/src/chip-renderers.jsx` | `docs/spec-api-endpoints.md`, `docs/spec-backend-services.md`, `docs/spec-frontend.md`, `BACKENDS.md` | `test/claudePlanUsage.test.ts`, `test/kiroPlanUsage.test.ts`, `test/codexPlanUsage.test.ts`, `test/planUsageStores.test.ts`, `test/usageProjection.test.ts` | Frontend/client flow below. |
| ADR tooling and repository scripts | `scripts/adr-new.js`, `scripts/adr-index.js`, `scripts/adr-lint.js`, `scripts/lib/adr-frontmatter.js`, `scripts/auth-reset.ts`, `scripts/check-maintainability.js`, `scripts/check-spec-drift.js`, `scripts/install-macos.sh`, `scripts/install-linux.sh`, `scripts/install-windows.ps1`, `scripts/package-release.js` | `AGENTS.md`, `CLAUDE.md`, `docs/adr/0001-record-architecture-decisions.md`, `docs/spec-testing.md`, `docs/spec-deployment.md`, `docs/spec-workspace-context.md` | `test/adrLint.test.ts`, `test/auth.test.ts`, `test/macosInstallerScript.test.ts`, `test/linuxInstallerScript.test.ts`, `test/windowsInstallerScript.test.ts`, `test/releasePackage.test.ts`, `npm run maintainability:check`, `npm run spec:drift` | Update/operations flow below. |

## System Map

```mermaid
flowchart TD
  Browser["Desktop V2 / Mobile PWA"] -->|REST + CSRF| Express["Express server"]
  Browser -->|WebSocket| WS["src/ws.ts"]
  Express --> Auth["first-party auth + sessions"]
  Express --> ChatRoutes["src/routes/chat.ts"]
  ChatRoutes --> ChatService["ChatService"]
  ChatRoutes --> StreamSupervisor["StreamJobSupervisor + Registry"]
  ChatRoutes --> BackendRegistry["BackendRegistry"]
  BackendRegistry --> Claude["Claude Code CLI"]
  BackendRegistry --> Kiro["Kiro ACP"]
  BackendRegistry --> Codex["Codex app-server"]
  ChatService --> WorkspaceFiles["data/chat/workspaces/<storageKey>"]
  ChatRoutes --> Memory["Workspace Memory + Memory MCP"]
  ChatRoutes --> KB["Knowledge Base + KB MCP"]
  ChatRoutes --> WorkspaceContext["Workspace Context markdown"]
  ChatRoutes --> Routines["Workspace Routines scheduler + runs"]
  ChatRoutes --> Updates["Self-update + CLI updates"]
  WS --> Browser
  StreamSupervisor --> WS
```

## Chat Turn Lifecycle

```mermaid
sequenceDiagram
  participant Client as V2/PWA client
  participant Router as chat router
  participant Supervisor as Stream supervisor
  participant Store as workspace JSON
  participant Adapter as backend adapter
  participant WS as WebSocket fanout

  Client->>WS: open /conversations/:id/ws
  Client->>Router: POST /conversations/:id/message
  Router->>Supervisor: begin accepted durable job
  Router->>Store: persist user message and picker state
  Router->>Adapter: sendMessage/resume with system prompt, MCP servers, profile
  Adapter-->>Router: async stream + abort + sendInput
  Router->>Supervisor: attach runtime stream
  loop backend events
    Adapter-->>Router: text/tool/thinking/artifact/usage/runtime events
    Router->>Store: persist progress or terminal assistant messages
    Router->>WS: broadcast replayable stream frames
  end
  Router->>Supervisor: complete durable job
  Router->>WS: done
```

Interactive plan approval or user-question answers use `POST
/conversations/:id/input`. If the stream is still attached and the adapter
supports input, the router sends the text to the live stream. Otherwise it tells
the client to send the answer as a new normal message.

## Auth and Session Flow

```mermaid
sequenceDiagram
  participant User as Browser/PWA
  participant Auth as auth routes
  participant Store as LocalAuthStore
  participant Session as express-session FileStore
  participant API as protected API

  User->>Auth: GET /auth/login or /auth/setup
  Auth->>Store: read owner.json and policy
  alt first run
    User->>Auth: POST /auth/setup
    Auth->>Store: write owner, recovery codes, policy
  else existing owner
    User->>Auth: POST password, passkey, or recovery login
    Auth->>Store: verify credential
  end
  Auth->>Session: create connect.sid session
  User->>API: REST request with cookie
  API->>Session: requireAuth + csrfGuard for mutations
  API-->>User: JSON or redirect/login response
```

Localhost requests bypass `requireAuth` for development. Non-localhost
state-changing API calls require the `x-csrf-token` value from
`GET /api/csrf-token`.

## Backend Adapter Dispatch

```mermaid
flowchart TD
  Request["conversation create/send/goal"] --> ResolveProfile["resolve cliProfileId or default profile"]
  ResolveProfile --> Harness{"harness"}
  Harness -->|claude-code| ClaudeAdapter["ClaudeCodeAdapter: claude --print / --resume"]
  Harness -->|kiro| KiroAdapter["KiroAdapter: kiro-cli acp session new/load"]
  Harness -->|codex| CodexAdapter["CodexAdapter: codex app-server thread new/resume"]
  ResolveProfile --> Runtime["command + env + configDir"]
  Runtime --> ClaudeAdapter
  Runtime --> KiroAdapter
  Runtime --> CodexAdapter
  ClaudeAdapter --> Events["normalized StreamEvent"]
  KiroAdapter --> Events
  CodexAdapter --> Events
  Events --> Router["processStream"]
```

The adapter contract normalizes harness-specific protocol events into shared
`StreamEvent` values before persistence or frontend rendering. CLI profiles own
runtime isolation (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, custom command/env) while
the stored conversation keeps the compatible `backend` mirror.

## Workspace Memory Flow

```mermaid
flowchart LR
  SessionEnd["reset/archive finalizer"] --> Capture["capture native CLI memory"]
  Capture --> Files["workspaces/<storageKey>/memory/files"]
  Files --> State["memory/state.json lifecycle metadata"]
  SessionEnd --> Extract["post-session extraction through Memory CLI"]
  Extract --> Notes["cockpit notes/*.md"]
  Notes --> State
  ChatTurn["new chat turn"] --> MCP["agent-cockpit-memory MCP"]
  MCP --> Search["memory_search"]
  MCP --> Write["memory_note"]
  Search --> Files
  Write --> Notes
  WCMaint["Workspace Context maintenance"] -->|active inbox entries| Files
  WCMaint -->|acceptedMemoryFiles| Delete["delete accepted memory files"]
  Delete --> Files
  Delete --> State
  WCMaint --> WCContext["workspace-context/context/*.md"]
  WCMaint --> WCRefs["workspace-context/references/*.md"]
  WCMaint --> WCAssets["workspace-context/assets/* inventory"]
```

Memory has three write paths: native CLI capture, explicit MCP notes during a
conversation, and post-session extraction. Manual consolidation remains a
server-side metadata/draft primitive, while Workspace Context maintenance is
the automatic cleanup path: it reads active Memory entries as an inbox, folds
accepted information into `workspace-context/context/*.md`, and deletes the
accepted Memory files. Redacted or superseded entries remain in lifecycle
metadata so search and audit behavior can be explained without dumping
historical state into prompts.

## Knowledge Base Pipeline

```mermaid
flowchart TD
  Upload["POST /workspaces/:workspaceId/kb/raw"] --> Stage["raw bytes + raw_locations"]
  Stage --> Convert["handler conversion"]
  Convert --> PDF["PDF page text/signals/images"]
  Convert --> DOCX["Pandoc DOCX + image notes"]
  Convert --> PPTX["PPTX text/media + optional slide rasterization"]
  Convert --> TextImage["text/image passthrough"]
  PDF --> Converted["converted/<rawId>/text.md + media + meta.json"]
  DOCX --> Converted
  PPTX --> Converted
  TextImage --> Converted
  Converted --> Structure["document structure nodes"]
  Structure --> ChunkPlan["chunkPlanner source ranges"]
  ChunkPlan --> Digest["Digestion CLI"]
  Digest --> Entries["entries + tags + kb_entry_sources"]
  Entries --> EntryEmbeddings["entry embeddings in PGLite"]
  Entries --> Dream["Dream: routing -> verification -> synthesis -> discovery -> reflection"]
  Dream --> Topics["topics, connections, history, reflections"]
  Topics --> TopicEmbeddings["topic embeddings in PGLite"]
  Entries --> KBMcp["KB Search MCP"]
  Topics --> KBMcp
  Structure --> SourceRange["get_document_structure/get_source_range"]
  SourceRange --> KBMcp
```

The SQLite KB database is the source of truth for raw files, locations,
document structure, entries, synthesis, reflections, glossary terms, progress,
and operation history. Markdown files under `knowledge/entries` and
`knowledge/synthesis` are materialized views for humans and CLI tools.

## Workspace Context Cross-Feature Flow

```mermaid
flowchart LR
  Enable["Workspace Context enabled"] --> Files["workspace-context/WORKSPACE_CONTEXT.md + context/*.md + references/* + assets/*"]
  Files --> Agents["managed AGENTS.md include block"]
  Conversations["conversation session files + recent changes"] --> Runner["WorkspaceContextService scan prompt"]
  Runner --> CLI["configured CLI runOneShot with tools"]
  CLI --> Files
  Files --> UI["Workspace Settings context/reference/asset views"]
  Files --> Chat["regular chat CLI reads/updates files through AGENTS.md"]
```

`docs/spec-workspace-context.md` contains the full Workspace Context details for
settings resolution, storage, instruction injection, scan and maintenance runs, scheduling,
routes, UI, and quality gates.

## Workspace Routines Flow

```mermaid
flowchart LR
  Author["chat harness reads ROUTINE_AUTHORING.md"] --> Files["routines/items/<id>/manifest.json + routine.md"]
  Files --> Marker["assistant proposal marker"]
  Marker --> Card["desktop proposal card validates marker"]
  Card --> Install["install enabled/disabled"]
  Install --> Settings["Workspace Settings Routines tab"]
  Settings --> Scheduler["RoutinesScheduler"]
  Scheduler --> Run["runOneShot input.md"]
  Run --> Output["run output/tmp/final/notify files"]
  Run --> Persistent["persistent-state cross-run files"]
  Output --> History["state.json run history"]
  Output --> Browser["read-only output/state file browser scopes"]
  Persistent --> Browser
  Output --> Telegram["global Telegram bot + workspace destination"]
```

`docs/spec-routines.md` contains the full Workspace Routines details for
storage, proposal markers, manifest validation, execution, scheduling,
outreach, routes, UI, and tests.

## Frontend and Mobile Data Flow

```mermaid
flowchart TD
  V2["web/AgentCockpitWeb Vite build served at /v2"] --> AgentApi["AgentApi fetch helpers"]
  PWA["mobile/AgentCockpitPWA Vite app"] --> MobileApi["mobile API client"]
  AgentApi --> Rest["/api/chat and /api/auth REST"]
  MobileApi --> Rest
  AgentApi --> Socket["conversation WebSocket"]
  MobileApi --> Socket
  Socket --> StreamStore["desktop StreamStore / mobile state machine"]
  Rest --> StreamStore
  StreamStore --> UI["chat, settings, KB, memory, files, sessions"]
  Rest --> Static["served assets behind requireAuth"]
```

Desktop V2 is the full administrative UI. The mobile PWA intentionally covers
the mobile chat/file/session workflow and leaves settings-heavy surfaces such as
KB, Memory, Workspace Context, Workspace Routines, and CLI updates to desktop
V2.

## Operations Flow

```mermaid
flowchart LR
  Settings["Settings UI"] --> Version["UpdateService"]
  Settings --> CliUpdates["CliUpdateService"]
  Version --> Git["git fetch/pull"]
  Version --> Npm["npm install"]
  Version --> PM2["pm2 restart"]
  CliUpdates --> Probe["resolve CLI command + version"]
  CliUpdates --> Updater["npm global install or harness self-update"]
  Updater --> Registry["BackendRegistry.shutdownAll"]
  ADR["ADR scripts"] --> ADRIndex["adr-index"]
  ADR --> ADRLint["adr-lint"]
```

Update and restart routes refuse to run while any conversation turn is active
or still in the accepted/preparing window.

## Coverage Rules For Future Changes

- Every source feature change updates its canonical spec and, when the feature
  boundary changes, this matrix.
- Every route change updates `docs/spec-api-endpoints.md`.
- Every persistence shape change updates `docs/spec-data-models.md`.
- Every backend/adapter behavior change updates `docs/spec-backend-services.md`
  and `BACKENDS.md` when user-visible capabilities differ.
- Every frontend/mobile behavior change updates `docs/spec-frontend.md`,
  `docs/spec-mobile-pwa.md`, or `docs/parity-decisions.md` as applicable.
- Every new test file gets a row in `docs/spec-testing.md`.
- Every hard-to-reverse or cross-subsystem decision is evaluated against the
  ADR bar in `AGENTS.md`.

## Residual Gaps

No intentional documentation gaps are known in the current implemented
surface. Proposed design documents can describe future work; their status
headings distinguish that material from implemented behavior.

CoCo P4 connection/auth setup is specified in [spec-cortex-code.md](spec-cortex-code.md#shared-connection-and-authentication-setup-p4)
and the CLI-profile route table. Its dedicated connection/OAuth/PTY/verification/
job/HTTP/React suites and native saved-auth UI probe are listed in
[spec-testing.md](spec-testing.md#cortex-shared-authentication-setup-p4).
P5 registered chat and managed MCP are specified in the same canonical spec.
P6 ephemeral tool-enabled/sequential execution and PNG OCR are specified in the
same canonical spec. C48–C51 and C54/C55 record scoped installation/update/macOS
and native client/workflow acceptance. Human remote-browser setup (C26), strict
Memory and native Ubuntu/Windows remain separate. C56 decisions and C59 review
are in the linked research/design records.

C56–C59 guard/documentation coverage: `test/cortexIntegration.test.ts` verifies
all goal routes reject before native/adapter invocation and direct PDF/audio/video
never reaches a native prompt. Existing backend/model/attachment/interaction/
processor/usage/client suites retain the other gates. Public setup is in
[user/cortex-code.md](user/cortex-code.md), explicit deferrals in
[research/cortex-code-capability-decisions.md](research/cortex-code-capability-decisions.md),
and review/evidence in [design/cortex-code-review.md](design/cortex-code-review.md).


### CoCo C35 restricted processor ownership

`cortexRestricted.ts`, `cortexRestrictedPolicy.ts` and `cortexRestrictedStream.ts`
own the native headless zero-tool path, separately from ACP chat/tool-enabled
processors. The corresponding process/stream suites, Memory role/selector and
migration tests cover the boundary. Native `probe-cortex-restricted.ts` and its
workflow-catalog evidence validation cover actual zero-schema/resource requests,
positive hook/MCP controls, hostile input, sequential and real Memory workflows,
active cancellation/drain and fresh inference. See [C35 evidence](research/cortex-code-restricted-processors.md)
and [the canonical spec](spec-cortex-code.md#restricted-text-processors-p6-c35).
Historical C33–C59 rows' strict-Memory deferrals are superseded only for macOS
arm64 / 1.2.35+191333.f82de3d91715. No mobile API/assets/manifest contract changes
are needed: selection consumes existing server capabilities and processors remain
server-side. Other platforms/builds retain the strict role gate.

C35 final frozen baseline: 185 suites / 3,061 tests, 20 existing opt-in skips;
88.79% statements/lines, 77.31% branches and 93.98% functions. Floors raised to
88.78/77.30/93.95. Native selected restricted catalog passes 14 required outcomes
(1/1 selected, 1/6 catalog), with nine actual zero-schema/resource requests.
