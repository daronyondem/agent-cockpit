# Google Antigravity harness implementation plan

**Approved scope revision (2026-11-16):** implement installed local chat on the
reviewed macOS arm64 build using shared terminal login. Observed identity-checked
process cleanup and failure barriers are the local lifecycle contract; universal
containment remains a documented limit, not a prerequisite for this scoped path.
No VM/no-fork/extra CLI installation. Guided login, updates, restricted Memory/media/goals
and public release/platform/account-policy certification remain independent.
Previous unavailable-only status below records the foundation baseline and is
superseded as each production integration step passes; no historical failed
probe is relabeled. Implementation task follows the approved local-adapter plan.

**Status:** The local chat and explicit tool-enabled/sequential processor adapter is
implemented and registered on standalone macOS arm64 `agy` builds (`1.5.9` baseline,
verified across live `1.5.9 -> 1.5.28` self-updates), with shared
terminal login checks, model-scoped catalogs, text/tools/usage/decisions, persisted
native sessions (`mode` normalized to `'default'` and client MCP servers pinned eager
via `eagerMcpServers` / `forceAllToolsEager`), governed Memory/KB MCP (`search` + `governed` revocation/rotation
and `<cwd>/AGENTS.md` digest refresh), actual text and visual KB/Context/Routine
workflows (`A35`–`A37`), Gemini 4 & 3.8 Flash PNG
media/OCR (`A40`), Desktop/Mobile session history and draft/upload ownership (`A30`),
explicit owned-turn artifact & native Nano Banana 3 image-generation delivery (`A41`),
optional `darwin_arm64.json` `sha512`-verified standalone Install Doctor discovery/install (`A42`),
Codex-style managed CLI updates with active-work reservation (`A43`), full-root data migration (`A44`), packaged macOS LaunchAgent + private-PM2
acceptance (`A45`), and the 37-probe consolidated compatibility runner (`A53`). Frozen-source repository V8 coverage
measures 303 suites / 5,419 tests (72 opt-in skipped; 90.45% statements/lines on macOS / 90.32% on Ubuntu CI,
81.64% branches, 94.93% functions; thresholds raised to 90.25/81.55/94.7/90.25)
alongside server/web/mobile typechecks, zero-warning lint, maintainability, spec
drift (190 routes), ADR lint (100 ADRs), whitespace checks, and rebuilt production
clients (`945.2 / 945.5 KiB` JS, `202.6 / 230.0 KiB` CSS). Strict zero-tool Memory
(`A38`/`A39`), non-PNG direct chat media, Ubuntu/Windows (`A46`/`A47`), goals/agents/
steering/isolation/pricing (`A48`–`A52`), universal escaped-child containment, and
public consumer-subscription policy remain explicitly gated/deferred.
**Created:** 2026-11-14.
**Planning baseline:** Agent Cockpit `0.4.175`, revision
`e267668da18df2c1fe3412b159a4415ef9ecf8e6` (clean working tree before this work).
**Research baseline:** Official Antigravity CLI `1.5.9`, macOS arm64.
**Identity:** Harness/backend `antigravity`; display name Google Antigravity;
installed command `agy` (the release archive contains `antigravity`).
**Evidence:** [ACP evaluation](../research/antigravity-acp-evaluation.md).

This document is the implementation tracker, not a claim of shipped support.
Current behavior belongs in [the canonical spec](../spec-antigravity.md). Update
both documents after each verified slice. Research, deterministic tests,
authenticated native behavior, application workflows and platform acceptance
are separate evidence levels.

## 1. Outcome and scope

Integrate Google's official local CLI through `agy acp`, preserving Cockpit's
profiles, conversation storage, stream supervision, tools, artifacts, Memory/KB,
Workspace Context, Routines, and desktop/mobile clients. Keep native credentials
and subscription/provider policy under explicit, verified ownership.

Implementation rules:

- Use dedicated `antigravity*.ts` modules. Do not make another harness adapter a
  production dependency or refactor existing adapters into a generic ACP layer.
- Recognizing a saved profile does not establish runtime, authentication, model
  entitlement, instruction fidelity or account isolation.
- Do not register a placeholder adapter, invent a catalog, or promote an
  unavailable profile to an automatic default. Preserve explicit saved choices
  and report their actual unavailability rather than selecting a replacement.
- Reuse the user-authorized shared terminal login for local chat. Official ACP
  documents personal/cached authentication; application-specific public policy
  remains uncertain, not a confirmed consumer ACP ban. API-key/enterprise use
  and account isolation require separate evidence.
- Do not extract native OAuth tokens, impersonate an editor, rotate accounts,
  enable Remote Control, or route work to remote agents as an integration shortcut.
- Do not send repository/account data externally to obtain compatibility evidence.
  Use synthetic workspaces and prompts with explicitly authorized credentials.
- Keep native session continuity distinct from active-turn reattachment. Never
  automatically replay interrupted tool work or silently switch transports.
- Strict Memory, processors, questions/plans, steering, agents, media, goals,
  pricing, installation, updates and each platform need their own evidence.
- Keep all existing harness defaults, storage formats and process-manager behavior.
  Browser fixtures use isolated PM2; full Jest precedes asset rebuild/browser runs.
- No branch, commit, PR or release is authorized by this implementation plan.

### Release levels

| Level | Required result | Features that can remain unavailable |
|---|---|---|
| Foundations | Retained identity, unavailable-state gates, dedicated transport tests, current specifications | All native execution and user-facing selection |
| Core chat | Eligible auth, real inference, catalog/effort, events, truthful errors/usage, owned Stop/reset/shutdown, persisted-session continuity, actual chat MCP, desktop/mobile acceptance | Restricted processors, background workflows, media, goals, agents, steering, quota/cost, isolation, managed install/update |
| Background workflows | Tool-enabled one-shots/sequences and actual KB/Context/Routine outcomes with cleanup and no retry | Strict Memory and each additional modality/parity feature |
| Additional parity | Each remaining applicable gate independently passes | Explicitly deferred features remain visibly unavailable |

## 2. Evidence ledger

### Completed research (not implementation acceptance)

- [x] R01 - Verify official product, CLI repository, release assets and documented
  ACP/headless interfaces. Release `1.5.9` was published on 2026-11-14 UTC.
- [x] R02 - Inspect native macOS arm64 version, root help and ACP help from a
  disposable release download, without installing or changing shared settings.
- [x] R03 - Anonymous ACP v1 initialization with genuine Cockpit research client
  identity, filesystem/terminal callbacks disabled, no prompt, empty cwd/HOME.
- [x] R04 - Record advertised load/resume/list/close, image/embedded-context and
  private system-prompt append capabilities; audio is advertised false.
- [x] R05 - Observe `session/new` and `session/list` fail with
  `Authentication required` (`-32000`) in the isolated home. No inference ran.
- [x] R06 - Record native relative directory flag constraint: an absolute
  `--app-data-dir` fails session startup. Correct relative flags reach auth checks.
- [x] R07 - Confirm official docs/release mismatch: 1.5.1 removes client-name
  restrictions on account-available models, while the ACP guide retains them.
- [x] R08 - Identify consumer-plan headless wrapping restriction and unresolved
  applicability of broad third-party-access terms to Cockpit ACP use.
- [x] R09 - Map Cockpit adapter/profile/auth/catalog/MCP/process/client seams;
  identify implicit legacy processor eligibility and cumulative usage hazards.
- [x] R10 - Verify the research subprocesses exited and the repository stayed
  unchanged before implementation. No raw account/repository data was uploaded.

### Research and broader acceptance follow-ups

- [ ] R11 - Confirm applicable terms/permission for each planned authentication
  path, including whether consumer subscriptions may be used through Cockpit ACP.
- [x] R12 - Authenticated exact-response inference in a fresh owned process.
- [x] R13 - Capture real events/configuration/errors and terminal-turn boundaries.
- [ ] R14 - Native cancel/root-exit/child-drain and immediate-next-turn evidence.
- [ ] R15 - Actual Cockpit MCP/instructions/nonce recall across native cold resume.
- [ ] R16 - Real desktop/mobile application and workflow/platform acceptance.

## 3. Capability and evidence matrix

The following matrix records the initial research policy. The local-chat status
and latest application evidence above supersede its unavailable-only decisions;
broader independent capability gates remain open.

| Capability | Initial evidence | Initial policy | Acceptance gate |
|---|---|---|---|
| ACP framing/initialize | Native anonymous handshake | Implement/test transport; no chat registration | G02/G03 |
| Profile identity | Existing Cockpit architecture | Preserve saved identities; execution unavailable | A01-A05 |
| Auth | Advertised methods and missing-auth errors | No consumer login or inferred success | G01/G04 |
| Model/effort | Official docs/changelog | No static catalog; preserve saved choices | G05 |
| Instructions | AGENTS.md documented; append extension advertised | Instruction source mapping only | G06 |
| Text/thinking/tools/diffs | Official docs | Need captured owned events | G07 |
| Permissions/questions/plans | Docs describe ACP permissions/forms | Unknown schemas fail closed | G08 |
| Session resume | Advertised, documented | No active-turn reattachment claim | G09 |
| Stop/process cleanup | Upstream fixes, no native tool probe | Await ownership drain before terminal success | G03 |
| Memory/KB chat MCP | Stdio/HTTP MCP documented | Validate real stdio shims and current tokens | G06 |
| Tool-enabled sequences | Documented headless text NDJSON | Disabled; soft denial is not workflow success | G10 |
| Strict Memory | No verified zero-tool mechanism | Disabled, even if approvals are denied | G11 |
| Images | ACP advertises image; headless accepts text only | Disabled until model and transport both verified | G12 |
| Audio/PDF/video | No applicable native evidence; audio false | Disabled | G12 |
| Artifacts | ACP embedded resources documented | Explicit trusted deliveries only; no text scraping | G12 |
| Usage/context | Headless cumulative counters; ACP context release note | Separate snapshots/deltas; no inferred price | G13 |
| Goals/agents/steering | Native features documented, parity unverified | Disabled independently | G14 |
| Install/update | Official standalone assets; background updater documented | No automatic install/update/proactive launch | G02/G15 |
| Migration/isolation | Shared keyring documented | Preserve data; no auth/isolation claims | G04/G16 |
| Windows/Ubuntu | Vendor assets available | Not Cockpit-certified | G17/G18 |

## 4. Architecture and ownership

| Owner | Responsibilities |
|---|---|
| `src/contracts/` | Browser-safe profile/status/decision shapes, runtime validation and selection policy |
| `src/types/antigravity.ts` | Declaration-only native protocol/runtime types; re-export through `src/types/index.ts` |
| `antigravityProtocol.ts` | JSONL framing, RPC correlation, reverse ownership, deadlines and cleanup promise |
| `antigravityProcess.ts` (POSIX foundation) | Tracked ancestry/PID snapshots, rejected ambiguous survivors, cleanup/drain; native containment acceptance pending |
| `antigravityRuntime.ts` | Filesystem-only executable/env/argv/fingerprints and separate reviewed local-chat admission |
| `antigravityNativeRuntime.ts` | Prebuilt helper/native pins, root capture, initialization/session/config guards and awaited native drain |
| `antigravitySessions.ts` | Conversation leases, generations, fingerprints, idle eviction, reset/shutdown; adapter injects production factory |
| Focused events/models/interactions/usage modules | Pure projection and native-specific semantics; media remains disabled |
| `antigravityTurn.ts` / `antigravity.ts` | Owned prompt/decisions/terminal and public adapter admission; no private persistence in the facade |
| Dedicated auth/install/update/migration modules (planned) | Native method ownership behind existing service entrypoints |
| Existing ChatService and workspace services | Orchestration, storage, MCP governance and workload outcomes |
| Existing desktop/mobile stream owners | Client state, queues, decisions, reconnect and attachment ownership |

MCP starts with Cockpit's current stdio Node shims, array-shaped ACP `env`,
child-only tokens and real Node executable. Google's `--process-per-session`
HTTP requirement does not imply that the current stdio transport must change.
Refresh native MCP credentials/instructions only at safe boundaries; restored
sessions must never revive persisted obsolete tokens.

## 5. Ordered work and acceptance checklist

Each item needs implementation plus focused checks before it is checked. Record
partial implementation separately; never mark a native gate passed from mocks.

### P0 - Tracker, evidence and decisions

- [x] A01 - Create this complete tracker and the sanitized research record.
- [x] A02 - Add canonical Antigravity spec, documentation indexes and Proposed ADR.
- [x] A03 - Record recurring ownership, no-launch and capability rules in AGENTS.md.

### P1 - Identity and unavailable-state foundations

Depends on A01. No backend, installation or authentication process is started.

- [x] A04 - Add server/browser harness identity and exhaustive display mappings.
- [x] A05 - Retain profiles, command/env metadata and explicit processor IDs through
  save/read/legacy identity migration; preserve other harness behavior.
- [x] A06 - Prevent automatic default promotion; reject execution before message
  persistence/MCP setup; keep an explicit unavailable selection rather than
  silently falling back to another harness.
- [x] A07 - Fail closed for Antigravity roles, including missing `oneShot` metadata;
  leave existing legacy harness policy unchanged.
- [x] A08 - Keep auth/status and CLI updater admission unavailable with explicit
  errors and no subprocess; do not fall through to Claude/Kiro helpers.
- [x] A09 - Map AGENTS.md as the documented instruction source without claiming
  native instruction fidelity; test normal compatibility projection.
- [x] A10 - Focused identity/default/selection/no-launch regressions and all-client
  typechecks. No new working-harness selector until core registration.

### P2 - Dedicated transport and runtime/process foundations

- [x] A11 - Dedicated JSONL transport and declaration-only protocol types.
- [x] A12 - Framing/UTF-8, bounded frames, reverse string/number/zero IDs, exactly-once
  responses, unsupported callbacks, errors, fatal deadlines and awaited teardown.
  Replies are bound to a subscriber and request generation; stale/native-ID-only
  responses cannot settle another permission. Unsubscribe invalidates ownership.
- [ ] A13 - Resolve/pin standalone executable, literal argv and runtime fingerprints;
  independently prove passive update suppression before production discovery.
  Filesystem-only preparation is implemented: native-format/content/realpath pins,
  literal ACP argv, effective-environment/ownership fingerprint and target recheck.
  Exact `AGY_CLI_DISABLE_AUTO_UPDATE=true` control is statically verified on official
  1.5.9 macOS arm64 and enforced after env layers. Candidate launch remains blocked;
  Locked automatic-trigger positive control now verifies exact lowercase true
  versus absent/1/TRUE without spawning an updater. Long-lived ACP/download/
  activation controls remain open; production launch gate stays blocked.
- [ ] A14 - Own processes/descendants and verify cleanup after root exit, TERM
  resistance, enumeration failure and PID reuse. Do not import another adapter.
  Dedicated POSIX foundation implemented with ancestry/identity tracking, exact fresh
  UUID ambiguous-orphan detection, bounded awaited drain and rejected observation/cleanup
  failures. Local Node fixtures are not native Antigravity containment; Windows
  remains rejected. Native exact observed shell/sleep Stop/root-crash drain passes;
  stronger PID/escaped-child/UID boundaries remain open. Fixture failure now waits
  for successful descendant observation instead of a fixed timing delay.
- [x] A15 - Initialize-only native smoke and anonymous expected-failure controls;
  record physical CLI, platform, revision and cleanup evidence.
  Official exact-hash 1.5.9 macOS arm64: version, protocol-1 initialize, exact
  missing-auth new/list and clean EOF/root/drain, in disposable outbound-denied
  sandbox with no credentials/prompts/tools. Does not close A13/A14 or keychain gates.
- [x] A16 - Runtime generations, startup cancellation, reusable/permanent shutdown,
  idle eviction and independent conversations/worktrees.
  Dedicated injected-factory lifecycle foundation, default factory unavailable;
  28 deterministic race tests. No native production factory or gate override.
  Actual native cancellation/lease/idle acceptance remains gated by A13/A14 and P4.
  2026-12-08 cross-owner lifecycle slice unifies `AntigravityAdmission` (`BackendCleanupError`)
  across `AntigravitySessions` (`bindAdmission` plus spontaneous `client.closed` tracking),
  `AntigravityShots` (discovery and sequential-prompt rechecks), `AntigravityAdapter`
  (shared `cancelOwner` for Stop/reset/shutdown, catalog drain tracking, reusable-vs-permanent
  shutdown gating), `checkAntigravityProfile`, and `streamRoutes.ts` (`503` preflight before
  message persistence or MCP token issuance) / `uploadRoutes.ts` (`502` OCR metadata catch).
  Full frozen-source regression passes 296 suites / 5,343 tests (90.24% statements/lines,
  81.50% branches, 94.60% functions; thresholds raised to 90.22/81.45/94.55/90.22) and
  native 1.5.9 Stop/drain/fresh-turn smoke passes at `/private/tmp/ag-chat-NfSIha/compatibility-report.json`.
  Observed-process cleanup remains explicitly bounded, not universal escaped-child containment.

### P3 - Auth/catalog and internal turn mapping

Depends on G01-G05 and P2; no registration before boundaries are validated.

- [ ] A17 - Define verified structured auth/provider config without secret values;
  reject unsupported consumer modes and unknown fields without value disclosure.
- [ ] A18 - Fresh exact-response auth checks; distinguish executable, credentials,
  model access and network failure; no inference retry or implicit native logout.
  Dedicated verifier/auth-service/Settings integration now passes the reviewed
  shared-login scope. Structured provider modes remain gated. No token reads,
  login/logout, implicit inference retry or credential copying.
  2026-11-19 approved readiness slice now separates exact auth-required evidence
  from unknown authentication, local build/profile/helper/configuration failures,
  cancellation and unproved cleanup. Network/quota/model-access signatures remain
  unverified rather than guessed; no full distinction is claimed. Check reuses its
  native catalog and shares a failed-drain authority with adapter admission.
- [x] A19 - Native profile-scoped catalog/config options and effort reset; preserve
  saved unavailable models; discovery is not auth evidence.
  Native catalog parser/projection and confirmed config boundary implemented;
  current-model effort/default restoration passes native. Selected-model discovery
  and both-client acceptance pass; post-switch hosted inference remains a separate
  model-access scope, not implied by discovery.
  Selected-model inference-free metadata now confirms actual model-local efforts,
  preserves original native default and unavailable saved selections across Settings
  and both clients. Native browser catalog acceptance passes at `ag-ui-2g5uSD`.
  The actual nondefault model offers no recognized effort values; no default-model
  effort is borrowed. Explicit default-model selection offers its own real efforts.
- [ ] A20 - Owned text/thinking/tools/diffs/outcomes and classified errors; suppress
  history replay and late updates; emit one terminal result per Cockpit turn.
  Dedicated per-turn generation decoder and sanitized terminal foundation implemented;
  actual shared-auth synthetic native read passes decoder text/tool/outcome/result.
  Other tools/diffs/error signatures/background lifecycle and app orchestration open.
- [ ] A21 - Native permissions, elicitation forms, plan entry/approval/revision;
  preserve UI generations independently of RPC/tool IDs; stale/duplicate answers
  never become messages or approve a different interaction.
  Native command allow/deny request and cancelled/selected denial observed;
  exact1.5.9 generation-bound explicit decision helper implemented with no native
  ID authority/auto-approval. Native synthetic denial passes production helper;
  Exact synthetic Allow output and native elicitation single-select answer also
  pass. Dedicated single-form helper; unsupported multi/freeform/plan schemas
  remain denied. Real application UI and plan/handoff ownership remain open.
- [ ] A22 - Usage baseline/delta reconciliation including cache/thinking overlap,
  resumed sessions and children; keep context snapshots separate and prices unknown.
  Native ACP1.5.9 turn-local aggregation/cache-separated total/thinking-in-output
  verified by synthetic two turns and static binary inspection. Once-only ACP
  contributions implemented; no baseline subtraction. One synthetic cold-resumed
  turn contribution now passes independently; headless/child
  scope, failed-turn completeness, durable ledger/client wiring remain open.

### P4 - Durable chat and real MCP

- [x] A23 - Register the user-approved installed-local adapter; remove
  foundation-only availability restriction deliberately with focused tests.
- [x] A24 - Persist native session/runtime identity; cold resume and narrow missing-
  session recovery without retrying auth/transport errors or interrupted work.
  New/resume preparation boundary and exact saved-session cold nonce recall are
  verified in scratch through real 1.5.9. No historical replay; explicit effort is
  reapplied because resume resets it. Application persistence/MCP, missing-session
  recovery, relocated cwd and interrupted-tool acceptance remain open.
  Local application now persists IDs and verifies cold resume without replay;
  ambiguous missing-session signatures fail without automatic recovery. This is
  the approved narrow behavior, not full missing/relocated recovery certification.
- [x] A25 - Actual Memory/KB stdio shim calls, current workspace governance and
  token rotation/revocation after restart/reset/delete/shutdown.
  Native scratch new/resume real-shim calls and rotated tokens/endpoints/AGENTS
  pass with exact owned MCP decisions. Earlier `search` scope certified Memory
  lexical/KB PGLite keyword searches and Memory reset revocation.
  2026-12-08 governed MCP slice (`ANTIGRAVITY_MCP_SCOPE=governed` in
  `scripts/antigravityMcpGovernedProbe.ts`, receipt `ag-mcp-gov-EmIeOy`) hardens
  `KbSearchMcpServer` workspace-enabled `403` + workspace-mismatch rotation, adds
  archive/workspace-archive/graceful-shutdown revocation on both Memory and KB MCP
  servers, hashes `<cwd>/AGENTS.md` (`antigravityAgentsDigest`) into `contextKey`,
  and passes 2 native `agy` turns + 1 separate `codex` `restrictedText` governance
  call (4 rendered Allow grants, governed `memory_note` + `kb_ingest`, settled `409`,
  disabled `403`, shutdown `401`, restart port/token rotation, refreshed `AGENTS.md` +
  workspace instructions on cold resume, and reset/archive/delete `401` on both
  Memory and KB tokens). Full frozen-source regression passes 296 suites / 5,349 tests
  (90.35% statements/lines, 81.53% branches, 94.67% functions; thresholds raised to
  90.30/81.50/94.60/90.30). Antigravity strict zero-tool Memory (G11/A39) and semantic
  embeddings remain explicitly uncertified.
- [x] A26 - Local Stop during preparation/tool/decision, immediate next
  send, reset/archive/delete drain before state/checkout mutation.
  Actual-transport/in-process tests cover duplicates, retained drains, stale
  resolver/consumer and failure barriers; native observed Stop verified narrowly,
  not universal detached-child or all background-agent containment.
- [x] A27 - Real HTTP/WS app fixture with text/tool/output persistence, reconnect,
  profile changes, worktree cwd and server restart without prompt replay.
  Native isolated app base text/cold-resume/rendered command acceptance passes;
  broader all-workflow/platform/restart coverage remains separate.

### P5 - Desktop/mobile core acceptance

- [x] A28 - Settings profile/auth/catalog UX with truthful readiness and policy text;
  save the owning profile before native checks; no separate hidden setup profile.
  Approved readiness/catalog implementation now guards failed saves, same-ID edits,
  normalized save timestamps and late completions; explicit model discovery is
  separate from login verification. Actual Settings discovery/login and both-client
  catalog/reload/ownership acceptance passes at `ag-ui-2g5uSD`.
  Implemented with deterministic Settings/auth coverage; native fresh check and
  browser profile/catalog scope pass separately, not full Settings browser coverage.
- [x] A29 - Desktop/mobile profile/model/effort picks, generation-safe metadata,
  native decisions, queue edit/drain, Stop/resume and reconnect ownership.
  Native selected desktop/mobile decision/lifecycle scopes now pass the supported
  exact command/single-select, queue/Stop/Resume/reconnect contract. Richer forms,
  plans, native steering and physical-device acceptance remain independently gated.
- [x] A30 - Preserve drafts/uploads/explicit attachment references, session history,
  read-only viewers and late callbacks. No native media from paths in prose.
  2026-12-09 slice strips `[Uploaded files: ...]` and `FILE_DELIVERY` markers into
  read-only preview/download cards in `sessionsModal.jsx` with request-generation
  cancellation and `System`/`streamError` rendering, preserves mid-flight drafts and
  uploads on failed-send rollback in `streamStore.js` and `useSendPipeline.ts`, scopes
  mobile XHR/OCR callbacks to conversation + session (`usePendingAttachments.ts`),
  retains per-conversation in-memory drafts and completed uploads across switches and
  session resets (`App.tsx`, aborting in-flight XHRs), and removes the dead `Pin`
  action from `ReadOnlySessionScreen` (`test/antigravitySessionHistoryUi.test.ts`).
  Native isolated-PM2 Desktop + Mobile receipt `ag-ui-Kz9lWC` (`agy-compat-26mLJn`)
  passes 2 single-attempt PNG turns with zero prompt replay (retaining earlier 0-prompt
  `ag-ui-0e30J1` / `agy-compat-QfxUiP`).
- [x] A31 - Honest usage/context/unknown cost across both clients and Settings;
  reload/restart and mixed ledger totals must remain correct.
  Four-turn native desktop/mobile usage scope passes cache-inclusive UI, nonzero
  cache contribution, context/unknown prices, reload/restart/native continuity and
  ledger reconciliation; deterministic tests verify mixed-priced projections.
- [x] A32 - Native isolated PM2 browser acceptance at desktop/narrow widths; full
  Jest first, rebuild both clients, then browser probes. Physical devices separate.
  Scoped native text/selection/reload/mobile history acceptance passes at 1280x900
  and 390x844 through real production assets, shared auth and private PM2.
  Selected decisions/lifecycle/usage now pass separately. Full background
  workflows, additional capabilities/platforms and physical devices stay separate.

### P6 - Background workflows and restricted processors

A33/A34 is implemented under the approved ACP ephemeral-processor
plan. Explicit `allowTools:true` is mandatory, native default mode retained,
strict Memory/media/unknown human interactions stay denied. Capabilities remain
disabled until deterministic and actual native processor acceptance pass; those
boundaries now pass in the native processor receipt below. Earlier chat/browser/
MCP-search receipts alone did not certify unattended job behavior.
Current deterministic owner/turn/chat/native-runtime/MCP focus passes 10 suites/
317 tests after correcting sparse prompt validation, cancellation during success
cleanup and all-settled adapter shutdown. Exact permission correlation requires
observed pending tool ID/name/kind/title/full input before claimed once-only grant;
pre-grant progress/failed/duplicate/contradictory tool lifecycle fails. Tests use
actual in-memory transport and registered native ownership, not native inference.
Initial native pre-registration receipt `ag-processors-iSHTba` fails before any
prompt because its fixture incorrectly expected enabled metadata; no inference
or auth mutation. Corrected fixtures `ag-processors-tG0AzG`/`ag-processors-PNsUSd`
pass actual file-copy and native same-session sequential recall, then fail the
failed-command evidence assertion: native run_command uses completed status with
structured exit_code1 for an absent file. The production processor now rejects
nonzero/missing/malformed command exit codes; the fixture recognizes that explicit
failure receipt, not status alone. Private bounded capture stays local and is
never included in sanitized reports. Failed receipts remain failures; no native
work is automatically retried or replayed.

- [x] A33 - Tool-enabled one-shot/sequential owner with one overall deadline,
  explicit allowTools, headless-human-interaction failure and no automatic retry.
- [x] A34 - Detect denied required operations/unusable output; soft-denied SUCCESS
  must not falsely complete Context, KB or Routines.
  Exact native processor acceptance passes eight calls/nine prompts; strict
  failed command status/structured exit, unsupported interaction, incomplete and
  empty-output policy is verified. Owning services still validate task-specific
  output schemas; this is not generic semantic-refusal detection or workflow proof.
- [x] A35 - Actual KB conversion/digestion/gleaning/dreaming/re-dreaming with real
  Pandoc/LibreOffice/Ollama and database paths; no skipped dependencies.
  Text slice (`ag-kb-pFtdw5`, `ag-kb-tdbjHP`) and 2026-12-09 visual media remainder
  (`ag-kb-Qx0J88` via `agy-compat-HJOzSr`, `scripts/probe-antigravity-kb-visual.ts`)
  are both complete on reviewed `1.5.9` macOS arm64. Certified `gemini-4-hydrogen`
  via 1-prompt zero-tool pixel-only PNG primitive `ag-images-WJJjfT`, added
  omitted-model resolution (`mediaCheck.model?.id` in `uploadRoutes.ts` and
  `ingestion.ts`), bounded `<= 5 MiB` / `<= 20M px` progressive `.ai.png`
  downscaling in `ensureAiReadyImage`, and isolated headless LibreOffice
  `-env:UserInstallation` profiles in `pptxSlideRender.ts`. Live visual probe passes
  `.jpg`/`.pdf`/`.docx`/`.pptx` (`convertSlidesToImages: true`) `.ai.png` conversion,
  dedup reuse without extra inference, sequential digest/glean, materialized dream
  topics, real Ollama 768-d `nomic-embed-text` PGLite vectors, and observed `agy`
  drain (retaining earlier outer `agy-compat-aBav4i`).
  Text slice complete: deterministic registered-adapter service tests and
  bounded native text-only runner. Source-reading receipts differ from inline
  prompt context; local Pandoc/LibreOffice executables and actual768-dimensional
  nomic-embed-text health are present. No image/OCR support inferred. Shared
  zero-addition glean uses exact NO_ADDITIONAL_ENTRIES; nonempty garbage fails.
  No-retry empty synthesis keeps batches pending. A35 media remainder stays open
  even after text acceptance; Context/Routines follow independently.
  Deterministic actual adapter/in-memory ACP and real SQLite/files integration
  passes21cases for text conversion/dedup, sequential/additional/sentinel glean,
  malformed/native/second-turn/cleanup failures preserving old entries, selected
  model/effort, persisted topic operations/materialization/history, invalid-profile
  re-dream preservation and partial warnings. Combined KB focus5suites/215tests
  passes. These are not native hosted inference or real vector acceptance.
  Initial native text fixture `ag-kb-Uuin4l` passes all four text format conversions/
  deduplication, same-session digestion/gleaning and actual converted+entry file
  reads, then its strict observer rejects a native dream directory inspection
  command. Cleanup is verified, report stays failed and no prompt is replayed.
  Fresh corrected fixture admits only exact observed read-only synthetic directory
  commands, not arbitrary shell/model actions. KB token revocation uses existing
  HTTP401 (not invented403); the runner now tests that documented handler contract.
  `ag-kb-BvVYqE` repeats the same narrow passes then fails its guarded dream
  directory-command boundary; no weakened arbitrary shell grants were added.
  Synthetic processor-directory AGENTS now directs only named source reads and
  service output schemas. Native text receipt `ag-kb-pFtdw5` passes7calls/8prompts/
  9native sessions (including inference-free metadata) and verified cleanup:
  Markdown/DOCX/PPTX/PDF safe text/reuse, sequential glean, actual source/entry
  reads, dream/re-dream materialized topic/membership files, actual768-dimension
  Ollama/PGLite entry/topic vectors, native search_entries/search_topics, HTTP401
  token revocation, postdispatch interruption failedraw/noentries/oneattempt and
  fresh explicit response. Final runner adds bounded observation/30second cleanup
  receipts without claiming executing-tool cancellation or universal containment.
  A separate fresh final-source run verifies those deadline changes. Local PDF
  backup raster remains disclosed, not native model media transport. No normal
  server/settings/auth or external account changes. Image/OCR/A36/A37 remain open.
  A35 final text-only runner receipt is
  `/private/tmp/ag-kb-tdbjHP/compatibility-report.json`: the same7calls/8prompts/
  9sessions outcomes pass after bounded observation/30second cleanup changes.
  Synthetic instructions reside in actual processor cwd; no service prompt/native
  reply is rewritten. A35 broader media task stays unchecked by design.
  Final full regression passes280suites/4,973tests with72opt-in tests skipped.
  Production KB/adapter/test source was frozen throughout collection; the final
  runner-only predelete timeout guard was added afterward and gets focused checks.
  Server/web/mobile typechecks, lint, maintainability, spec/ADR/whitespace gates
  pass. Client assets rebuild after full collection. No normal service restart,
  commit, PR, release or persistent-memory fallback writes.
  Closing focused source passes6suites/245tests; final clients build and unchanged
  budget passes929.5/929.6KiB JS,202.6/230KiB CSS. Existing icon runtime warnings
  unchanged. Text task is complete; next is A36 actual Workspace Context.
- [x] A36 - Actual Context scan/maintenance, accepted Memory handling, cancellation,
  scheduling and disabled passivity; retain inbox entries on invalid/failed work.
  Complete under approved actual service/native fixture plan. Stop ack differs
  from active processing/native drain; typed BackendCleanupError now keeps failed
  cleanup visible in Context failed state and preserves native admission latch.
  Zero-source visibility cancellation is handled consistently without completed
  cursor advancement. Initial Context/CoCo/Antigravity owner focus5suites/166tests
  passes; known async-handle warning is checked before final acceptance. A36 needs
  its own actual file/Memories/schedules/cancel receipts, not A35 inference.
  Review corrected lateStop/error-state races with sealed finalization and a
  shared per-run Stop persistence promise; native processing still owns drain.
  Postawait cancellation checks restore baseline completion cursors and stop
  remaining accepted Memory deletions without rolling back direct/context or
  already-inflight deletes. Deterministic21cases actual-adapter integration pass;
  native preparation remains separate. Existing asyncwarning is canvas CustomGC
  imported by CoCo tests, not a new Context-owned runtime/timer.
  Final24deterministic cases include lateStop typed-cleanupfailure state arbitration,
  zero-source reportwrite cancellation without cursor advancement and onealready-
  deleted accepted Memory note/two retained remaining notes with actual silent
  update. These tests use in-memory ACP over production service, not native tools.
  Initial native runner has8prompt/10minute/4MiB limits, synthetic read/write paths
  confined to private source/context folders, explicit supported native model/
  effort and original unchanged service prompts. Stop observes current owned
  identities, requests service cancellation, awaits processing and checks absence;
  no executing-tool/universal escaped-child claim. Unknown file-write permission
  shapes remain fail-closed pending actual observed evidence.
  Initial native Context `ag-context-xRXqtF` fails at metadata with0prompts after
  checked snapshot command timeout; cleanupVerified remainsfalse and scratch is
  retained, never relabeled from eventual process absence. Native guards and
  signal deadlines are not weakened. Actual Context evidence remains pending.
  Final deterministic service/owner/probe focus6suites/200tests passes.
  Standalone checked helper snapshot after that failure responds in5ms with no
  live marker ambiguity; separate current-command observation shows no agy owner.
  This is preparation for a fresh synthetic fixture, not retroactive cleanup
  certification of xRXqtF or clearing its retained failure evidence.
  Fresh `ag-context-mbZ4L4` reaches actual scan/source reads and native context
  file creation but fails decoder because native diff omits oldText on new-file
  creation. Its cleanup is verified and report remains failed. Decoder now admits
  that exact omitted-oldText shape as outcome only, not artifact bytes or expanded
  permission authority, with explicit malformed-oldText regression coverage.
  `ag-context-aRLusa` returns exact upstream503 capacity prose without toolwork
  or context changes; native end_turn is not workflow success. Processor now
  rejects that exact observed error signature instead of accepting it as successful
  output; no generic arbitrary prose classifier or automatic retry is introduced.
  Explicit new-fixture model selection uses only an observed catalog ID via
  ANTIGRAVITY_CONTEXT_MODEL, with requested effort confirmed natively before any
  prompt. `ag-context-n9WFbs` rejects the fixture metadata preflight with0prompts
  because nondefault models withhold effort metadata; corrected fixture delegates
  actual selected-model effort validation to runtime.configure, not fabricated
  browser catalog support. Failed receipts remain failed and no session is replayed.
  `ag-context-8D4XMw` confirms the explicitly selected Sonnet catalog but exposes
  no thought_level option for that model; requestinglow rejects before any native
  prompt. Production selection guards remain unchanged. A fresh fixture instead
  requests catalog-default Gemini/high explicitly, neither retryinglow work nor
  claiming a Sonnet inference. Limits remain8prompts/10minutes and no automatic
  output/schema repair or failed prompt resend.
  `ag-context-YRW6a8` reads actual scan/upload sources at explicit default-model/
  high effort, then guesses a nonexistent context/index.md and fails its read.
  The strict failed-tool owner correctly rejects; cleanup passes and existing
  source/Memory data remains private. A fresh fixture directs the actual existing
  overview.md and write_file/Overwrite, not a fake index or changed native result;
  production strict tool-failure policy remains unchanged.
  `ag-context-Oo4xvd` passes actual scan/uploadwrites, source/Memorystate/reference
  reads, accepted active inboxfold+service deletion/silentupdate, exact references/
  assets preservation, retention, overrideconfig and skippedcadence, then fails
  scheduled scan's exact read-only reference path guard. The corrected fixture
  admits that one preserved synthetic reference on scan, as allowed by Context
  operating instructions, never arbitrary source folders or native Memorywrites.
  Cleanup passes and the report remains failed. No production authority expanded.
  `ag-context-9m3Pp0` passes actual scan/uploadwrites then correctly rejects an
  unadmitted read of the synthetic palette.csv asset during maintenance. Context
  already authorizes its listed inventory as evidence; fixture now admits only
  that exact existing read-only asset path, while all native asset/reference/
  Memorywrites remain denied. The failed report stays failed with verified cleanup.
  Native `/private/tmp/ag-context-sC6J8X/compatibility-report.json` passes6calls/
  6prompts/7sessions (one inference-free catalog session): actual scan/upload
  reads/context markdownwrites, maintenance active-Memoryfold/service deletion/
  silentupdate, inactive-retention, native Memory/reference reads, exact reference/
  asset preservation, reportretention, scheduler skippedcadence+scan+maintenance,
  serviceStop acknowledgement plus awaited processing/native absence/inboxretention,
  explicit fresh maintenance and disabled scheduling. Successful native fixture
  explicitly uses catalog-default Gemini/high for global and override profile;
  deterministic24cases separately prove low-to-high override behavior. No native
  executing-tool interrupt, strict Memory/media/browser/other-platform/public-policy/
  escaped-containment claim. All failed receipts remain failures; xRXqtF retains
  unverified-cleanup scratch. Final source is frozen for full regression/build.
  Final frozen full collection passes282suites/5,018tests with72opt-in skipped.
  Server/web/mobile typechecks, zero-warning lint, maintainability, API drift,
  ADRlint and whitespace checks pass. Both clients rebuild after full collection;
  no normal service/settings/auth or routine activation/commit/PR/release occurs.
  A37 actual Routines is next. A35 image/OCR and strict zero-tool Memory remain
  independently open. No local fallback Memory files are created.
  Final clients build and unchanged budget passes929.5/929.6KiB JS and
  202.6/230KiB CSS. Existing runtime-resolved icon warnings remain unchanged.
- [x] A37 - Actual Routine proposal/manual/scheduled history/output/state/timeout;
  compatibility outreach remains stubbed; failed partial runs do not notify.
  Approved A37 plan is executing against the existing Routine infrastructure and
  production tool-enabled adapter. No new capability flag/Stop API/native replay
  or normal workspace Routine activation is introduced. Dedicated deterministic
  adapter/service/route tests and a bounded native fixture are being prepared;
  production run routes in the fixture must be backed by the injected outreach
  stub, not the main router's default notifier. Actual one-minute timeout remains
  a required native outcome rather than substituted shorter/fired-timer evidence.
  First demonstrated generic defect: an overdue already-active Routine produced
  a positive scheduled-start count despite the run lock rejecting overlap. A new
  held-run regression reproduced1insteadOf0; the scheduler now skips active
  starting/running reservations before counting. Existing Routine service/routes/
  CoCo/Copilot regression passes30tests/4suites. This is not native A37 acceptance.
  Added production adapter/native runtime/decoder over memory ACP with actual
  chat/proposal/stub-owned Routine routes and private files:17cases pass. Combined
  Routine/Antigravity processor/backend regressions pass208tests/8suites; server/
  web/mobile typechecks, scoped zero-warning lint, maintainability/API drift/ADR
  checks pass. New test deferred/optional fixture annotations were corrected
  after typecheck and focused17cases rerun. Native runner remains in preparation;
  no native proposal/timeout outcome is inferred from these deterministic results.
  Main added successful-final-drain ownership and deadline-during-buffered-success
  regressions:19integration cases now pass. Bounded native runner/probe guards are
  implemented and frozen for native collection:18guard tests pass; combined
  Routine/processor/backend regressions pass228tests/9suites. The native fixture
  seeds only synthetic cursor count0 before execution, never normal Routine data.
  Real installed binary SHA still matches reviewed1.5.9; native collection is
  underway with injected outreach only. Existing generic post-success persistence/
  retention can record failed history after successful notification; A37's
  no-notify proof concerns native execution/cleanup failure, not transactional
  outreach or rollback. No unrelated generic lifecycle redesign is introduced.
  First native receipt `ag-routine-jc7bjD` remains failed with checked cleanup:
  proposal/installed authoring read and routes, explicit selection, manual run
  files/history/state/explorer/retention and scheduled statecount2 passed before
  timeout fixture rejected an exact private authoring-contract read. Its timeout
  prompt also requested unverified Cwd command input; no command start/minute
  receipt was established. Counts3processor calls/4prompts/5native sessions.
  Failed receipt/raw private evidence retained; no automatic replay or normal
  Routine/outreach changes. Fixture corrections require a new synthetic owner.
  First full repository regression passes284suites/5,058tests with72opt-in
  skips; clients rebuild and budgets pass929.5/929.6KiBJS,202.6/230KiBCSS.
  Production was frozen, but probe/guard worker handoff overlapped that first
  collection; only the later closing collections certify fully frozen source.
  Native fixture `ag-routine-dk5RPN` failed only strict routine-markdown terminal
  newline equality after real proposal writes; validation now ignores terminal
  whitespace without rewriting native files. `ag-routine-dvadDX` failed on native
  new-file write_file omitting optional Overwrite. Fixture guard now permits that
  exact creation form only when destination does not exist; existing files still
  require true, and completed updates reuse validated input. Both retain failed
  receipts with checked cleanup. Removed invented Cwd command input, allowed only
  bounded native toolSummary and requested120000ms foreground wait; minute evidence
  additionally requires identity-checked live /bin/sleep in final deadline second.
  Final focused19integration+21probe tests pass40cases with typecheck/scopedlint.
  Runner/test-only corrections follow the aggregate; production remained frozen.
  Native final `ag-routine-FqTt1k/compatibility-report.json` passes4processorcalls/
  5prompts/6sessions including inference-free catalog and HTTP/WS chat proposal:
  actual authoringread/proposedfiles/validation/install, explicit Gemini/high,
  manual files/final/history/explorer/retention and stubnotification/count1,
  controlled scheduledrun/count2, duplicate rejection, real minute timeout with
  exact pending foreground command and identity-checked live/bin/sleep in the
  final second, failed partialfiles/no final/no notify/cursorunchanged, original
  run drain+observed processabsence+no finishedmarker, fresh Routine/count3 and
  disabledpassivity/dataretention. Cleanup verified before removal/lockrelease.
  No native command_status activity or production incomplete-tool relaxation.
  All failed receipts remainfailed; no normal Routine/settings/auth/service
  activation or externaloutreach/commit/PR/release. A35media/strictMemory remain
  next independent gates; final full source is frozen for closing verification.
  Closing frozen aggregate:283suites/5,058tests pass, one existing Copilot artifact
  cancellation case fails with ps enumeration errors and zero artifact frames;
 72opt-in skips. First full aggregate had284suites/5,058tests passing; final runner
  guards added one net case afterward. No Copilot production/test guard change;
  focused existing artifact and Routine suites are being rechecked independently.
  Independent existing Copilot artifact + final Routine integration/probe/service
  recheck passes53tests/4suites without source changes. Root cause of the aggregate
  enumeration failure is unproven; failure remains recorded rather than relabeled.
  Repeat frozen aggregate underway; no guard/timeouts weakened or code retry added.
  Final fully frozen repeat passes284suites/5,059tests with72opt-in skipped
  (351.018seconds), including the previously failed existing Copilot artifact
  suite. Earlier enumeration failure remains recorded; root cause is unproven.
  Server/web/mobile typechecks, repository zero-warning lint, maintainability,
  API drift190routes, ADRlint100records and whitespace pass. No production/test
  edits during this final collection. Clients rebuild after final full Jest;
  no normal service restart, commit/branch/PR/release or real Routine activation.
- [x] A38 - Strict zero-tool research with empty outgoing schema/resource evidence,
  hooks/plugins/MCP/slash positive controls and hostile literal input.
  Research concludes with evidence-backed deferral, not G11 certification:
  `ag-restricted-A3VUCi`2synthetic prompts,0wire requests, control/candidate init
  tools60each, working SessionStart hook and candidate hookfired, native ERROR
  despite exit0, checked native cleanup. Root headless accepts explicit custom
  model but attempted loopback URL becomes modelpath under Googledefault; external
  network blocked, no prompts/fixture key sent externally. No credential copying,
  TLS interception or request rewriting. Default/false tool role remains denied.
  MCP/plugin/slash/authenticated inference/cancel/fresh controls not reached and
  remain unverified. Final bounded runner has12prompt/15minute/4MiB/private lock/
  checked cleanup barriers; failures retained privately. See
  `research/antigravity-restricted-processors.md` for exact candidates/failures.
  Review corrected initial host-read policy/report and parent evidence-file
  symlink risk: final private fixture denies home/repository reads except pinned
  executable, evidence uses exclusive0600creation, native drainfailure latches
  admission/reportfailure and lockrelease awaits checkedcleanup. Final native
  `ag-restricted-SvblHG` repeats2prompts/0wire/60tools/hookfired/nativeERROR-exit0/
  checkedcleanup deferral; internal native requestretries reportedtruthfully.
  Focused10researchguard+admission/Shots/profile/selection passes132tests/5suites;
  server typecheck/repository zero-warninglint pass. Full frozen regression pending.
  Final frozen aggregate passes285suites/5,069tests with72opt-in skipped
  (351.552seconds). Server/web/mobile typechecks, zero-warninglint, maintainability,
  API drift190routes, ADRlint100records and whitespace pass. Production remained
  unchanged; no source/test edits during aggregate. Clients rebuild afterward.
  Research A38complete; G11unproved/A39deferred. Next available implementation
  slice is A40 image transport/OCR, coordinated with A35media remainder, not Memory.
- [ ] A39 - Enable restricted Memory only if G11 passes; verify governance,
  extraction/consolidation, cancellation and fresh inference. Otherwise defer.
  Deferred: A38 did not prove G11; no Memory enablement or tool-enabled substitute.

### P7 - Media, packaging and platforms

- [x] A40 - Reviewed PNG model/transport fidelity, upload-root boundaries, queued
  media and OCR through native application and desktop/mobile browser acceptance.
  Each additional format/model/platform remains an independent gate.
  Approved initial scope: exact gemini-3.8-flash/1.5.9/macOSarm64 PNG image input,
  chat filename/root ownership, processor OCR and standalone KB image conversion,
  followed by desktop/mobile-view media scope. JPEG direct chat/PDF/audio/video/
  artifacts and full A35visualOfficeformats remain independent. Native primitive
  `ag-images-NAYRnc` passes1prompt: exact submitted PNG bytes, fresh identifier
  presentonlyin pixels and redcircle/bluesquare description, no tools and verified
  cleanup. This permits exact model gate, not other catalog model inference.
  Dedicated attachments module validates PNG decodedbytes/count/size/dimensions,
  non-symlink scoped immutable regularfiles; native initialization retains image
  capability. Chat/processor prepare native blocks after configure, prevalidate
  before startup/history and preserve cancellation/drain/no-retry. Initial311tests/
  9suites pass; actual mediaHTTPWS/OCR/KB35cases exposed expected workspacehistory
  prefix fixture assertion, corrected without changing production prompt.
  Actual native `ag-media-x8NIQ4` passes3prompts/6sessions: production upload exact
  originals, native PNGchat pixelnonce/colors/shapes+HTTPWS/history, invocation-only
  OCR high selection preservingstoredlow, actual KB standalonePNG convertedMarkdown
  nonce/shapes/originalmedia/sourceAI/no-retry and checkedcleanup. Earlier
  `ag-media-vYRXey` remainsfailed with cleanupverified: chat/OCRpassed but KBprompt
  triggered native ls -la, rejected by vision-only fixture. Fresh fixtureadds
  synthetic processor-cwd AGENTS guidance to use attachedpixels without changing
  serviceprompt/reply or allowingcommands. Backend335tests8suites pass.
  Browsermediascope prepared with realupload/OCR/cache/latedraft/immediateimage/
  supportedquestion/queuepersistence/reload/autodrain desktop/mobile. Pendingquestion
  composer intentionallycannotqueue; fixture uses actualPUTqueue and reports
  composerQueueAdmissionCertified:false. Preparation is not browseracceptance.
  Read-only review exposed crossstage same-nameimage substitution and cancelled
  preparation continuing reads: now server-only byte snapshots survive HTTP/OCR
  admission/startup and sequentialprompts, directcalls snapshotbeforediscovery;
  preparation checks signal between reads/decodes/images and processor awaits
  abort-raced preparation. In-flightFS/decode not forciblyinterruptible. Dedicated
  regressions cover cancellationbeforediscovery/chatstartupreplacement/sequence
  file replacement without pixel substitution. No client accepts serverbytefields.
  A40 browser completion is now executing under the approved isolated-media plan.
  Outer report regression requires exact media counts, both clients, delayed draft
  preservation and checked cleanup while stripping private payloads. A rendered
  Settings regression reproduced the stale blanket media-unavailable text; copy
  now names the exact PNG/model/build scope without widening capabilities. Focused
  media/processor/backend/Settings verification passes8suites/183tests. Browser
  acceptance remains pending; source will freeze before full Jest and both client
  rebuilds. Normal service/login/settings/Routines remain untouched.
  First full run has289passing suites/5,152passing tests plus one existing Cortex
  fixture failure from inherited COCKPIT_CORTEX_MCP_0_* values. The20case suite and
  frozen repeat pass after removing only those three values from the test child:
  290suites/5,153tests,72opt-in skipped. Shared env/auth and production are unchanged.
  Review then reproduced6desktop stale-OCR cases (remove/clear/reset/profile/model/
  effort): jobs now require retained attachment/path/session/selection ownership,
  cached text cannot restore changed selection, and composer insertion retires on
  switch/unmount. Owned OCR still preserves newer drafts/cache. Media receipt now
  rejects failed/foreign tools and requires the exact Square final before queued
  image success. Focused ownership/report/mobile cases pass144tests/4suites plus
  4rendered-composer cases; final full collection follows these corrections.
  Frozen corrected aggregate passes291suites/5,166tests,72opt-in skipped. Follow-up
  review then adds settled-request idle restoration after successful/failed reset,
  preserving non-reentrancy until the retired request completes. Replayed question
  tool starts retain identity for live completion; queue fixture no longer fills
  the intentionally disabled pending-question draft. Focused143cases/4suites pass.
  These final corrections precede the next fully frozen collection and rebuild.
  Settled frozen aggregate passes291suites/5,169tests with72opt-in skipped. Both
  clients rebuild afterward; required desktop OCR ownership adds1.2KiB totalJS,
  measuring930.7KiB, while exact PNG Settings guidance measures82.2KiB. The initial
  old-budget failure is retained; only measured ceilings move to930.8/82.3KiB,
  leaving entry/CSS/other ceilings unchanged. Final budget guards get focused tests;
  no client/runtime behavior changes after that aggregate. Native media is next.
  First native browser receipt `ag-ui-YAS3Kv` fails before inference (0attempts),
  checked fixture/native/private-PM2 cleanup verified. Real desktop OCR request
  omitted model/effort despite StreamStore supplying them: api.js dropped both.
  A wire-serialization regression reproduces it; API now sends optional invocation
  fields like mobile, preserving saved selection. Failed receipt is retained;
  new source freezes for full verification/rebuild before a fresh synthetic owner.
  Post-API-fix frozen full run passes292suites/5,171tests with72opt-in skipped;
  clients rebuild and budgets pass930.8KiBJS/202.6KiBCSS. Native `ag-ui-QkG5Hw`
  reaches7original attempts (desktopmedia and mobileOCR/immediateimage/question)
  but fails mobile reload's old fixture title after normal first-message naming.
  Cleanup verified; report remains failed. Media runner now reads current persisted
  title like existing browser scopes; production/runtime/assets unchanged.
  Fresh `ag-ui-GPv0U9` also reaches7attempts but both fixtures' identical first
  prompts produce identical titles, so strict mobile card lookup rejects ambiguity.
  Cleanup verified; no native failedprompt resend. Media fixture now marks each
  distinct desktop/mobile title manually through the existing rename route before
  inference, keeping selection exact without adding client selectors or changing
  production automatic naming. Final runner-only focus precedes a fresh fixture.
  Native final `ag-ui-CzXS5L/compatibility-report.json` passes8original inferences:
  2OCR/6messages,6uploads,4pixel-only image replies,2supported questions and6live
  terminals across desktop/mobile views. ActualOCR/cache/newerdraft/metadata/
  filename-only references/selection retention/queue reload+autodrain/no replay
  pass; exact question finals and native tool success are required. Fixture/server/
  native/private-PM2 cleanup verified. composerQueueAdmissionCertified staysfalse;
  physicaldevices/visualOfficePDF/JPEG/audio/video/artifacts/strictMemory/platforms
  remain uncertified. FailedYAS3Kv/QkG5Hw/GPv0U9receipts remainfailed. Latest frozen
  production full run292suites/5,171tests plus72opt-in skipped, followed by both
  clients/budget pass; final runner-only naming fixes pass21focusedcases/types/lint.
  No normal service/auth/settings/Routine activation/commit/PR/release. A40's exact
  PNG scope is complete; A35visualformats and other remaining tracks are separate.
  Final diff review closes two related OCR settlement edges: changed-selection
  errors return retired/null instead of surfacing to the current owner, and finally
  never recreates archived state. Two direct cases plus store/composer focus pass
  124tests/2suites. Final full/build/native media recheck follows this production
  guard-only correction; the CzXS5L receipt remains its own successful version.
  Final settled frozen run passes292suites/5,173tests with72opt-in skipped; all
  client/server types, zero-warninglint, maintainability/spec190/ADR100/whitespace
  gates pass. Both clients rebuild; budget930.8/930.8KiBJS and202.6/230KiBCSS passes.
  Final native `ag-ui-KDZkz3/compatibility-report.json` separately passes the same
  exact8inference media scope against these final production assets and cleanup.
  Source stayed frozen during full collection; no normal service/login mutation,
  branch/commit/PR/release or persistent-memory fallback files were created.
- [x] A41 - Explicit artifact bytes/resources into the shared authorized store;
  no invented artifacts from tool prose or arbitrary remote resource fetching.
  2026-12-09/10 slice adds `src/services/backends/antigravityArtifacts.ts` and
  `antigravityImageSubagent.ts`, wires chunk-safe `<!-- FILE_DELIVERY:... -->`
  buffering/stripping and `ImageGen` tool projection (`generate_image` + built-in
  `invoke_subagent` `TypeName: "image-generator"`) into `antigravityEvents.ts`
  (`enableDeliveries: false` on processor turns), serializes `artifactQueue` draining
  and `1.5.9` background `image-generator` subagent completion + wake-up text before
  terminal frames in `antigravityTurn.ts`, enforces strict RFC 4648 base64 decoding,
  image magic-byte validation, pre-turn `<HOME>/.gemini/antigravity-cli/brain/<sessionId>`
  baseline isolation, and `O_NOFOLLOW` + pre/post `BigIntStats` confinement to
  workspace `cwd`, conversation `attachmentRoot` or current-turn brain outputs, and
  emits verified `dataBase64` snapshots so `ArtifactStore` never follows symlinks
  (`test/antigravityArtifacts.test.ts`). Live 2-prompt `ag-artifacts-Isy57Z`
  (`agy-compat-BJWsBN`) passes explicit CSV delivery/isolation, and live 2-prompt
  `ag-imagegen-UaWeEn` (`agy-compat-elOkTA`) passes `1024x1024` text-to-image +
  `1024x1024` reference-PNG edit via `gemini-nano-banana-3` with multi-turn brain
  baseline isolation and observed `agy` drain (retaining earlier `G5IJpM`, `fIKGpt`,
  `hfMj8a` and upstream-503 `91Suw5` receipts).
- [x] A42 - Optional standalone installation/doctor discovery and fresh
  version result; no npm assumption, auth proof or shell-profile surprises.
  2026-12-10 slice (`src/services/antigravityInstallation.ts`, `InstallDoctorService`,
  `WelcomeScreen`) discovers standalone `~/.local/bin/agy`, inspects 64-bit Mach-O
  integrity before passive `--version` (`AGY_CLI_DISABLE_AUTO_UPDATE=true`), accepts
  any valid responding semver without guided `Authenticate` controls (`Login has not been checked.`),
  and installs the latest `darwin_arm64.json` release (`sha512`-verified, or explicit
  archive `sha256` override) only when `~/.local/bin/agy` is absent without touching
  shell profiles (`test/antigravityInstallation.test.ts`). Live disposable `ag-install-1OyQHf`
  (`1.5.28`, `agy-compat-4NQlcH`) passes with host `~/.local/bin/agy` untouched.
- [x] A43 - Native updater policy, passive checks, active-stream reservation, pinned
  executable and fresh post-update activation; no automatic retry.
  2026-12-10 slice (`src/services/antigravityUpdates.ts`, `CliUpdateService`) provides
  Codex-style managed CLI updates: verifies Mach-O integrity before passive `--version`,
  enables in-place `[pin.path, 'update']` on user-writable standalone binaries without
  blocking cautions (`blocksAutoUpdate: false`, `updateCaution: null`, Homebrew paths
  marked `unknown`), strips `AGY_CLI_DISABLE_AUTO_UPDATE` only on explicit `update`,
  gates updates on `AntigravityAdapter.hasActiveWork()`, drains runtimes via
  `BackendRegistry.shutdownAll()` on failure and success without retry, verifies
  post-update Mach-O + semver (`>= expectedLatestVersion`), and pairs with unpinned
  runtime ACP `agentInfo.version` capture, `1.5.10+` `mode -> 'default'` normalization,
  and `1.5.26+` `_meta.antigravity.eagerMcpServers` / `forceAllToolsEager: true`
  (`test/antigravityUpdates.test.ts`). Live disposable `ag-updates-sFCdix` (`1.5.9 -> 1.5.28`
  + ACP `initialize`, `agy-compat-4NQlcH`) and live `1.5.28` `chat` + `mcp-search`
  (`agy-compat-HtRvXo`) pass with host `~/.local/bin/agy` untouched.
- [x] A44 - Full-root export/import, temp-material exclusions, exact REPLACE/checksum/
  backup behavior and passive warnings; no imported command execution.
  2026-12-08 migration slice adds `src/services/antigravityMigration.ts`, wires
  `ANTIGRAVITY_MIGRATION_WARNING`, reserved `mkdtemp` export exclusions and import
  archive/manifest rejection (including empty directories and manifest-only entries)
  into `DataMigrationService`, and delegates passive post-import checks without
  executing imported commands or disclosing env secrets. Preserves explicit/unset
  defaults, disabled/unavailable processor IDs, durable chat/queue/PNG/usage state,
  exact `REPLACE` confirmation, checksums and backup-before-replace. Full frozen-source
  regression passes 298 suites / 5,365 tests (90.38% statements/lines, 81.58% branches,
  94.70% functions; thresholds raised to 90.35/81.55/94.65/90.35).
- [x] A45 - macOS production session startup/private PM2/restart/shared credentials;
  preserve existing macOS installer/update tests.
  2026-12-09 packaged macOS arm64 slice adds `scripts/probe-antigravity-macos.ts`,
  `test/antigravityMacosProbe.test.ts`, `ag-macos-` migration temp exclusion, and
  32 MiB `ps eww` ownership buffer headroom for macOS hosts with booted Simulators.
  Frozen-source full regression passes 299 suites / 5,369 tests (72 opt-in skipped;
  90.37% statements/lines, 81.57% branches, 94.70% functions), followed by rebuilt
  web/mobile production assets (`940.4 / 940.5 KiB` JS, `202.6 / 230.0 KiB` CSS) and
  preserved `macosInstallerScript`, `releasePackage` and `updateService` suites.
  Native `ag-macos-Bx22AE/compatibility-report.json` passes 5 single-attempt prompts
  (`Check login` + 4 Desktop turns) across local release packaging (`--native-helper-dir`,
  `SHA256SUMS`), `releases/<packageRoot>` + `current` symlink, real `install-macos.sh`
  helpers, unique current-user LaunchAgent + private `PM2_HOME`, shared terminal `HOME`
  auth, zero install/startup helper compilation, baseline + model-scoped metadata,
  Desktop rendered `Allow` + file write + usage + pinned `agy` observation, `pm2 restart`
  drain + cold `session/resume` without replay, Desktop `Stop agent` live-command drain
  + post-Stop recovery, and complete LaunchAgent/private-PM2/disposable-install removal
  with `com.agent-cockpit.server` and `~/.local/bin/agy` untouched. Earlier failed probe
  fixtures (`hVXmda`, `1gosbX`, `LufPXb` upstream 503) remain unmodified failed receipts;
  public GitHub Release download, private Node bootstrap, new-login trigger, macOS x64,
  Ubuntu A46 and Windows A47 remain separate.
- [ ] A46 - Ubuntu 24.04 x64/glibc native logged-in user/systemd/auth/process evidence.
- [ ] A47 - Windows x64 standalone hidden launch/keyring/process containment and
  native PowerShell/ConPTY/install/update evidence; simulated tests are separate.

### P8 - Independent parity and release review

- [ ] A48 - Goals set/status/pause/resume/clear and native completion semantics, or
  explicit deferral; `/goal` documentation alone does not establish action parity.
  Explicitly deferred in research/antigravity-capability-decisions.md; no capability enabled.
- [ ] A49 - Delegated agents/background ownership, root/child tools, late startups,
  cancellation and usage once; no inferred cards from free text.
  Explicitly deferred; native child ownership/usage scope is not established.
- [ ] A50 - Native mid-turn steering delivery/withdrawal/idle races, or deferral;
  sending a concurrent ACP prompt is not ordinary queued follow-up execution.
  Explicitly deferred; no concurrent native prompt/input capability enabled.
- [ ] A51 - Profile/account isolation with two real accounts, or explicit deferral;
  directory separation does not prove OS keyring isolation.
  Explicitly deferred; shared login only, no two-account certification.
- [ ] A52 - Quota/credits and provider-specific pricing only from verified native
  billing fields; do not convert subscription credits into token prices.
  Explicitly deferred; current token usage has unknown pricing, not free usage.
- [x] A53 - Consolidated pinned opt-in compatibility runner, metadata-only reports,
  cleanup locks and no retries; raw logs/fixtures remain private.
  2026-12-09/10 consolidated-runner slice expands `scripts/antigravityCompatibility.ts`
  and `scripts/run-antigravity-compat.ts` across all 37 grouped probes (`primitive`,
  `application`, `workflow`, `browser`, `platform`) with repeatable `--probe`,
  `--group` and `--all` selection, `ANTIGRAVITY_COMPAT_ASSETS_READY=1` gating for
  browser/packaged-macOS scopes, pinned `agy` 1.5.9 + packaged-helper pre/post
  re-verification, `AntigravityProcessScope` + `antigravityMacInspector` supervision,
  scrubbed child env (`PM2_HOME`, `AUTO_UPDATER_TEST_MODE`, `COCKPIT_CORTEX_MCP_0_*`),
  `agy-compat-` migration temp exclusion, and metadata-only outer reports
  (`adapterRegistered: true`, `completeIntegrationCertified: false`, `promptRetried: false`).
  Fixed two primitive probe-only omissions (`session_info_update` mid-turn allowlist in
  `antigravityUsageProbe.ts` and exited `/usr/bin/security` PID `.catch` in
  `antigravityContainmentProbe.ts`); earlier failed runs (`LriqH4`, `JvhLHJ`) remain
  unmodified failed receipts. Live `agy-compat-rcjmVy` passes all 14 `primitive` probes,
  `agy-compat-NDnZiu` passes `packaging` + `mcp-search`, `agy-compat-cQQsKM` passes
  `install` + `updates`, `agy-compat-BJWsBN` passes `artifacts`, `agy-compat-elOkTA`
  passes `imagegen`, `agy-compat-HJOzSr` passes `kb-visual`, and `agy-compat-26mLJn`
  passes `ui-history` with verified lock release.
- [x] A54 - Approved local-scope full tests, lint/maintainability/spec/ADR/type/build gates, mobile review,
  user docs, residual gate review. PR/release requires separate authorization.
  Residual audit and installed-local user guide reflect the approved scope.
  Frozen-source V8 coverage measures 303 suites / 5,419 tests (72 opt-in skipped;
  90.45% statements/lines on macOS / 90.32% on Ubuntu CI, 81.64% branches, 94.93% functions; thresholds raised to
  90.25/81.55/94.7/90.25, including all 77 `test/antigravity*.test.ts` suites / 1,747 tests),
  server/web/mobile typechecks, zero-warning lint, maintainability, spec drift (190 routes),
  ADR lint (100 ADRs), rebuilt web/mobile assets (`945.2 / 945.5 KiB` JS, `202.6 /
  230.0 KiB` CSS), governed MCP (`A25`), session history/ownership (`A30`), visual KB
  (`A35`), explicit artifacts (`A41`), standalone install/update (`A42`/`A43`), migration
  (`A44`), packaged macOS LaunchAgent/private-PM2 (`A45`), and 36-probe runner (`A53`).
  Broader independent deferrals and non-macOS platforms remain unchecked.

## 6. Gate register

### Completion request disposition (2026-11-15)

Restricted-runtime feasibility follow-up (2026-11-16) adds bounded native
positive/negative fork/vfork/posix_spawn/shell/exec-fork controls plus existing
marked/markerless escape denial. Seatbelt process-fork blocks process birth,
but is deprecated/private research, not supported production containment. Public
child-local RLIMIT_NPROC soft+hard0 independently blocks all5 creation variants,
persists through exec, rejects hard-limit raising and leaves parent tests alone.
No resource limit applied to Cockpit/Jest or actual agy runtime.
Pinned anonymous agy no-fork version/initialize/new/list/guarded EOF passes at
`/private/tmp/cockpit-antigravity-fork-boundary-ARWCmp/report.json`, zero prompts/
credentials and all production/complete-certification flags false. Actual native
saved-auth no-fork attempt saved-vTx2Dc/report.json fails at session/new before
prompts: `/usr/bin/security` keyring child is denied. No credential/plaintext/
login workaround, failed-inference replay or broad child bypass. Restriction
does not preserve current auth, shells or MCP and cannot close G03.
Read-only public-source/docs review finds no supported unprivileged arbitrary-child
lifetime guarantee; launchd groups/coalitions/ES/terminal sandbox have distinct
limitations. No new VM/container/service/entitlement requirement or production
runtime is selected. Review corrected missing prelaunch copy digest and removed
duplicated owner orchestration in favor of guarded existing anonymous helper;
tests cover substitution/failure categories/no retry, including source/copy pin
recheck failures before the next native call. Final review found no remaining
concrete defect. Final43 suites/891 tests pass across Antigravity/release-package/
workflow/macOS installer+update, with server/web/mobile types, zero-warning lint,
maintainability, spec190, ADR100 and whitespace. No full repository/browser/hosted
workflow/native RLIMIT agy acceptance claimed. Mobile availability/PWA/API unchanged.

MCP permission follow-up (2026-11-16): bounded non-granting capture saved-rtDgbq
records exact1.5.9 `other` MCP native name, literal Run name title, matching
args/rawInput and ordinary allow_once/reject_once. Explicit copied name admission
now shares opaque generation/reply/readiness/Allow-Deny ownership with commands;
default [] continues denying MCP. No prefix/title/summary or mutable admission
authority. Native synthetic new/coldresume pass saved-SearSS/report.json verifies
four owned Allow decisions, real Memory/KB shim calls against ephemeral synthetic
endpoints, rotated private tokens/endpoint/AGENTS format codes, decoder outcomes
and two owned drains. No actual governed services/revocation/application/client
wiring. G06/A25 move from permission-blocked to partial native shim/instruction
evidence, not complete; mandatory registration gates remain blocked. Earlier
NbvmWS/rtDgbq failures stay historical; z1XIcn pass predates strict grant guards
and PzLTK6 precedes final pending-to-in_progress pre-request rejection. SearSS
verifies the final contract with the actual native implementation.

Review reproduced grant-set publication before Allow commit and reused completed
start ID false passes. Fixes separate waiting/requested/committed state, recheck
exact pending ownership immediately before response, reject all pre-grant progress/
repeated starts and backwards post-execution states. Residual pre-request
pending/in_progress/pending race is also rejected; initial native in_progress
announcement before pending is not proven execution. Sparse updates stay denied
under this narrow research contract. Real transport tests cover these plus
changed arguments, unexpected IDs/names, prompt terminal before decision and
stale MCP handles. Each native research run uses a fresh session/prompt; no
interrupted work is resumed/replayed. No new mobile API/PWA behavior, production
registration, credential, install or release changes. Final review found no
remaining concrete security/ownership defect; its positive initial-announcement
test gap is covered by the final suite. Final41 suites/870 tests pass across
Antigravity/release-package/workflow/macOS installer+update, plus server/web/mobile
types, zero-warning lint, maintainability, spec190, ADR100 and whitespace checks.
No full repository/browser/hosted release or actual governed-service rerun claimed.

Explicit MCP/instruction preparation follow-up adds a bounded canonical stdio
projector and optional current MCP/append parameters to new and history-free
resume, with no registration/launch authority. `node` uses actual app Node;
private env arrays are copied and ownership-marker overrides rejected. Exact
1.5.9 append path is `_meta.antigravity.systemPrompt.append`, not newer top-level
systemPrompt documentation. Static inspection confirms both new/resume extraction.
Native `instructions` receipt
`/private/tmp/cockpit-antigravity-saved-uGYrlV/report.json` passes two separately
owned/drained synthetic turns: code only in append, fresh rotated code after
resume, no observed tools or prompt/history replay. Managed AGENTS/workspace
discovery, instructions precedence and real app wiring remain unverified.

MCP probe uses real copied Memory/KB shims with synthetic ephemeral loopback
receipts and private tokens, no persistent Memory writes. Native attempt
`/private/tmp/cockpit-antigravity-saved-NbvmWS/report.json` failed at first MCP
turn after preloading two server definitions: unverified permission activity
retired owner. It was not approved or retried; there is no native MCP success,
cold token-refresh or AGENTS delivery pass. New `mcp` catalog scope is prepared
but failing acceptance. Deterministic real-shim/strict projection/transport tests
are separate proof. G06/A25 remain open, and mandatory registration gates are
unchanged. No new mobile behavior/PWA/API, release or credential changes.
Review reproduced failed-then-completed tools falsely passing the probe and
wrong-answer failure releasing observation before diagnostic I/O/native cleanup.
Both fixed: terminal contradictions reject, successful decoder outcomes required,
and failure awaits client close before observer removal/diagnostics with cleanup
error propagation. Blocking/rejecting cleanup and contradictory tool regressions
pass. No failing inference was retried. Final41 suites/834 tests pass across
Antigravity/release-package/workflow/macOS installer/update, with server/web/mobile
typechecks, zero-warning lint, maintainability, spec190, ADR100 and whitespace.
Final correction review found no residual concrete bug. No final full-repository,
browser/native MCP retry or hosted-release run; unavailable clients remain intact.

Normal ACP updater follow-up adds six10-second initialized idle/list checks in
private copied executable/disposable HOME, no AUTO_UPDATER_TEST_MODE, credentials,
models, tools or update. Pins/updater directory and separate last-check timestamp
are compared at initial/every idle/postEOF checkpoints; guards persist through
root/pipe/owned drain. Catalog has a distinct lifecycle scope and finite outcomes.
Static exact1.5.9 call path indicates normalACP dispatch exits before known root
automatic trigger, while test mode intercepts before subcommand routing. Direct
calls do not exhaust indirect effects;15-minute trigger TTL and terminal30-minute
refresh are not an ACP schedule. Finite60-second observation cannot close G02 or
certify suppression branch/arbitrary duration/download/activation; explicit report
flags remain false. Managed env/runtime launch policy is unchanged.
Review corrected asynchronous report/cleanup interrupt incorrectly publishing
pass and missing root-permission receipt; new controls verify false overall report
and retained lock. No prompt/native retry. Final narrow review found no residual
defect; native exact duration/final aggregate recorded after run completion.
Corrected native receipt
`/private/tmp/cockpit-antigravity-update-lifecycle-sFVRrJ/report.json` passes
62,123ms, six anonymous checks/seven preEOF checkpoints and final pin/state/drain,
zero prompts/shared-auth/testmode. It explicitly reports branch/arbitrary-duration/
completeUpdaterAcceptance false. Initial CQdggV finite run preceded separate
last-check/root-permission additions; final receipt is authoritative for them.
Final39 suites/774 tests pass across Antigravity/release/macOS installer+update
regressions; all-client typechecks, zero-warning lint, maintainability, spec190,
ADR100 and whitespace gates pass. No full repository/browser/hosted release rerun;
current mobile availability/PWA/API unchanged. Narrow review found no residual bug.

Public audit-token signal follow-up removes the helper's final unchecked PID-only
terminating lookup. Before/after public task-name tokens bracket existing two
microsecond/bothUID reads; BSM accessors, exact token size/full equality and name
right release are required. Native signal returns errno directly; stale ESRCH
must not become gone without independent absence. No private flavor/token ABI,
debug control/delegate entitlement or raw terminating kill fallback introduced.
Native C control verifies wrong version/stale pre-exec denied while same-start
worker survives, fresh TERM/KILL and post-reap ESRCH. Fault receipts cover token/
metadata/release/positive errno failures and zero raw terminating signals.

Native identity receipt `/private/tmp/agy-identity-7hmzv6/report.json` passes checked
TERM/KILL/start+UID mismatch. Rebuilt actual helper package receipt
`/private/tmp/agy-packaging-xk4qwS/report.json` passes admission/drain/tamper.
Actual1.5.9 agy observed tool Stop passes at saved-sVtreB/report.json and root
crash at saved-m5XsoK/report.json (both private/tmp/cockpit-antigravity-*), two
observed descendants, awaited drain/no prompt replay/no escaped-certification.
Review fixed the native fixture retiring its child only after post-reap assertions:
retire immediately on successful waitpid so failure cannot reacquire reused PID.
Final38 suites/753 tests pass with all-client typechecks, zero-warning lint,
maintainability/spec/ADR/whitespace. No full repository/browser/hosted release rerun.
Published XNU12377 does not match host13432; live host fixtures are narrow evidence.
No claim of atomic exec/credential invariants or finite pidversion wrap proof.
G03 remains blocked on escaped/unseen discovery, not unchecked numeric kill.
Final narrow review confirms fixture ownership correction and finds no remaining
defect in signal/token/error paths. No backend registration or new app/UI flow.

Build-only helper packaging follow-up: new native arm64 build script creates a
fixed-path source/binary-hash manifest; optional release staging verifies it and
the staged source, adds nativeHelpers/per-file hashes, and includes prebuilt bytes
in tar/ZIP. Passive release-local resolution has no compiler/PATH/profile fallback.
Release workflow prepares macos-15 arm64 bundle and transfers to Linux publish;
default Windows/Linux smoke packaging stays unchanged and native Windows opt-in
staging rejects rather than lose executable mode. Local real package/tar extraction/
passive pin/checked TERM-resistant SIGKILL and tamper rejection pass at
`/private/tmp/agy-packaging-JVzh5c/report.json`; no agy/model/installation executed.
Review fixed symlinked source-parent escape and revalidated staged source, added
extract/digest/mode tar+ZIP checks and build compiler-failure cleanup tests.
Hosted workflow execution/signing/production activation are not claimed.

Escaped-descendant research confirms no complete kqueue ownership shortcut:
NOTE_TRACK/CHILD unsupported, NOTE_FORK no child PID/count, parent unique ID can
survive reparent but exec can rewrite it, and unseen intermediates remain missing.
Sources through published XNU12377 are not matching-host XNU13432 native proof.
Native C fixture controls hold root-only metadata while a child forks/setsid/
reparents/execs. Preserved marker ambiguity must reject without signal authority;
markerless worker survives an observed-only successful drain. Independent captured
fixture cleanup is checked and bounded. This makes the G03 gap explicit, not
resolved. Initial marked sleep also hid its marker from ps; corrected positive
control uses the fixture's own executable and asserts marker visibility before
testing rejection. No observation/cleanup barrier weakened or production adapter
registered. Immediate runtime replacement containment remains blocked.
Final fixture review fixed worker-readiness and failed-capture teardown: worker
self-exec after reparent produces an explicit readiness receipt, and inherited
pipe close/bounded self-exit are awaited even without captured signal authority.
The deliberate capture-failure control verifies this drain, never numeric kills.
Corrected native package receipt:
`/private/tmp/agy-packaging-jKTfF0/report.json` passes after source-parent/staged
validation fixes. Focused helper/build/escape/archive/workflow/macOS installer
checks pass38 tests; final37-suite Antigravity+release+macOS update scope passes
730 tests. Server/web/mobile typechecks, zero-warning lint, maintainability,
spec drift190 declarations, ADR100 and whitespace gates pass. No full repository
rerun in this packaging slice, no browser/public release/platform acceptance.
After final explicit worker-readiness/self-exit cleanup control the same37 suites
pass731 tests, including deliberate failed-capture bounded drain. Final narrow
review found no remaining fixture/packaging defect. Build source digest is now
captured before compilation and rechecked afterward; final changed build/helper
focus and native package receipt are recorded when finished.
Final31-test build/helper/archive/workflow focus, typecheck and zero-warning lint
pass. Final actual package receipt `/private/tmp/agy-packaging-xyMQQ3/report.json`
passes exact hash/admission, checked TERM/KILL and tamper denial with zero agy/model
work. No production installation/release was triggered. G03 remains blocked on
markerless/unseen escaped descendants and signal atomicity, not helper build alone.

Follow-up process-safety work adds an optional pinned native macOS inspector:
microsecond identity, real/effective UID union/explicit tracked PID lookup,
double checked individual signals, no-ps idle watches and checked emergency root
cleanup. Direct53-test identity/process focus passes. A native TERM-resistant
Node fixture passed mismatch rejection/escalation; earlier fixture attempts failed
and do not count as acceptance. Actual agy inspector-backed Stop failed twice;
final sanitized diagnostic `metadata-read-failed:0:1` confirms libproc EPERM,
watch failure stayed latched through subsequent good scans. Never interpret this
as absent-process proof, increase deadlines or bypass checked signal identity.
Native snapshot reliability/drift and escaped-child/atomic signal boundaries remain
open, so optional helper is research-only, not production registration authority.
Final Antigravity aggregate25 suites/507 tests passed before the added wrapper
tests; final wrapper/parser focus27 tests passed. All-client typechecks, lint,
maintainability/spec/ADR/whitespace gates pass. Review corrected the identity
fixture's pre-capture failure lifetime with a bounded self-exit, not unchecked
numeric kill. Native wrapper fault tests added; C syscall fault-injection remains
open, alongside native EPERM reliability. No full repository aggregate rerun.

Further native denial diagnosis classified the failed metadata as untracked/live
without logging PID/command; untracked did not mean unrelated. Native errno is
now retained before kill0. Source review confirmed differing libproc/sysctl
credential checks and the same kernel start/UID fields. The exact zero/EPERM
case can obtain independent complete sysctl PID/start/bothUID metadata; empty,
partial/denied/malformed output and arbitrary native errors still reject. Two
pre-signal reads continue enforcing exact identity; no protection or signal
permission is disabled.

Native checked-inspector Stop and root-crash now pass on exact observed shell/
sleep topology with no observation failure. The earlier failures remain history,
not current proof that this metadata fix failed. C syscall-injection suite adds35
cases including list faults, live denial/disappearance, exact/mixed-source fallback,
time/UID/size/PID/status mismatch, saved errno and native signal failures. Final
Antigravity aggregate27 suites/551 tests and all-client/quality/doc gates pass.
Review found no concrete new defect. No full repository build/native platform
or escaped-child/atomic signal certification implied; helper stays explicit research
until packaging/runtime/start containment boundaries are separately closed.

The user requested all remaining implementation, not another small slice.
Local research/ownership/verification advanced A13/A14/A21/A53/A54 together,
but complete runnable support is not achieved. Mandatory G01/G02/G03 and missing
production native factory/orchestration prevent A23 registration. Dependent
A17-A19 public setup/catalog, A23-A47 chat/MCP/client/workflow/install/platform
acceptance remain blocked rather than marked complete. Optional parity A48-A52
has explicit reviewed deferrals in the capability-decision audit, not fake tests.

New verified native scope: locked updater branch controls, exact synthetic Allow
output, same-tool single-select elicitation answer, exact observed shell/sleep
deliberate Stop/root-crash drain. High-resolution PID/escaped-child/UID safety,
long-lived updater acceptance and application-specific account eligibility remain
open. These are concrete blockers to finish, not unexplained pauses.

Full local Jest passed246 suites/4,095 tests with7 suites/72 opt-in tests skipped
before the last added regression changes. Later scoped run passed483 tests and
failed one malformed-pipe process fixture on bounded ps command acquisition;
six focused final suites/73 tests passed after sanitized first-failure diagnostics.
No timeout/buffer guard or failed-cleanup barrier was weakened; acquisition cause
remains unproven. Final build/quality and review results are appended below.

The initial consolidated --all passed anonymous/updater then failed auth, retaining
its lock. An independently selected fresh inference passed afterward. Full catalog
is not certified; no automatic retry, blind stale-lock removal or public enablement.
No branch/commit/PR/release created. Mobile current behavior is unchanged: retained
unavailable selections, no working Antigravity client path or PWA metadata change.

Final local verification:24 Antigravity suites/488 tests passed after review
coverage for root-crash, duplicate grant, unrelated prompt rejection and runner
deadline expiry. That later pass does not erase the earlier bounded ps failure or
establish its root cause. All server/web/mobile typechecks, zero-warning lint,
maintainability/spec drift/100 ADR records and whitespace checks pass. Both clients
built; desktop budget926.1/927KiB JS and202.6/230KiB CSS passed. Existing runtime
icon URL warnings unchanged. Final narrow review found no new code defect;
registration blocked at mandatory gates, not claimed complete.

| Gate | Current status | Evidence needed / next experiment |
|---|---|---|
| G01 Account eligibility | Native external ACP personal/cached auth explicitly documented; Cockpit-specific terms unresolved | Headless consumer wrapping separately restricted. User authorized local saved-auth research; public setup eligibility still needs clarification |
| G02 Passive runtime identity | Partial; filesystem pins and static/dynamic exact 1.5.9 env control verified | Long-lived ACP/update activation controls; hidden test mode not a stable vendor contract |
| G03 Process/Stop | Partial; exact observed native drain/audit-token identity; no-child controls pass but break native keyring auth and shell/MCP | Usable escaped-child lifetime boundary, immediate replacement and full orchestrator; no supported arbitrary-child containment verified, Windows remains blocked |
| G04 Auth/isolation | Shared-auth synthetic fresh inference verified on installed 1.5.9; isolation/setup open | Empty HOME did not reuse login; shared native HOME works; account isolation and provider setup require separate proof |
| G05 Catalog/effort | Partial; current account catalog and low/default effort roundtrip verified | Model-specific catalogs, model changes, selected-model failures and general admission still open |
| G06 MCP/instructions | Partial; native append/scratch AGENTS refresh, exact MCP decisions and real shims pass new/cold resume with rotated tokens/endpoints | Real governed services, broader managed instructions/discovery, token revocation and production/client lifecycle wiring |
| G07 Turn/error boundary | Open | Actual frames and completion/background semantics; no duplicate answer |
| G08 Decisions/forms | Partial native command Allow/Deny and single-form answers | Actual desktop/mobile browser ownership; multi/freeform/plans remain denied pending contract |
| G09 Native continuity | Partial; cold saved-session nonce recall/no historical replay, explicit effort reapplication verified | Application persistence/MCP, interrupted-work and missing-session recovery remain; active reattach unsupported |
| G10 Tool workflows | Open | Required source/output evidence; denied/human/invalid runs fail without retry |
| G11 Strict zero-tool | Open | No tool schemas/resources and positive controls; deny rules insufficient |
| G12 Media/artifacts | Open | Byte/model/transport fidelity and authorized roots/delivery markers |
| G13 Usage/pricing | Partial ACP1.5.9 turn-local/cache/thinking equation, context and one cold-resumed contribution verified | Failed/child usage scope, durable wiring and native billing; headless cumulative is separate |
| G14 Goals/agents/steering | Deferred pending core | Independent native RPC/lifecycle/control evidence |
| G15 Install/update | Deferred pending G02 | Disposable install/update/retry/activation and compatibility behavior |
| G16 Migration | Closed in local scope (`antigravityMigration.ts`, A44) | Cross-machine native keyring/session portability remains inherently machine-local |
| G17 Ubuntu | Open | Native user-session service/runtime/auth/workflow acceptance |
| G18 Windows | Open | Native standalone launch/auth/containment/workflow acceptance |

## 7. Verification protocol

First-slice deterministic commands (add exact Antigravity suites when created):

```bash
npm test -- --runInBand test/antigravityProfiles.test.ts test/antigravityAdmission.test.ts test/antigravityProtocol.test.ts test/antigravitySelection.test.ts test/antigravityResetProfiles.test.ts test/antigravitySettings.test.ts test/antigravityMobileSettings.test.ts test/backendCapabilities.test.ts test/processorProfiles.test.ts test/cortexProfiles.test.ts test/settingsService.test.ts test/chat.cliProfileAuth.test.ts test/cliProfileAuthService.test.ts test/cliUpdateService.test.ts
npm run typecheck
npm run web:typecheck
npm run mobile:typecheck
npm run lint
npm run maintainability:check
npm run spec:drift
npm run adr:lint
```

The A13 passive slice adds `test/antigravityRuntime.test.ts`. It deliberately
does not add a native start/version helper or a production caller. Current full
regression evidence is 232 passed suites/3,808 passed tests, with seven existing
opt-in suites/72 tests skipped. Final runtime/transport focus passes 114 tests
(34 passive runtime tests plus 80 transport tests). Server/web/mobile typechecks,
zero-warning lint and maintainability/spec/ADR/whitespace gates pass. No frontend
or mobile runtime workflow changed in A13; both client typechecks were rerun and
existing client no-launch tests remained included in the full aggregate.

Scale broader tests to touched contracts. Record commands/results, not invented
passes. Full native probes must use synthetic files and fixed verifiable outcomes,
record CLI/distribution/OS/Node/revision, await every owned process, and distinguish
transport fixtures from real authentication and model judgment. Never run
asset-mutating full Jest alongside browser probes. Build both clients afterward.

## 8. Completion log

Cold continuity follow-up (2026-11-15): real saved-session recall succeeds across
two separately owned/drained native processes using the same private app-data
folder. The second prompt contains neither nonce nor transcript, and no native
historical text is replayed. Dedicated preparation helper sends only new/resume,
confirms same session/config/default permission mode synchronously, and denies
history/foreign/unknown/reverse activity. Native effort reset to high is observed;
reapplying selected low before the recall passes. Production decoder and per-turn
usage seal at RPC response; native output decreases222 to29, totals9,013/9,271,
with6,752 cached-read in resumed contribution. Private research receipts are
`/private/tmp/cockpit-antigravity-saved-6ali5F/report.json` (initial contract) and
`/private/tmp/cockpit-antigravity-saved-5baWv5/report.json` (dedicated helper and
selection reapplication). First explicit attempt failed passive PATH resolution
before any model/native work; the exact absolute installed command fixed preflight,
not an inference retry. No full consolidated catalog pass claimed.

Static exact-build inspection independently confirms resume skips replay whereas
load replays history. The generic resume error `Failed to read session <id>;
retry, or load it with session/load` (-32603) is not a verified missing-on-disk
signature; it must not trigger fallback/new or prompt resend. Current helper has
no automatic missing recovery. A24/G09 and A22/G13 remain partial for application
persistence/MCP, interrupted-work and failed/child scope. No public capability,
mobile/PWA metadata, auth/update/process gate, branch/commit/PR changed.

Continuity verification:29 Antigravity suites/593 tests pass; server/web/mobile
typechecks pass. Initial quality run rejected an unnecessary narrowed-type
assertion in the metadata binding; it was removed, not suppressed. Full repository
aggregate was not rerun in this slice. Earlier ps-acquisition failures remain
recorded, not claimed solved by a later scoped pass.
Review then reproduced same-burst initial ID binding, unsafe config drift and a
resume-to-prompt history gap. Both initial new and resume now use synchronous
preparation confirmation; configuration-update catalogs/default permission mode
and confirmed selections are checked. Metadata-only guards survive async config
and transfer synchronously to the prompt observer. New focused regressions cover
all three, and final native evidence/verification is recorded after rerun.
A further review reproduced valid effort reversion immediately after the native
configuration response during async reapplication. Dedicated configuration wrapper
now seals each native response synchronously before later metadata; combined
resume/config/handoff/turn controls deny drift/history before a prompt while valid
mutation remains accepted. Earlier native receipts precede this final fix.
Final corrected native run passes at
`/private/tmp/cockpit-antigravity-saved-ckZVOr/report.json`: exact saved nonce,
explicit selection reapplied, no replay, two clean owned drains, output185/29,
totals8,966/9,224 with6,742 resumed cached-read. Preparation/config/turn combined
focus46 tests passes; full and final scoped aggregate evidence follows.
Final continuity aggregate29 suites/605 tests passes after synchronous config seal.
Full repository run started before the last review edits and passes253 suites/
4,223 tests with7 opt-in suites/72 tests skipped; it is not a frozen final-source
aggregate. Final changed suites plus all-client typechecks, zero-warning lint,
maintainability/spec/ADR/whitespace gates pass. Final narrow review found no
remaining defect. Production clients are rebuilt after the full asset-mutating
suite; bundle result is recorded when completed. No native full-catalog or browser
acceptance is claimed.
Post-suite web/mobile builds and bundle check pass (JS926.1/927 KiB,
CSS202.6/230 KiB); existing runtime-resolved icon warnings are unchanged.

| Date | Items | Evidence | Remaining limitation |
|---|---|---|---|
| 2026-11-14 | R01-R10 | Official docs/releases, native 1.5.9 help/anonymous handshake/missing-auth checks, clean tree and zero remaining probe roots | No authenticated/native app or platform acceptance |
| 2026-11-14 | A01-A12 | Profile/admission/processor/auth/updater tests, 80 generation-bound transport tests, rendered Settings/client/reset checks; canonical spec and Proposed ADR-0101; all-client typechecks and zero-warning quality gates | No adapter registration or native inference |
| 2026-11-14 | Foundation aggregate verification | Clean full Jest: 231 passed suites, 3,774 passed tests, seven opt-in suites/72 tests skipped. After final UI deduplication: six focused suites/101 tests passed; both production clients rebuilt; web budget passed (JS 926.1/927 KiB, CSS 202.6/230 KiB). All type/lint/maintainability/spec/ADR/whitespace gates passed | Native/account-policy gates remain open; no full native browser/platform acceptance |
| 2026-11-14 | A13 partial: passive preparation and updater research | Official release archive digest verified; dedicated realpath/content/identity preparation accepted retained native binary without execution. Static inspection verified exact updater env; frozen candidates force it but retain blocked launch policy. Focused tests cover format/discovery/fingerprints/races/no-launch | No native start/version helper, updater positive controls, production discovery or authenticated prompts; A13/G02 remain open |
| 2026-11-14 | A13 passive verification | 232 full suites/3,808 tests passed; seven opt-in suites/72 tests skipped. Final runtime/transport focus: 114 tests passed; all-client typechecks, zero-warning lint and quality/doc gates passed | Synthetic format branches do not certify native Linux/Windows; pathname recheck is not atomic execution containment |
| 2026-11-14 | A14 partial: dedicated POSIX owner | 34 process tests, including real local detached TERM-resistant children, ambiguous-orphan rejection and transport/root-exit inherited-pipe drain; final full run: 233 passed suites/3,842 tests, seven opt-in suites/72 tests skipped. Focus: 148 process/runtime/transport tests and 293 foundation/admission regressions; all-client typechecks and zero-warning quality/doc gates passed | Native Antigravity, second-resolution PID identity/markerless escape and Windows containment remain unverified; A14/G03 stay open |
| 2026-11-14 | A15 anonymous native smoke | Exact official 1.5.9 SHA-256/macOS arm64/Darwin 27.2.0/Node 22.22.3 at dirty baseline revision; tested outbound/shared-home/repo/outside-write sandbox restrictions; pinned version unchanged; protocol-1 initialize; exact missing-auth new/list; zero prompts/login; normal EOF and awaited owned drain | No updater branch positive control, native tool containment, keychain positive control, authentication or additional platform acceptance; production launch remains blocked |
| 2026-11-14 | A16 lifecycle foundation | 28 injected lifecycle tests; complete transport/runtime/process/probe/session focus: 196 tests passed. Unique lease generations, early/late owner cancellation, reentrant reset, same-pool reopening, all-settled shutdown, idle and failure barriers; all-client typechecks and zero-warning quality/doc gates | Default factory remains unavailable; no production native launch/session/auth, native cancellation or closed updater/containment gates |
| 2026-11-14 | A18/A19 partial, authorized installed CLI | Installed `agy` matches official 1.5.9; shared native HOME creates session and passes fresh production nonce verifier without tools/decisions. Native catalog, effort low/default and model switch/default roundtrips pass with guarded EOF. Dedicated strict catalog/config and fresh-auth helpers; 306 Antigravity tests pass | Public auth/provider setup and application-specific terms unresolved; no adapter registration, isolated account, pricing, native tool/Stop or A13/A14 closure |
| 2026-11-14 | A20 partial owned event mapping | Official shared-auth native synthetic read passes production decoder: thinking/text, namespaced Read start/contentless completed outcome, exact answer result and one done. Decoder/probe/transport focus: 131 tests passed; poisoned state, bounds, late/history/generation and same-burst terminal controls | No public adapter, actual native shell/write/diff/error/background/Stop acceptance; A21/A22 independent |
| 2026-11-14 | A22 partial ACP usage | Shared-auth two native synthetic turns verify turn-local counters/separate cache/thought overlap, independently confirmed by static binary inspection. Production once-only contributions/native totals and terminal-owned context match. Final Antigravity scope: 17 suites/400 tests; all-client typechecks and quality/doc gates pass | Headless cumulative, cold resume, failed/child usage completeness, durable ledger/client wiring and pricing remain unverified; adapter not registered |
| 2026-11-15 | A21 partial command permissions | Shared-auth synthetic run_command callback options verified; production explicit Deny yields matching failed native tool and one opaque decision activity/outcome. Dedicated exact-version command helper prevents stale/duplicate/raw-ID approval; 19 suites/436 tests and all-client quality gates pass | Allow execution, write/questions/forms/plans, native Stop and real desktop/mobile acceptance remain open; no adapter registration |

A21 review reproduced preclaim emit reentry reporting staged Allow success despite
unsubscribe discarding the native response. Answer readiness now waits for the
post-claim microtask; the real-transport reentry/unsubscribe regression settles
interrupted, never successful. Final focused permission suites pass 39 tests;
corrected native denial rerun passes; final narrow review found no new defect.
Final Antigravity aggregate after review: 19 suites/439 tests passed.
No full-repository aggregate was rerun, and earlier process/Copilot failure history
remains unchanged. A21 is partial, not complete/native client acceptance.

A22 review corrected post-result same-burst context capture, invalid-snapshot
report/accounting disagreement and mixed event/usage probe scopes. Final probe
validates bounded thought+answer text and frames, retains late-activity guards
through EOF and uses a synchronous result seal. Original repetition controls failed
answer checks and were not claimed as native acceptance. Corrected independent
synthetic long/short probes passed; final narrow review found no remaining defect.
No full-repository aggregate was rerun in this slice; earlier intermittent process
enumeration/Copilot failures remain documented, not implied resolved.

Final A20 aggregate is scoped to Antigravity: 15 suites/352 tests passed after
native read was rerun with strict same-burst terminal/late-event guards.
Server/web/mobile typechecks, zero-warning lint, maintainability/spec/ADR and
whitespace gates passed. Final narrow review found no remaining defect in the
corrected terminal-boundary paths. Full-repository aggregate was not rerun in this
slice; retain earlier documented process enumeration/Copilot timing failures.

User authorized the installed/self-authenticated CLI. Saved-auth native research
preserves shared login, reads no credential values itself and denies shared
filesystem writes while using native credential APIs. Empty HOME failed and
absolute `--gemini-dir` is necessary. Native delayed config_option_update after
selection is handled as an observed metadata event, not a new prompt. One guarded
verification attempt failed on that previously unknown update; corrected explicit
native kind passed. Model switch/default restoration followed by fresh nonce also
passes. Every run is an explicit synthetic probe, never an automatic inference
retry. Public setup gate remains separate from user-authorized native research.

Review fixed model-scoped omitted effort defaults, cross-field selection confirmation,
retirement on unknown mutation state, generic cleanup errors, raw report usage
and missing EOF/activity guards. Native proof is not strict tool-free certification.
Process fixtures intermittently failed ownership/enumeration and later passed all
306 Antigravity tests; metadata-only diagnostics now distinguish command/invalid/
ownership failures without exposing snapshot payloads. Root cause remains unproven
and safety guards/timeouts were not weakened.

A16 review found no concrete lifecycle defect; durable tests now cover the same
previously occupied pool reopening and shutdown generation changes during late
startup/queued replacement. Foundation/admission regression focus passes 341
tests across 15 suites. The broader A16 aggregate encountered process enumeration/
observation-gap rejection in the real inherited-pipe fixtures; the process and
session suites pass independently (62 tests). Retain fail-closed cleanup policy,
never hide that aggregate result or certify native A14 from an isolated pass.
Final A16 aggregate: 234 suites/3,888 tests passed; two inherited-pipe process
checks failed on enumeration/observation gaps; seven opt-in suites/72 tests skipped.
The affected process suite and lifecycle suite pass independently with 62 tests.
Post-run sanitized snapshot inspection succeeds (1,277 rows, approximately 4.4 MB,
zero malformed rows), but does not establish the transient failure's root cause;
no timeout/size/privacy/safety guards were weakened or unrelated process killed.

A15 review corrected overbroad loopback outbound permission, version-process
ownership, unclaimed native notification acceptance and intentional EOF listener
retirement. `endInput()` keeps validation active until native exit; probe success
checks normal closing reason/no forced termination rather than code zero alone.
Regression fixtures cover EOF tool/malformed activity and cleanup rejection.
Intentional EOF root exit also waits for bounded stdout validation/drain; partial
or post-exit data and inherited-pipe timeout cannot be certified as a clean exit.
Final reviewed native run passes; current full aggregate is recorded after exit.
Final A15 transport/probe/process/runtime focus passes 168 tests across four suites;
server/web/mobile typechecks, zero-warning lint, maintainability/spec/ADR and
whitespace gates pass. The full aggregate encountered the existing Copilot
goal-route resume-completion assertion; its seven-test suite passes independently
without source changes. Do not describe that aggregate as a clean pass.
Aggregate result: 233 suites/3,861 tests passed, one goal-route test failed,
seven opt-in suites/72 tests skipped; the failed seven-test suite passes alone.
Final post-exit transport/probe focus passes 100 tests; the complete final focus
passes 168. No Copilot source/tests were changed to hide the aggregate failure.

A14 ownership is independent of every other harness. Malformed/enumeration/signal/
observation-gap failures reject the shared drain promise; they are never an empty
success. Review and tests retire observed missing/reused process and group identities
and reject known root PID replacement. No browser/mobile behavior or native
Antigravity launch was enabled. Full deterministic aggregate evidence is recorded
after its run completes, not inferred from local fixtures.
Final review removed PGID-only adoption/group signals and marker-only orphan
authorization: ps combines argv/env and cannot establish that boundary. Untracked
marked survivors and tracked effective-UID changes reject; known root invalidation
persists across later enumeration failure. Same-second PID reuse without observed
absence remains explicitly unverified; no production caller or native launch is added.
Final narrow review found no remaining fixable defect in the narrowed fixture
scope. Real-UID query visibility after a dual UID change, second-resolution PID
reuse and escaped/markerless descendants remain explicit native containment gaps.

A13 review corrected a POSIX permission access/open race, a Windows-invalid
literal filename fixture and ELF shared-library/object classification. Tests now
also cover in-hash path replacement, short/error reads with descriptor close,
oversized files and override-resistant exact updater environment. Installation,
credential/account eligibility, native process ownership and updater positive
controls are not substituted with these deterministic tests.

Review corrected retained-profile Settings metadata loss/runnable-default
projection, automatic mobile reset fallback and desktop unavailable-session repair,
and async/nonclaiming/stale RPC reply ownership. A reset replacement always needs
explicit user selection; it may summarize prior discussion using that provider.
Endpoint regressions cover enabled, disabled, deleted and backend-only saved
Antigravity identities: a bodyless reset is denied without summary/fallback, and
an explicitly supplied runnable replacement succeeds. Both clients preserve
backend-only identity rather than inheriting a different global/sole profile.
Final narrow review found no remaining defect in those corrected paths.

Scoped transport coverage is 100% statements/lines/functions and 98.64% branches
(146/148); collection included 113 tests across five stable foundation suites.
Repository coverage thresholds were not changed by this scoped measurement.
Focused final reset/hydration selection checks passed 72 tests across six suites.
Server/web/mobile typechecks, zero-warning lint, maintainability, spec drift, ADR
lint (100 records) and patch whitespace checks passed after the final source fix.

The machine's default Node 22 ABI 127 did not match installed `better-sqlite3`
ABI 147. Existing Node `26.0.0` at `/opt/homebrew/Cellar/node/26.0.0/bin/node`
matched the native dependency and passed 110 application regressions without
rebuilding dependencies. Record final aggregate evidence after source settles;
these tests are not native Antigravity compatibility or a Node support change.

The existing Cortex backend fixture also assumes no inherited
`COCKPIT_CORTEX_MCP_*` variables. A full-suite attempt inherited this session's
native MCP environment; the affected 20-test suite passed when those three
variables were removed only from the test child. Shared native settings/auth and
production code were not changed. Run the final aggregate with a sanitized test
child environment; never record variable values or raw native logs here.

The first full suite completed with 230 passing suites/3,773 passing tests, seven
opt-in suites/72 tests skipped, and that single inherited-env fixture failure.
The affected suite then passed all 20 tests in its sanitized child. A fresh full
aggregate and production web/mobile rebuild plus bundle budget run subsequently
passed; final results are recorded in the completion log above.

The sanitized full aggregate passed 231 suites/3,774 tests; seven opt-in suites/
72 tests remained skipped. Both clients built successfully. Initial desktop
budgets failed at 926.3 KiB total JS and 81.3 KiB Settings; deduplicating required
unavailable model/effort rendering and composer predicates reduced those to
approximately 926.1/81.1 KiB. The remaining behavior is required, so the measured
feature budgets become 927 KiB total and 81.2 KiB Settings. Entry, CSS and other
asset limits remain unchanged. The last UI-only simplification passed 101 focused
selection/Settings/budget regressions and final rebuilds. The final budget check
passed at 926.1 KiB JS and 202.6 KiB CSS. Existing runtime-resolved icon URLs emit
Vite build-time warnings; those paths were not changed by this feature.

Implementation completion entries are added only after checks pass. No commit,
PR or release exists for this tracker yet.

## Deferred browser lifecycle and usage slice (2026-11-17)

The next approved plan covers A29/A31 and additional A32 scenarios through
selectable `ANTIGRAVITY_UI_SCOPE=decisions|lifecycle|usage` fixture runs. The
default `text` scope and its existing receipt remain unchanged. These scopes
reuse the reviewed native adapter and private PM2/shared-terminal fixture, not
another harness adapter or a fake native transport. Unknown interaction schemas,
processors/media/goals/agents/steering and native active-turn resume stay gated.

- [x] Correct Antigravity desktop token totals to include both cache buckets and
  expose fresh input/output/cache/context with explicitly unavailable pricing;
  add mobile detailed counters and mixed-ledger/reload regressions.
- [x] Verify supported command Allow/Deny and single-select forms through both
  clients, exact rendered opaque decision ownership, stale/duplicate rejection,
  pending-card reconnect and no answer-as-new-prompt behavior.
- [x] Verify normal queued completion and Stop with pending queue/newer draft,
  delayed callbacks/reconnect, observed native drain, absent completion marker,
  paused queue reload and explicit Resume without interrupted command replay.
- [x] Verify successful-turn accounting against native live frames and stored
  session/ledger values, WS replay, reload and isolated PM2 restart. Cancelled
  billing completeness and prices remain unknown; no occupancy-as-consumption.
- [x] Complete focused tests/quality, frozen-source full Jest, both client builds,
  bundle budget and serial native scenarios. Mark only actual outcomes passed.

Initial read-only review found two concrete client defects: the generic desktop
Antigravity chip omitted cache tokens, and option-only desktop question replies
omitted their rendered decision ID. Fixes have direct behavior tests; no broader
capability flags are enabled. The user's normal service/settings/login and
historical failed research locks remain untouched. No commit/PR/release authorized.

Deferred deterministic review also found unsupported plan Approve/Reject cards
could render for Antigravity; both clients now suppress those stale cards without
changing legacy other-provider behavior. The focused ownership/usage/probe suite
passes 14 suites/129 tests before the final fixture-safety corrections. Pre-run
review changes message validation from post-dispatch observation to pre-dispatch
admission, immediately Stops unknown native activity and awaits that drain,
checks interruption before isolated replacement startup, holds a queue-save
acknowledgement across browser Stop and verifies the desktop chip number plus
actual nonzero cache contribution. Full production-client source is frozen;
runner-safety-only changes during the first aggregate require subsequent focused
verification and a final settled-source aggregate before acceptance is claimed.

The first deferred aggregate passes 275 suites/4,733 tests (72 opt-in skipped).
Runner-safety changes occurred during it, so this is not the final frozen-source
receipt; the corrected fixture/client focus passes 55 tests/five suites with
typecheck and zero-warning lint. Both clients build; the new explicit usage card
adds approximately 1.4 KiB to desktop JS, measuring 929.5 KiB. Only the total
ceiling moves to 929.6 KiB; entry/Settings/CSS/other budgets stay unchanged.
Native decision/lifecycle/usage scopes remain pending until individual receipts.

The first selected usage run `/private/tmp/ag-ui-22cscm/compatibility-report.json`
fails after three replies at desktop-usage-2; fixture and private daemon cleanup
are verified. The failed assertion incorrectly added cumulative browser `usage`
as a native turn contribution. Existing routes send accumulated conversation and
session snapshots. The fixture now computes nonnegative deltas from saved session
totals and reconciles the actual ledger; production ACP per-turn usage remains
unchanged. The failed inference is not retried or relabeled; corrected subsequent
runs create fresh synthetic fixture conversations with separate attempt counts.

Corrected usage scope passes four explicit native replies at
`/private/tmp/ag-ui-4PDpi2/compatibility-report.json`, verifying desktop/mobile
four-counter UI, actual nonzero cache contribution, explicit unknown pricing,
context separation, unchanged reload/ledger, checked private server restart and
same native-session fresh inference. Selected decision receipt
`/private/tmp/ag-ui-AWXSgY/compatibility-report.json` fails during desktop single-
select form after three attempts with verified cleanup; Allow/Deny activity does
not certify the full scope. First native validation failure is now surfaced
before waiting for card locators; no failed prompt is resent.

The diagnostic decision run `/private/tmp/ag-ui-HFivmN/compatibility-report.json`
rejects the native first option label `(Recommended) Square` rather than the
fixture's expected `Square`; production already preserves native option titles.
The research-only scenario now admits this exact observed alternative label and
clicks/submits the rendered literal, with unknown labels still rejected and no
production form capability expansion. A lifecycle run
`/private/tmp/ag-ui-O013dL/compatibility-report.json` fails before its first
permission (one attempt, cleanup verified); native error diagnostics are now
surfaced instead of waiting on a missing card. Neither receipt is a pass.

Corrected native decisions pass six turns/six rendered decisions at
`/private/tmp/ag-ui-IxEg4Q/compatibility-report.json`: desktop/mobile exact command
Allow/Deny, absent denied write, supported single-select response, same-generation
decision reconnect, stale/duplicate HTTP rejection, held native acknowledgement
with newer draft preservation and no answer-as-new-prompt. Checked fixture and
private daemon cleanup pass. Lifecycle queue/Stop acceptance remains in progress;
decisions and usage do not certify it or enable richer forms/plans/processors.

Lifecycle runs `ag-ui-kQpX5g` and `ag-ui-TlyPsI` fail before command permission,
one attempt each with checked cleanup. The latter confirms the model interpreted
"Wait for explicit permission" as a prose permission question without calling
run_command. The fresh synthetic scenario now clarifies that invoking the exact
tool opens the native permission card and forbids asking in prose. No native
permission is bypassed, no previously failed session/prompt is resent, and
production chat behavior is unchanged. These remain failed fixture receipts.

Lifecycle `ag-ui-gc8Tw3` advances through desktop completion/Stop and mobile
completion but fails while observing mobile-stop children after seven attempts;
cleanup is verified. It is not a full lifecycle pass. Observation now reports
missing runtime PID/early native terminal explicitly rather than wait silently.
No unknown process is adopted, signaled or treated as a successful drain.

Later lifecycle failures (`ag-ui-allwKV`, `ag-ui-sReUdl`, `ag-ui-uvuxPa`) retain
checked cleanup. Private stack capture locates the same mobile-stop failure at
Run Settings model-label assertion, before its prompt/Stop, not failed descendant
drain. Preserved saved model/effort choices may show `(saved)` when catalog reads
are unavailable; the fixture now verifies either native label or exact saved ID
plus persisted model/effort without substitution. Observer ancestry retention is
limited to independently matched observed PID/start/bothUID identities and never
becomes marker/group adoption. Existing failed receipts are not relabeled.

`ag-ui-K8kfrx` reaches real mobile Stop but fails the fixture's live `done`
expectation: mobile intentionally closes its WS before sending Stop. Corrected
acceptance checks HTTP200 after awaited native drain, persisted interrupted
history, actual process absence and marker absence, then one fresh-turn terminal
after explicit queue Resume. Desktop still requires its live abort/done. This
aligns with existing mobile lifecycle; no production Stop behavior is weakened.

Corrected lifecycle passes eight turns/four permission cards at
`/private/tmp/ag-ui-DXBaYe/compatibility-report.json`: desktop/mobile automatic
queue completion, exact command count once, pending queued follow-up and newer
draft across reconnect/delayed queue ack, client Stop, checked observed descendant
absence/completion-marker absence, paused queue reload and explicit Resume into
one fresh turn without replay. Mobile HTTP/history owns its preclosed-socket Stop
boundary; desktop retains the live abort/done check. Private server/daemon cleanup
is verified. Decision/usage receipts above remain independently scoped; richer
forms, plans, processors, media and physical devices are not enabled/certified.

Final settled-source full collection passes 275 suites/4,734 tests, seven opt-in
suites/72 tests skipped. Server/web/mobile typechecks, zero-warning lint,
maintainability, spec drift (190 declarations), ADR lint (100 records) and
whitespace pass. Both clients are rebuilt after this collection; measured desktop
JS remains 929.5/929.6 KiB and CSS 202.6/230 KiB. Final native selected scope receipts
were produced separately from asset-mutating full tests, using the same production
client behavior; fixture refinements changed no native adapter capabilities.
The deferred browser lifecycle/usage task closes A29/A31/A32 in the explicitly
supported scope. A28 full Settings readiness and A30 media/history/late-callback
matrix remain partly open, and background A33/A34 processors are the next
implementation slice; strict zero-tool Memory remains independently gated.
No normal server/settings/auth changes, commits, PRs, release or external upload.

## Latest local application acceptance (2026-11-16)

## A33/A34 native processor acceptance (2026-11-17)

`/private/tmp/ag-processors-MKiCSH/compatibility-report.json` passes actual
production-adapter eight ephemeral jobs/nine original prompts using installed
reviewed macOS arm64 1.5.9 and shared terminal login: exact file-copy/access,
same-session sequential nonce recall without history replay, failed command exit
rejection, unsupported question rejection, active caller abort and15-second total
timeout with observed native processes gone/completion marker absent, fresh work
after cancellation and one actual app Memory lexical MCP search. No prompt retry,
strict zero-tool Memory/browser/full-workflow/account-isolation/universal escape
claim. Failed tool was retired before native end_turn; deterministic tests cover
failedtool-plus-success contradictions rather than relabeling absent native endturn.
Metadata now enables toolEnabled/sequential only; shared admission still rejects
restrictedText/media/plans/goals/steering. Current focused admission/Memory/backend/
processor regressions pass12suites/337tests; final full/build checks run after source
settles. Normal settings/server/auth remain unchanged. No commit/PR/release.
Final full collection passes278suites/4,916tests with72opt-in tests skipped. One
test type annotation and truthful Settings processor wording were corrected during
the aggregate; production owner/permission behavior did not change. Server/web/
mobile typechecks and zero-warning quality/spec/ADR/whitespace gates pass after
those edits; both clients rebuild afterward. No full workflow acceptance implied.
Both final clients build; unchanged desktop ceilings pass929.5/929.6KiB JS and
202.6/230KiB CSS. Existing runtime-resolved icon warnings remain unchanged.
A33/A34 task completes with native processor proof and scoped capability wiring;
A35 actual KB, A36 Workspace Context and A37 Routines are next independent
application verification slices. Strict zero-tool Memory remains disabled.

The final native app Stop correction quiesces individually checked tracked
processes parent-first and verifies stopped metadata before KILL. The earlier
immediate-KILL-only run `/private/tmp/ag-chat-rXSbwb/compatibility-report.json`
failed because the completion marker existed despite eventual process drain;
it is not relabeled. The corrected five-attempt receipt
`/private/tmp/ag-chat-OiqXg4/compatibility-report.json` passes exact text, native
ID persistence/cold resume, rendered command read/write, observed-process Stop,
completion-marker absence, fresh explicit turn and owned cleanup. No inference
was retried and no credential/login/settings/update mutation was performed.
Helper binary SHA256 is
`54c1a500a1ad62f40fbf7ee2cecc29b0777b85ef8bbfa2362febdcffd7e49003`;
source SHA256 is
`b566d14b813fc21e802c65d5dbb306bc5572b319c6903c3c862a267d04663eba`.
The old ignored helper was preserved outside the repository before explicit
development rebuild. No runtime compiler/PATH helper fallback is introduced.
Current full regression and browser acceptance are recorded only after exit.

Final review added per-operation deadline checks and independent bounded KILL
attempts so one checked failure cannot skip other stopped owners. The pipe-close
timer begins after scope cleanup settles. The subsequent native five-attempt
receipt `/private/tmp/ag-chat-jFciWi/compatibility-report.json` passes the same
chat/cold-resume/command/Stop/marker-absence/fresh-turn/cleanup scope against those
production corrections. Final-source tests remain frozen during full collection.
Actual application MCP was rerun successfully at
`/private/tmp/ag-mcp-app-V8DVje/compatibility-report.json`: one Memory lexical and
one KB keyword search, exact decisions/answer and Memory token reset revocation.
Ollama fallback was exercised; semantic embeddings remain uncertified.

Final frozen-source full Jest passes 271 suites/4,685 tests, seven opt-in suites/
72 tests skipped. Source did not change during this collection. Server/web/mobile
typechecks, zero-warning lint, maintainability, API spec drift (190 declarations),
ADR lint (100 records), passive compatibility catalog and patch whitespace pass.
Production clients rebuild only after the full suite, before browser checks.

Both clients rebuild successfully. The installed-local profile/check/catalog UI
adds approximately 2.0 KiB total JS and 1.0 KiB Settings over the foundation-era
measurement; current measured output is 928.1/82.1 KiB. Only those explicit feature
ceilings change to 928.2/82.2 KiB; desktop entry, CSS and other chunk ceilings stay
unchanged. The first budget failure remains recorded, not described as a pass.
Budget/helper/UI-probe policy tests are rerun after that build-guard-only change.
The first UI preflight encounters the retained historical primitive-research
lock (failed auth report), not an absent installation/browser. Recorded owner and
its immediate children plus native agy executables are absent, but that lock is
not cleared. Application UI uses its own exclusive scope lock and still retains
it on unknown cleanup. No research model work is retried or relabeled.

Rebuilt client text/selection acceptance passes at
`/private/tmp/ag-ui-igptcJ/compatibility-report.json`: two explicit native replies,
desktop exact profile/model/effort, persisted reload, mobile-view same-session
history/selection/fresh reply, missing-profile rejection, width-fit and verified
server/observed descendant/private PM2 daemon cleanup. No normal service restart
or settings mutation; the fixture uses private application data. Browser Stop,
decisions, queues, physical devices and full workflows are explicitly not certified.
Both clients build and desktop budget passes at 928.1/928.2 KiB JS and
202.6/230 KiB CSS. The post-full-suite bundle-budget/UI-lock guard changes pass
two focused suites/11 tests; no production adapter/client behavior changed after
the 271-suite/4,685-test frozen-source collection. Proposed ADR remains Proposed.
The approved local implementation task is complete; no commit/PR/release or
activation of the user's normal Cockpit service is performed.
