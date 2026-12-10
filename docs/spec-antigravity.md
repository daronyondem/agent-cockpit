# Google Antigravity local chat

[Back to index](SPEC.md)

**Implemented scope:** Installed local text chat on standalone macOS arm64 `agy`
binaries (`1.5.9` baseline, verified across live `1.5.9 -> 1.5.28` self-updates),
with shared terminal login, profile-native catalogs, explicit fresh-login check,
native session persistence/history-free resume (`mode` normalized to `'default'`
and client MCP servers pinned eager via `_meta.antigravity.eagerMcpServers` /
`forceAllToolsEager`), text/thinking/tools/usage, exact command/MCP/image-generation
Allow-Deny, single-select forms, explicit owned-turn artifact & Nano Banana 3
projection (`A41`), optional manifest-verified standalone Install Doctor
discovery/install (`A42`), Codex-style managed CLI updates with active-work
reservation (`A43`), visual KB media/Office/PDF conversion (`A35`), and
Desktop/Mobile session-history and draft/upload ownership (`A30`). `server.ts`
registers the dedicated adapter; script wrappers, non-macOS-arm64 platforms, and
configuration homes fail at runtime preflight, without another-provider fallback.
PNG images and OCR are available for verified Gemini vision models
(`gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-4-carbon`, `gemini-4-neon`,
`gemini-4-argon`) on macOS arm64. Guided login, restricted Memory, non-PNG direct
chat media, goals, agents, steering and plan execution remain unavailable
independently of chat. Local registration is not public-account-policy approval,
full platform acceptance or universal process containment. Later foundation
sections record historical unavailable gates; the production contract below
supersedes that narrow status.

## Installed local runtime and adapter

### Standalone Install Doctor discovery, CLI updates, explicit artifacts, visual KB and session history (A30/A35/A41/A42/A43)

- **A42 standalone discovery & optional install (`src/services/antigravityInstallation.ts`, `InstallDoctorService`):** Discovers standalone `~/.local/bin/agy` and absolute `PATH` entries, inspects 64-bit Mach-O standalone integrity before running passive `--version` (`AGY_CLI_DISABLE_AUTO_UPDATE=true`), accepts any valid responding semver, and always reports `Login has not been checked.` without guided `Authenticate` UI. When missing on macOS arm64, `antigravity-cli:official-install` fetches `darwin_arm64.json`, verifies the archive `sha512` (or explicit `ANTIGRAVITY_INSTALL_ARCHIVE_URL` `sha256` override in offline tests), installs `~/.local/bin/agy` (`mv -n`, never overwriting an existing binary), and never touches shell profile files. Live receipt: `ag-install-1OyQHf` (`1.5.28` installed) via `agy-compat-4NQlcH` (retaining earlier `ag-install-E9Ftla`).
- **A43 Codex-style CLI updates & active-work reservation (`src/services/antigravityUpdates.ts`, `CliUpdateService`):** Strips profile secrets/auth homes, verifies standalone Mach-O integrity before passive `--version`, queries `darwin_arm64.json`, enables Codex-style in-place `[pin.path, 'update']` (`updateAvailable: isNewerAntigravityVersion(latestVersion, currentVersion)`, `updateSupported: true`, `blocksAutoUpdate: false`, `updateCaution: null`) for user-writable standalone binaries (marking Homebrew `/Caskroom/`/`/Cellar/` or non-writable paths `installMethod: 'unknown'`), strips `AGY_CLI_DISABLE_AUTO_UPDATE` only on the explicit `update` invocation, gates updates on `AntigravityAdapter.hasActiveWork()` (chat, processors, catalog, login check, shutdown), drains runtimes via `BackendRegistry.shutdownAll()` without retry, and verifies post-update Mach-O integrity and updated semver (`>= expectedLatestVersion`). Live receipts: `ag-updates-sFCdix` (`1.5.9 -> 1.5.28` + live ACP `initialize`) via `agy-compat-4NQlcH`, plus live `1.5.28` `chat` + `mcp-search` `agy-compat-HtRvXo`.
- **A41 explicit owned-turn artifacts & native `generate_image` / Nano Banana 3 (`src/services/backends/antigravityArtifacts.ts`, `antigravityImageSubagent.ts`, `antigravityEvents.ts`, `antigravityInteractions.ts`):** Projects completed owned-turn binary `resource.blob`, binary `image` blocks, output/execute tool `file:` `resource_link` URIs, assistant `<!-- FILE_DELIVERY:/abs/path -->` markers (gated on completed output-capable tool work, max 10 markers, `20 MiB` per artifact / `50 MiB` per turn), and trajectory-scoped image generation (`generate_image` and built-in `invoke_subagent` `TypeName: "image-generator"`, projected as `ImageGen`). Because `agy` `1.5.9` delegates image requests to the background `image-generator` subagent (which dynamically invokes Google's Cloud Code `image_generation_model_ids[0]` such as `gemini-nano-banana-3`, checks up to 3 attempts, saves straight into `<HOME>/.gemini/antigravity-cli/brain/<sessionId>/<snake>_<ms>.<ext>`, and wakes the parent via `send_message`), `AntigravityTurn` holds `1.5.9` image-generation turns open until `transcript_full.jsonl` records subagent completion + parent wake-up, appends held-back wake-up text, isolates pre-turn brain baselines, validates `O_NOFOLLOW` + `BigIntStats` + image magic bytes, and snapshots bytes into `ArtifactStore` (`enableDeliveries: false` and `allowImageGeneration: false` on unattended processor turns). Live receipts: `ag-artifacts-Isy57Z` (`agy-compat-BJWsBN`) and 2-turn `1024x1024` text-to-image + reference-PNG edit `ag-imagegen-UaWeEn` (`agy-compat-elOkTA`).
- **A35 visual KB workflows & `gemini-4-hydrogen` (`src/services/backends/antigravityAttachments.ts`, `ingestion.ts`, `pageConversion.ts`, `pptxSlideRender.ts`):** Native pixel-only receipt `ag-images-WJJjfT` certifies `gemini-4-hydrogen` alongside `gemini-3.8-flash` on `1.5.9` (direct attachments remain PNG-only). Omitted OCR/KB models forward `mediaCheck.model?.id`, `ensureAiReadyImage` progressively downscales `.ai.png` siblings within `<= 5 MiB` / `<= 20M px` while preserving original media bytes, and `pptxSlideRender.ts` isolates headless LibreOffice `-env:UserInstallation` profiles. Live visual `.jpg`/`.pdf`/`.docx`/`.pptx` + dedup + digest/glean + dream + real Ollama 768-d PGLite receipt: `ag-kb-Qx0J88` via `agy-compat-HJOzSr`.
- **A30 session history & draft/upload ownership (`sessionsModal.jsx`, `streamStore.js`, mobile attachment/history hooks):** Desktop `SessionsModal` strips `[Uploaded files: ...]` and `FILE_DELIVERY` markers into read-only cards with inline preview and request-generation cancellation, and renders `System` role + `streamError`. Both clients preserve mid-flight drafts/uploads on send rollback and retain drafts + completed uploads across session reset (and mobile conversation switches, aborting in-flight XHRs); mobile `ReadOnlySessionScreen` omits `Pin` and forwards `cliProfiles`/`cliProfileId`. Live Desktop + Mobile browser receipt: `ag-ui-Kz9lWC` via `agy-compat-26mLJn`.

### PNG image input and OCR (A40)

Native pixel fidelity is verified only for `gemini-3.8-flash` and `gemini-4-hydrogen` on reviewed1.5.9
macOSarm64. Initialization must explicitly advertise image support; model catalog
projection never infers image eligibility for other native models. Dedicated
`antigravityAttachments.ts` builds literal ACP image/png/base64 blocks from trusted
server paths, not prose/URLs/client MIME hints. Chat uses its conversation upload
root; processors use explicit server-owned file parents, which is not independent
proof of application ownership. Images must be valid decoded PNG regularfiles,
without root/descendant symlinks, stable inode/device/size/mtime/ctime across bounded
O_NOFOLLOW reads, maximum4images/5MiBeach/10MiBtotal/20million pixels each.

HTTP chat validates filename references and bytes before message persistence;
adapter also checks direct callers before native discovery. OCR reuses the chat
upload-root byte boundary before discovery, not broader processor-path authority.
Processor preparation belongs inside its existing overall deadline and is repeated
as model/native image confirmation before dispatch, not a second filesystem read.
HTTP chat/OCR retains server-only byte snapshots from admission; direct adapter
calls snapshot before discovery, and sequential processors reuse those bytes.
Same-name uploads/file replacement after admission cannot substitute new pixels.
Preparation checks cancellation between reads/decodes/images; processors race
preparation against the run signal and never dispatch cancelled pending work.
An already-running filesystem/decode operation cannot be forcibly interrupted.
Cancellation
still checks after preparation and cleanup; no automatic retry or strict Memory
enablement. KB selects `oneShotImageFormat:'png'` for prepared siblings while
preserving original bytes. Actual application/browser OCR remains independent of
the native primitive; PDF/audio/video/additional direct formats and artifacts stay
gated. No normal service/settings or account mutation is authorized.

The native application receipt verifies PNG chat, invocation-only OCR and standalone
KB image conversion. Desktop/mobile browser acceptance is a separate selected
`media` scope in `probe-antigravity-ui.ts`: six actual uploads, two native OCR
requests, six messages, four pixel-only image answers, two supported questions and
six live terminals. OCR acknowledgements may be delayed to verify newer draft
preservation; cached insertion must not issue another OCR request. Filename-only
attachment references persist through queue reload and automatic drain. Pending
questions intentionally block composer queue admission; the fixture uses the queue
API and must report `composerQueueAdmissionCertified:false`. Successful reports
require both clients' complete outcomes, exact attempt counts and checked native,
server and private-PM2 cleanup. Prepared scenarios and deterministic report tests
alone do not certify native browser acceptance or physical devices.
Native receipt `ag-ui-CzXS5L` passes that exact eight-inference desktop/mobile-view
scope, including OCR/cache/newer drafts, retained model/effort, immediate and queued
pixel-only replies, exact question completion, reload and checked cleanup. Synthetic
conversations use manually distinct titles through the existing rename route so
first-message naming cannot make mobile navigation ambiguous. Earlier failed
receipts remain failed; other media, visual Office/PDF ingestion and physical-device
acceptance are separate. Desktop API now preserves explicit OCR model/effort.
The final settled-source receipt `ag-ui-KDZkz3` repeats the same complete scope
after the last stale-error/archive-state OCR guards, final full Jest and both
client rebuilds. Neither receipt certifies new media types or physical devices.

### Strict zero-tool research (A38; G11 unproved)

A38 research is isolated in `scripts/probe-antigravity-restricted.ts`, not a new
production transport or processor role. The native1.5.9 custom-agent tools[]
candidate still advertises60startup tools and fires the working workspace hook;
the attempted custom Gemini endpoint does not reach the bounded local request
recorder. Missing outgoing requests are not empty-schema evidence. Native ERROR
with exit0 is not successful inference. G11 remains unproved and A39 restricted
Memory deferred; `restrictedText:false`/explicit allowTools:true behavior remains.
See [the A38 report](research/antigravity-restricted-processors.md). Local fixed
responses, when reachable, prove synthetic transport only; this attempt used no
account credentials and denied non-loopback traffic. Full control/inference/
cancel/fresh requirements remain independent and unverified.

### Workspace Routines (A37)

Routines use the existing tool-enabled `runOneShot` path with the manifest's
explicit profile/model/effort, workspace cwd and minute-clamped deadline. No
Routine-specific native session, capability flag, transcript replay or alternate
harness is introduced. The service retains its starting/running reservation
until the adapter settles after native cleanup, then persists success or failure.
Native execution failure does not write completed final output or deliver the
failed run's `notify.md`; directly written partial output and persistent state
are not rolled back. There is no new Routine Stop endpoint. Cleanup failure
retains Antigravity's global native admission barrier.

A37 acceptance is separate from processor/KB/Context evidence.
Every compatibility execution route must use the fixture's injected notifier,
not the main router's default Telegram service. Native proposal authoring reads
the private installed authoring contract and leaves the proposal uninstalled;
fixture-owned production routes perform installation and schedule changes only
inside disposable data. No normal user Routine or schedule is changed. Native
acceptance requires actual proposal/manual/scheduled file and state receipts,
the real one-minute timeout, observed drain and explicit fresh execution; a
shorter processor timeout or a fired deterministic timer is not that evidence.
The no-notify boundary covers failed native execution/cleanup. Existing generic
post-success persistence or retention errors can still record a failed Routine
after notification delivery; A37 does not add transactional outreach or rollback.

Native `ag-routine-FqTt1k` passes four processor calls/five prompts/six sessions
including an inference-free catalog and HTTP/WS proposal. Actual native tools read
the authoring contract and write proposed files; production validation/install
routes then admit manual/scheduled execution. Native runs persist output/tmp/final/
history and cursor counts1/2, support read-only explorer and retention, and deliver
only to the injected stub. The real60-second manifest deadline interrupts one
fixed foreground command using native WaitMsBeforeAsync120000; no invented Cwd
field or command_status is used. A revalidated live/bin/sleep identity is observed
within the final deadline second. Failed partial output/notify.md remains without
final.md, delivery, cursor change, retry or finishedmarker. The original run and
observed processes drain before an explicit fresh Routine reaches count3. Disabled
reads/schedules stay passive and preserve data. Checked fixture cleanup removes
successful private app data only afterward. Unknown schemas stay denied; native
write_file may omit Overwrite only for a new fixture destination, never existing
state. This scoped evidence does not certify browser Routine interactions, actual
outreach, strict Memory/media, account isolation, public policy or other platforms.

### Workspace Context (A36)

The approved Context slice uses actual `WorkspaceContextService`/scheduler and
the production Antigravity tool-enabled processor owner. Deterministic transport
tests cover source planning, selected profiles/model/effort, markdown and reports,
eligible Memory action validation, cancellation/cleanup retention, zero sources,
cadence, disabled passivity and retention. A native probe must validate actual
file reads/writes and unchanged prompts/action outputs with existing shared
terminal auth; preparation alone does not certify A36. Context Stop acknowledges
cancellation; await its pending processing promise for native drain. Generic
BackendCleanupError preserves cleanup failures as failed rather than stopped
even after abort. No Memory fallback writes, normal service activation or Routine/
strict-Memory/media capability follows from this slice.
Native receipt ag-context-sC6J8X passes6prompt Context-service scope using explicit
Gemini/high: disabled/zero-source passivity, actual session/upload reads and context
markdown writes, accepted active Memory folding/service-owned deletion with silent
update, inactive retention, native Memory/reference reads, exact references/assets,
retention, controlled scheduler scan/maintenance, Stop ack plus pending-run drain/
observed absence/inbox retention and fresh maintenance. The native profile override
is confirmed at high; deterministic24cases separately cover low-to-high overrides.
No executing-tool interruption or complete browser/platform/strict Memory evidence
is inferred. Earlier decoder/capacity/fixture-scope/native cleanup failures remain
failed, not converted to passes from a later fresh fixture.
Actual native new-file write_file completion can emit a diff with path/newText
and no oldText member. The event decoder accepts that observed creation shape
as a bounded tool outcome only, retaining null/string oldText support and
rejecting malformed explicitly supplied oldText values. This never creates an
artifact or fetches a resource. Context's native fixture restricts writes to
synthetic context Markdown, leaving Memory consumption to the service.
The exact native high-traffic/UNAVAILABLE503 no-capacity text result is rejected
in the private processor owner even with end_turn rather than successful Context
output. Unknown arbitrary prose remains subject to workflow validation. No retry,
provider fallback or session replay follows. Native fixture model/effort overrides
remain explicit and are confirmed by runtime.configure before prompt dispatch;
nondefault catalog metadata alone does not establish model-local effort support.

### Actual KB text workflows (A35 text slice)

The approved next slice tests actual ingestion/digestion/gleaning/dreaming and
re-dreaming through the registered Antigravity adapter and isolated SQLite/PGLite
storage. Native text-only Office/PDF conversion uses actual local Pandoc and
LibreOffice with no image/OCR inference, and local Ollama supplies actual vectors.
No per-harness source format/migration or profile fallback is introduced. The
shared glean prompt now emits exact NO_ADDITIONAL_ENTRIES for a legitimate
zero-addition pass; nonempty garbage is not a valid glean. Antigravity continues
to reject wholly empty processor results. No-retry synthesis phases reject empty
operations before clearing pending entries; other phase emptiness/partial-valid
operation warnings preserve existing generic behavior. Dream Stop stays
cooperative between phases/batches; active native cancellation is separate owned
adapter shutdown, not a new immediate per-KB-stop API. Media/OCR, A36/A37 and
strict zero-tool Memory stay independent. Actual native7calls/8prompts text
receipt `ag-kb-pFtdw5` passes conversions/reuse, sequential glean, native file
reads, persisted topics/memberships/rebuild, actual vectors, native KB searches,
token revocationHTTP401, failed interrupted digest/noentries/noreplay and fresh
response with verified cleanup. This cancellation happens after prompt dispatch,
not evidence of an executing-tool interruption. Native PDF backup raster is a
local conversion artifact and does not establish native image/OCR support.

### Tool-enabled processors (A33/A34)

`antigravityShots.ts` owns ephemeral processor jobs independently of durable chat
turns while reusing the same native session pool/cleanup boundary. One-shot and
sequential adapter calls require explicit `allowTools:true` and CLI profile;
restricted/default calls and attachments reject before native preparation. One
session receives each original sequential prompt exactly once; no inherited
transcript replay, chat saved ID or active-turn reattachment is used. A single
deadline covers runtime resolution/startup/preparation/configuration and every
prompt. Abort/shutdown closes early/late owners and awaits reset/drain. Cleanup
failure latches a global processor/native admission barrier, so a new unique job
ID cannot evade it. Reusable shutdown temporarily blocks starts; permanent remains
closed. Native acceptance passes and declares toolEnabled/sequential true while
restrictedText stays false. This is processor foundation acceptance, not full
KB/Context/Routine workflow certification.

`antigravityProcessorTurn.ts` is the dedicated unattended ACP policy. Native mode
remains confirmed `default`, not an invented bypass setting. The caller's explicit
tool authorization permits exact one-time command and known configured Cockpit
MCP grants through the existing schema validator after reply ownership is claimed;
normal chat still requires human rendered decisions. Unsupported questions/plans/
permission wrappers retire and fail, never invent a user answer. Failed or
incomplete tool outcomes and empty final results reject even with end_turn;
application-specific semantic/JSON validation remains in owning services. No
automatic inference retry, restricted Memory or additional media/workflow parity
is implied by the processor implementation.
Native run_command may report status completed with a nonzero structured
`rawOutput.exit_code`; processor command completion requires a safe integer zero,
not status alone or a parsed prose claim. Missing/malformed/nonzero code fails.
Permission snapshots retain JSON-native identity/input values and are compared
again immediately before grant commitment, not merely at receipt. Raw tool
statuses must be exact strings, native current_mode_update stays default and
contradictory/duplicate/late tool lifecycle rejects.

The approved local lifecycle contract matches the registered POSIX integration
model: continuous tracked-process ownership and bounded awaited cleanup, not a
kernel sandbox guaranteeing every detached unseen child. Antigravity retains its
stricter microsecond/bothUID/audit-token signal checks, rejects ambiguous markers,
enumeration/observation/signal/survivor failures and latches cleanup barriers.
The markerless escape regression remains a known limitation. No group/marker-only
adoption, no-fork or VM requirement is introduced; no compatibility pass closes
the universal containment question. Google public application eligibility stays
uncertain, not a confirmed ACP prohibition. See Proposed ADR-0101.

`resolveAntigravityChatRuntime` is separate from filesystem-only candidate
inspection. It requires darwin/arm64, account or server-configured shared login,
no configDir and no profile HOME/GEMINI/AGY_HOME/AGY_CLI/updater-test overrides.
Default executable is the native `~/.local/bin/agy`; explicit command stays
supported. Only exact reviewed SHA256 is admitted. HOME is shared terminal HOME,
test mode is removed and exact lowercase update-disable forced last. Changed
targets fail pins; automatic update/install/activation are never invoked. The
candidate's `local-reviewed-chat` policy is distinct from generic blocked pins.
No account credentials are read/copied by Cockpit. Native session storage uses
the normal CLI home; session IDs persist through existing application stores.

`antigravityNativeRuntime.ts` revalidates executable and fixed app-root prebuilt
helper before direct literal-argv detached spawn. Fresh scope UUID is child-only.
Ownership is registered before asynchronous initialization; initial root identity
capture is bounded/abort-aware and must precede ACP initialize. Version/protocol
and append capability must match1.5.9/1. Session preparation seals identity and
config synchronously. Guarded idle metadata excludes prose/tools/reverse/unknown
activity and drift; mutation temporarily releases selection expectations only
through native confirmed config responses. `runtime.configure` owns that window.
Activation/deactivation handoffs are synchronous and generation scoped. Cleanup
snapshots lineage before ending the native root. Forced retirement sends individually
identity-checked SIGSTOP parent-first, resnapshots until every live tracked owner
is stopped (including discovered children), then sends checked SIGKILL. A stop
receipt alone is not quiescence; actual stopped metadata is required. The bounded
quiescence failure attempts checked termination but still rejects, retaining the
admission barrier; stopped processes are live, not successful drain. STOP phase
deadlines are checked before/after each helper and after snapshots, not only at
the end of a batch. KILL uses at most four checked calls concurrently and records
all failures without skipping other owners. A failed bounded phase attempts
remaining identities independently, still rejecting; no failed owner authorizes
numeric/group fallback or release. The pipe-close deadline starts after scope
teardown completes or rejects. This prevents
intentional child termination or native PTY closure from waking an executable
parent during normal observed-tree teardown, not arbitrary external SIGCONT or
unseen escape containment. Cleanup awaits scope drain and actual child/pipe close
(five-second bound), propagating failures. App startup never invokes a compiler.

Development builds explicitly prepare `native/` with
`npm run native:antigravity:build -- --out-dir <absolute-new-repo-native-directory>`.
The generated binary/manifest are ignored repo artifacts. Releases stage the same
verified helper during packaging; no fallback PATH/env/profile helper is used.

`AntigravityAdapter` owns synchronous turn reservations, unique session leases,
independent drains and idle eviction. Fingerprints hash current instructions/MCP
including tokens/endpoints and saved session identity without logging values.
Safe changes close old owner before replacement; history-free resume reuses saved
ID and never resends the prior prompt or creates a replacement from ambiguous
resume failure. It emits existing external_session/backend_runtime frames. Named
model effort persists without static catalog normalization; native config validates
support and reapplies explicit selection after resume.

`antigravityTurn.ts` submits one native text prompt with no fixed response deadline
and a one-hour inactivity limit; human decisions suspend inactivity. Generation
decoder produces text/thinking/tool outcomes, turn-local usage and one terminal.
Synchronous result sealing rejects late work and unresolved decisions. All failed
or cancelled turns close native owner before terminal delivery; buffered result/
usage are suppressed if Stop precedes delivery. Pending-tool failure outcomes are
retained after decoder retirement. Unknown interactions retire owner, not silent
continuation after denial. Explicit rendered IDs/generation and retained reply
handles own inputs. Shared human UI never automatically approves native work.
Only current app-owned MCP tool names are admitted; wrappers/aliases remain gated
pending actual configured tool evidence. Titles do not confer source authority.

Stop marks current owner cancelled synchronously, publishes a shared
`runtimeAbortDrain` before callbacks/awaits and waits for native reset before HTTP
finalization. Duplicate HTTP Stop awaits the same transaction. Cleanup rejection
returns HTTP 500, one transport-error terminal and durable error history rather
than ordinary cancellation. An explicit next turn can wait
behind aborted owner but healthy overlap rejects; stale resolver/consumer cannot
reset a replacement. Reset/archive/delete/worktree mutations await hooks; failed
cleanup leaves session/history/checkout state unchanged and blocks new native work.
Permanent shutdown blocks starts; reusable shutdown permits later explicit starts
after successful draining. Fallback title/summary use no processor inference.

Profile implementation and automatic default eligibility are distinct. Existing
Antigravity identities/explicit defaults survive, but passive normalization never
promotes Antigravity. Only explicit toolEnabled/sequential processor roles are
available; restrictedText/media remain false. Settings exposes
self-configured terminal-login use and explicit Check login (one quota-consuming
fresh nonce request) while guided Authenticate stays unsupported. Catalog reads
create no inference and are not authentication proof; failed native discovery
never supplies invented/stale models from another profile. Desktop/mobile preserve
missing native model IDs and explicit effort through failed/pending catalogs,
requiring explicit changes instead of silent fallback. Attachments are rejected
before user-message persistence/MCP issuance; no media flag infers transport.

Native in-process HTTP/WS probe uses the actual adapter with isolated synthetic
data/workspace and real saved auth. Initial base pass verifies exact text, persisted
native ID/cold resume and exact rendered command file-read/write. Stop follow-ups
exposed HTTP finalizer preceding drain and later config-guard handoff mismatch.
Sequential KILL still allowed shell continuation; the checked quiescence correction
passes the native five-attempt Stop/marker-absence/fresh-turn scope. Actual app
Memory lexical/KB keyword MCP search (`ANTIGRAVITY_MCP_SCOPE=search`) and governed
MCP lifecycle (`ANTIGRAVITY_MCP_SCOPE=governed`, `ag-mcp-gov-EmIeOy`) pass
independently: governed `memory_note` (through a separate `restrictedText` Memory
processor; Antigravity strict zero-tool Memory remains false) + `kb_ingest`, settled
permission `409`, workspace-disabled `403` on both Memory and KB MCP routers,
router shutdown `401` + multi-port restart token/endpoint rotation, cold-resume
refresh of `<cwd>/AGENTS.md` (`antigravityAgentsDigest`) and `systemPrompt.append`,
and Memory+KB `401` revocation across reset, archive, delete and workspace archive.
Semantic embeddings and Antigravity strict Memory remain uncertified.
A44 full-root migration (`src/services/antigravityMigration.ts` +
`DataMigrationService`) emits `ANTIGRAVITY_MIGRATION_WARNING` for Antigravity
profiles, excludes reserved Antigravity `mkdtemp` scratch folders on export and
rejects them on import (including empty directories and manifest-only entries),
preserves exact `REPLACE`/checksum/backup semantics and explicit/unset profile,
processor, conversation, queue, PNG upload and usage-ledger records without
auto-promoting Antigravity defaults, and runs passive post-import checks (shared-auth
profile rules without env-value disclosure, reviewed 1.5.9 macOS arm64 binary SHA-256
and packaged process helper manifest) without executing imported commands or claiming
authentication.
Corrections retain failed receipts rather than relabeling them. Final source
full regression and browser evidence are recorded in the tracker. The final
production-source collection passes 271 suites/4,685 tests with 72 opt-in tests
skipped. Rebuilt assets pass the selected native desktop/mobile-view text,
profile/model/effort, history/reload and private-PM2 cleanup scope. Subsequent
selected decisions/lifecycle/usage scopes pass exact command/single-select
ownership, queue/Stop/reconnect/Resume and usage/restart. Full background workflows,
richer forms/plans and physical mobile certification remain independent.

Deferred browser scopes extend that same runner behind explicit
`ANTIGRAVITY_UI_SCOPE=decisions|lifecycle|usage`; `text` stays the default. Each
scope uses isolated application data/private PM2, the exact native pins and
shared saved login, bounded attempt/deadline policy and checked teardown. Raw
failures stay private; sanitized reports contain only predefined outcomes/counts.
Preparing a scenario does not certify its native run; tracker receipts own status.
These browser scopes do not enable new processor/media/goal/plan/steering roles;
tool-enabled processor acceptance is recorded independently above.
Message budgets and exact prompt/profile/model/effort are validated before browser
dispatch; first unexpected native activity Stops the owned fixture and awaits
drain. Selected usage checks accumulated browser snapshots against saved session
deltas/ledger, never sums accumulated frames as native per-turn contributions.
Desktop chip totals and actual nonzero native cache contribution are asserted.
Mobile Stop closes its socket before HTTP abort; require awaited HTTP/history/
process absence and a fresh explicit-turn terminal rather than a closed-socket done.

Desktop fixed-choice question/permission buttons pass the rendered decision ID
to the stream store as well as conversation and label, matching free-text reply
ownership. A stale option handler must not answer a newer native decision.
Both clients suppress unsupported Antigravity plan-approval cards even if stale
history supplies one; no Approve/Reject/revision controls imply plan capability.
Antigravity usage has its own desktop chip/card and mobile detailed four-counter
presentation: input plus output plus cache read plus cache write, no second
thought-token addition. Context occupancy remains separate, unavailable prices
are explicitly n/a and Settings mixed totals retain unpriced-usage provenance.

See [the tracker](design/antigravity-implementation-plan.md),
[research](research/antigravity-acp-evaluation.md), and
[Proposed ADR-0101](adr/0101-integrate-antigravity-through-a-gated-native-acp-boundary.md).

## Identity, persistence and availability

The canonical server `CliHarness` and browser-safe `CliProfile.harness` unions
recognize `antigravity`, displayed as Google Antigravity. Its physical executable
label is `agy`. This identity does not imply that an executable is installed,
an account is authenticated or its usage is eligible under the vendor's terms.

Profiles retain existing `id`, `name`, `authMode`, `command`, `configDir`, `env`,
timestamps and disabled fields according to normal profile normalization. Legacy
`vendor` input migrates to `harness`. Claude protocol/provider fields are not
retained on an Antigravity profile. There is no Antigravity-specific credential,
provider or auth configuration yet; native method semantics must be established
before adding one. Existing environment metadata is not an isolation guarantee.

Browser-safe `isCliProfileRuntimeImplemented({harness})` includes Antigravity.
It is a static implementation gate, not a filesystem/auth probe.
`isCliProfileAutomaticDefaultEligible` separately excludes Antigravity from
automatic promotion. `hasRequiredCliProfileConfig` requires shared-login
account/server-configured mode, no configDir and no managed auth/runtime env
overrides; completeness still does not prove installation or authentication.

Settings keeps Antigravity profiles and explicit Memory/KB/Context selections.
The opt-in local harness never becomes the automatic first default or a generated
legacy default. An explicitly saved enabled Antigravity default is retained,
including model/effort, and cannot silently switch to another harness. Existing
default and disabled-profile rules remain unchanged for other harnesses.

Runtime resolution accepts an enabled, complete Antigravity profile. The local
runtime then passively checks the reviewed binary/platform/helper before message
persistence or MCP credential issuance; failures do not start another adapter.
Session reset requires explicit replacement when the saved Antigravity profile
is disabled, deleted or incomplete, including backend-only saved conversations
without a resolvable profile. No sole/default alternative silently receives the
discussion. Import preserves saved identities; restored configuration files do
not prove login and imported commands are not executed during passive checks.

`checkBackendRoleEligibility` allows chat and supported question replies only.
Processor eligibility rejects unsupported roles, even with fabricated metadata.
Antigravity is excluded from implicit absent-`oneShot` legacy eligibility and
declares only toolEnabled/sequential true. Explicit processor admission still
requires actual metadata support; restrictedText is denied even with fabricated
metadata. Chat registration alone never enabled strict Memory/background work.

The workspace instruction compatibility source maps to existing `AGENTS.md`, as
documented upstream. Synthetic native tests verify scratch AGENTS refresh and
native append refresh; broader include/priority/truncation and managed Context
workflows remain separate acceptance scopes.

## Explicit login check and passive administration

`CliProfileAuthService.checkProfile` delegates to the owned
`checkAntigravityProfile` nonce inference. Only an explicit Check login starts
this quota-consuming check, using shared terminal credentials and synthetic cwd.
It returns sanitized status, never native prose/credentials, and awaits cleanup.
`antigravityReadiness.ts` owns the disposable check and reuses its validated native
catalog for `modelsAvailable`/`modelCount`; the HTTP test route never starts a
second Antigravity metadata runtime. Only exact verified RPC code `-32000` and
message `Authentication required` establish `authenticated:false`. An exact fresh
nonce establishes `true` only after checked cleanup; other failures retain `null`.
The additive browser-safe `antigravity.reason` distinguishes local executable,
reviewed-build/platform, profile, helper and configuration failures from unknown
requests, failed verification, cancellation and cleanup. It never guesses network,
quota or model-access causes from native prose. Typed local reasons survive guarded
startup/configuration/result-handler wrappers, but native messages/data do not.
Cleanup rejection stays rejected internally, retains scratch evidence and latches
auth-service admission; browser results use fixed cleanup guidance.
The application wires auth checks, `AntigravitySessions`, `AntigravityShots` and
`AntigravityAdapter` to a single shared `AntigravityAdmission` (`BackendCleanupError`)
failed-drain authority. Unproved cleanup in any owner — Check login, catalog discovery,
active Stop, non-aborted turn close, session reset, processor execution, idle eviction
or spontaneous cached `client.closed` rejection — latches `AntigravityAdmission` across
every other conversation, catalog request, processor job and Check login, and causes
`adapter.shutdown()` to reject. Clean idle closes evict dead cached session entries
without latching failure. Active-turn `onSessionReset` and `shutdown` share `cancelOwner`
with Stop so `turn.abort()` suppresses buffered `result`/`usage` frames and holds
terminal `done` until native ownership drains. Reusable `shutdown()` blocks new catalog
and processor starts while draining (and awaits active catalog resets), reopening cleanly
only when neither permanent shutdown nor failed cleanup latched. HTTP chat preflight
(`POST /conversations/:id/message`) checks `assertSendAdmission()` and returns `503`
without `Retry-After` before persisting a user message or minting Memory/KB MCP tokens
when admission is closed; OCR (`POST /conversations/:id/attachments/ocr`) catches
metadata discovery rejections as `502`. In-flight `checkAntigravityProfile` rechecks
shared admission after scratch/runtime resolution and returns sanitized `cleanup-failed`
readiness without spawning `agy` or leaving scratch directories when another owner failed.
Ordinary scratch creation/removal failures keep
authentication unknown without claiming unproved native cleanup. Deliberate close
is claimed synchronously and checked by identity so late guarded retirement cannot
be accepted merely because its process drain succeeded.
Auth service shutdown aborts and drains checks; failed cleanup remains a failure.
Profile auth-default preparation leaves Antigravity unchanged, without configDir
scaffolding. Guided Authenticate rejects with terminal-login guidance. Catalog
discovery alone proves neither authentication nor enabled-model access.

Metadata accepts an optional validated opaque model query. A new disposable
session uses `runtime.configure({model})` without prompting and returns recognized
efforts only for that configured model. `session.defaults.model` remains the native
default marker, not the queried model. Catalog cleanup failure blocks subsequent
catalog, chat and processor work rather than escaping through a fresh catalog ID.

CLI Update label/command maps recognize Antigravity for exhaustive typing, but
its target-admission guard deliberately excludes it. Saved profiles/defaults do
not trigger passive version probes, updater execution, or the generic Kiro
fallback. Install Doctor/Welcome add no action. No native settings or credentials
are edited. An exact native background-update control is statically verified for
the retained 1.5.9 macOS arm64 build; runtime acceptance is still pending.

## Profile selection and unavailable saved choices

Settings includes the Antigravity Harness option with shared-terminal-login
guidance and Check login, but no guided Authenticate/install/update controls.
Desktop composer permits configured enabled profiles and requests only their
owned catalog. Pending/failed/empty/mismatched catalogs retain saved model/effort
without inventing defaults. Unavailable saved profiles remain visible rather
than becoming a different provider; unsupported controls remain absent.
Metadata requests/cache entries are profile/model scoped with revision, generation
and request ownership. Settings keeps baseline model lists separate from selected-
model effort entries, including three different KB models under one profile.
Omitted Antigravity effort stays omitted so the native model owns its default.
Explicitly clearing a previously saved effort sends `null` on immediate and queued
chat requests; optimistic/persisted clients remove the override. Untouched omission
does not clear an existing value server-side. Model default dictionaries use own
entries even for native IDs such as `constructor` or `__proto__`.
Failed or validation-rejected saves cannot start Check login against stale persisted
settings. Same-ID profile edits retire readiness and late check completions; timestamp-
only save normalization does not constitute a configuration edit.

### A18/A19/A28 scoped acceptance (2026-11-19)

`/private/tmp/ag-ui-2g5uSD/compatibility-report.json` passes production Settings
discovery, one actual Check login/fresh inference with exactly one observed native
check runtime, and desktop/mobile-view selected-model catalogs, saved unavailable
choices, reload and held-response ownership. There are zero chat/OCR sends and
checked server/observed-native/private-PM2 cleanup. Four native models were offered;
default `gemini-3.8-flash` had low/medium/high efforts, while the selected nondefault
Claude model had no recognized efforts. Clients omit invented choices and expose
the default model's own efforts only after explicit selection. Discovery does not
certify inference access to other models.

Earlier fresh private fixtures `ag-ui-AY30KN` and `ag-ui-lxYthK` failed an invalid
probe assumption that a nondefault model must have effort controls. `ag-ui-1wTDg9`
failed the overly restrictive probe guard on the application's non-inference unread
PATCH; `ag-ui-SwdCGC` exposed a missing synthetic conversation for the mobile race.
Each retained report records one original check inference, no chat/OCR sends and
proved cleanup; none was relabeled or replayed. Only probe mechanics changed after
the frozen full production-source collection.

Full Jest/coverage passes 296 suites/5,326 tests with seven opt-in suites/72 cases
skipped: 90.23% statements/lines, 81.44% branches, 94.56% functions. Server/web/mobile
typechecks, zero-warning lint, maintainability, API drift and both client builds pass.
Desktop output measures 940.4 KiB JS/202.6 KiB CSS within 940.5/230 KiB ceilings;
Settings measures 90.6 KiB within 90.7 KiB. No normal app service/settings/Routine
activation, credentials, branch, commit, PR or release changed. Physical devices,
other platforms, model-entitlement/network/quota signatures, account isolation and
unobserved escaped-child containment remain uncertified.

Mobile Run Selection permits configured enabled Antigravity profiles with
generation-owned, cancellation-safe metadata requests. It retains saved
model/effort through unavailable discovery. A backend-only unavailable saved
conversation does not inherit another global profile as an implicit replacement.
Run Settings retains unavailable choices and exposes replacements only for
explicit selection. Goals, provider-specific modes, media and processors stay
independently disabled; PWA metadata is unchanged.
The retained profile cannot be mistaken for deletion: Reset never automatically
chooses another provider, even when only one alternative exists. Desktop Reset
uses a dedicated replacement choice dialog; mobile requires choosing a replacement
in Run Settings before Reset. Explain that a replacement may summarize previous
discussion. Selection functions cannot admit an excluded profile. Existing
other-harness behavior remains unchanged. No PWA manifest/service-worker/icon or
administration flow is introduced.

General Settings preserves explicit defaults and their model/effort without
automatic Antigravity promotion. Disabled/deleted/incomplete saved profiles keep
their identity and require explicit replacement. Name/enable/delete administration
does not silently destroy retained command/env/config metadata; native local
admission enforces supported shared-login configuration.

## Dedicated transport infrastructure

`src/types/antigravity.ts` contains declaration-only protocol types, re-exported
through `src/types/index.ts`. `antigravityProtocol.ts` owns only communication over
a caller-owned `ChildProcess`; it does not discover/spawn a CLI, authenticate,
create a session, send a model prompt, register an adapter or claim process-tree
containment. It imports no other harness protocol/runtime.

Frames are newline-delimited JSON-RPC 2.0. A streaming UTF-8 decoder preserves
split code points; blank lines and CRLF are accepted. Each complete or pending
frame is bounded at 32 MiB by default. Malformed/truncated/oversized input closes
the client without echoing raw payloads. Envelope validation enforces valid
method/params or exactly one result/error with safe-integer numeric or string IDs.

Outgoing requests use generated numeric IDs and a default bounded deadline;
zero disables that deadline for a higher-level owner.
An optional synchronous result hook executes before resolving a request promise
and before the next same-burst frame dispatch; callers can close their turn event
generation at the exact native response boundary. Hook failure rejects the request
and retires the client with a locally authored error, without replay.
Reverse requests have separate string/number/zero identity ownership. Exactly one subscriber claims a
reverse request and receives a per-request/subscriber reply handle. An answer
staged during its callback is sent only if that callback explicitly claims the
request. Delayed answers require the same live claimant and request generation;
nonclaiming observers, unsubscribed owners and handles from a reused native ID
cannot settle another interaction. Unsubscribe rejects its pending claims.
Unknown requests are rejected, never auto-approved. Duplicate outstanding reverse
IDs fail closed. Remote RPC errors
retain code/data for future classification but do not grant retry authority.

Timeouts, exit, pipe errors, EOF, malformed frames and listener failures retire
the client, reject pending requests and invalidate reverse interactions. No
request is replayed. `close()` returns one awaited cleanup promise; repeated
calls do not duplicate cleanup and cleanup failures remain failures. Diagnostics
expose byte counts rather than raw stderr/login URLs/secret values. Actual native
descendant ownership belongs to the dedicated process scope and runtime owner.
Explicit `endInput()` marks intentional EOF: it ends stdin idempotently without
retiring stdout validation or subscribers on input finish/close. Native exit/EOF,
malformed frames and listener errors still retire normally. Unplanned input
finish/close remains a failure. EOF alone does not certify successful process exit.
During intentional EOF, root exit waits at most two seconds for readable stdout
drain rather than discard buffered/late frames. A partial frame or inherited pipe
that does not drain fails; unexpected root exit outside this path still retires
immediately for descendant cleanup.

## Passive executable preparation

`antigravityRuntime.ts` exports `resolveAntigravityRuntime` and
`verifyAntigravityExecutable`; it imports no child-process API or other harness
runtime. Neither function runs a version/help command, accesses the network,
authenticates, installs, writes native settings or registers an adapter. No
launch authority is implied by these helpers alone. The production local resolver
calls this foundation and applies its separate reviewed-build admission policy.

Resolution requires an enabled Antigravity profile and existing workspace
directory. The explicit command is an absolute filename or a literal PATH name;
relative executable paths are rejected. Default discovery is `agy` (`agy.exe` on
Windows), using only absolute PATH directories, not cwd, configDir, empty entries,
PATHEXT or npm/Node/shell wrappers. The first present PATH candidate wins; an
incompatible candidate fails rather than silently searching for another binary.
Profile and managed environment layers override the base environment, with
case-insensitive Windows keys normalized before discovery. Shared process
environment is the default base; callers can supply an empty/synthetic base.
After all layers, preparation forces `AGY_CLI_DISABLE_AUTO_UPDATE='true'`, the
exact lowercase value statically verified in official 1.5.9. Profile/managed/base
overrides cannot disable it. This control does not block forced/explicit updates
and is not a documented cross-release contract or completed runtime acceptance.

The selected filename resolves to a retained realpath. Inspection requires an
executable regular file, 64 bytes through 1 GiB, and a matching host 64-bit native
header: thin little-endian Mach-O executable, ELF executable/PIE with a nonzero
entry and bounded program-table header, or PE32+ executable
with host x64/arm64 machine and without DLL characteristics. Windows also requires
an `.exe` realpath. These format checks reject scripts and common wrappers; they
do not establish Google provenance, fully validate loader structures, certify
libc compatibility or confer platform support. The caller must deliberately select
trusted executable content. No release allowlist or automatic download exists.

The content SHA-256 is streamed in bounded chunks from one open file. Device,
inode, size, nanosecond modification/change timestamps and mode are compared before
and after hashing and with the retained path to detect concurrent replacement.
`verifyAntigravityExecutable` re-inspects that target; activation symlink changes
do not redirect an existing pin, while changed/disappeared targets fail. This is
not an atomic verify-and-execute guarantee and cannot contain a concurrently
hostile filesystem owner. Future launch ownership must recheck immediately before
execution and establish an appropriate immutable-distribution boundary.

Frozen candidate arguments are literal `acp`, `--stdio`, `--disable-telemetry`,
`--include-default-customizations=false`, as exposed by native 1.5.9 help. They
are not shell text and do not grant zero-tool execution or disable updates. The
fingerprint hashes executable content/identity, argv, cwd, host platform/arch,
sorted effective environment, profile ID/configDir metadata, workspace ID and
instruction context key. Undefined environment entries are excluded. It is an
internal change detector, not a safe-to-publish secret redaction mechanism;
candidate environment/paths must remain private. ConfigDir is metadata only:
no native directory/auth-isolation semantics are inferred or applied.

Every candidate has `launchPolicy:'blocked-unverified-update-policy'`. There is
no start/version helper and no actual launch. This gate is deliberately distinct
from installed-file discovery: native update suppression runtime acceptance is still unverified and
A13 remains partial until it is established. Process ownership/authentication and
chat gates remain separate.

## POSIX process ownership foundation

`antigravityProcess.ts` owns a caller-supplied detached child and its fresh
UUID-v4 marker under `AGENT_COCKPIT_ANTIGRAVITY_SCOPE`. It does not spawn
Antigravity or grant launch authority. Future launch code must generate the token,
force it in the actual child environment and call `watch()` immediately. The
marker only detects ambiguous untracked survivors; it does not authorize orphan
signals or establish environment-entry identity. Windows rejects before any
POSIX inspection/signal; there is no unchecked taskkill or cross-harness import.
This module is not connected to a production adapter yet.

`watch()` uses bounded `/bin/ps` metadata snapshots at 250 ms, including idle
owners. Fields are PID, parent, process group, effective UID, state and start
time, with `LC_ALL=C` and `TZ=UTC` and a minimal inspection environment. Only
current-effective-UID rows grant ownership. Other effective-UID metadata is retained
to reject a previously tracked UID transition, never signaled. Invalid/duplicate identities reject the snapshot rather than
become an empty successful result. PID/start equality roots descendant traversal
in every currently matching remembered identity, not only the live CLI root.
Observed absent/mismatched identities are retired; parent traversal additionally
requires the child's start not precede its parent's start. The original captured
root start is retained independently so a later changed root is not recaptured.
Process-group membership alone never authorizes adoption/signals; a recycled
leaderless group cannot confer ownership. The owner never adopts PID 1 or the
Cockpit process.

`stop()` returns one shared promise, including its rejection, and stops ordinary
polls. It waits for an in-flight metadata poll then takes a distinct bounded
current-user `ps eww` ownership snapshot. Raw command/environment fields are
transient parser input only, never retained, logged or exposed in diagnostics.
Diagnostics expose only the last failed snapshot category (`command`, `invalid`,
`ownership` or null); no payload/error text, command line or environment values.
An exact whitespace-delimited marker match on a live untracked process rejects
cleanup without signaling that process. Prefix/suffix lookalikes do not match.
Combined `ps` command/environment text cannot distinguish an argv token or text
inside another variable value from inherited environment. No marker-based orphan
recovery is claimed; native ownership needs a stronger boundary. Marker removal
and platform-dependent visibility remain unverified gaps.

Each cleanup snapshot rechecks PID/start identity and ancestry before signaling
individual owned PIDs only. TERM repeats
for discovered children, escalates to KILL after two seconds, and polls for at
most one additional second. Zombies are nonexecuting; successful drain requires
no live owned process and the root's observed exit. A live absent root, surviving
owner, tracked effective-UID transition, ambiguous untracked marker, non-ESRCH
signal error, enumeration failure or earlier watch observation
gap rejects cleanup. On failed enumeration it may best-effort KILL only a root
whose `ChildProcess` exit state remains live; remembered PID/group signals are not
authorized by failure. Once root replacement/UID invalidation is observed, even
the root-only fallback is forbidden on later enumeration errors. Root-only
fallback never converts failure into success.
Callers must retain their admission barrier after rejection, never auto-retry.

The deterministic POSIX fixtures exercise real local Node descendants, detached
TERM resistance/root crash while an unrelated process survives. A root that exits
before its child's ancestry is captured causes explicit marked-orphan rejection;
the fixture supervisor, not the scope, cleans that child. Additional real fixtures connect the ACP transport to process
drain after root exit or malformed stdout while detached children retain inherited
pipes: the retirement signal is not confused with awaited cleanup completion.
They are not native Antigravity tool, account, updater or
Linux/Windows acceptance. `ps lstart` has second-resolution identity and signal
checks are snapshots, not atomic kernel handles; between-scan escaped/markerless
children, same-second PID reuse and hostile marker spoofing remain risks. A14/G03
stay partial until native containment/Stop tests establish the intended boundary.
The current-user query selects real UID: a descendant changing both real and
effective UID may disappear from this view rather than trigger UID-transition
rejection. That visibility gap is not certified cleanup or a privilege boundary.

## Final local research and consolidated checks

### Optional macOS high-resolution inspector research

`scripts/antigravity-process-inspector.c` is source only, not a packaged executable
or production compiler dependency. Opt-in identity probe compiles with local Xcode
clang into private scratch; callers explicitly prepare/pin that helper before
passing `antigravityMacInspector` to the existing process scope. Missing/unverified
helper never silently falls back to lower-resolution signals.

The native snapshot enumerates both effective-user and real-user PID lists plus
explicitly tracked/marked PIDs. Saturated/misaligned buffers, short/error metadata
and unresolved permission failures reject. Explicit known ESRCH (including independent kill0
ESRCH after a zero metadata result) can establish disappearance; ambiguous failure
cannot. JSONL contains only PID/parent/group, effective+real UID, zombie and exact
start microseconds string. No argv/env/paths/accounts are returned. Node parser
validates field ranges, duplicate PID and exact uint64 decimal identity; arbitrary
native fields are discarded. Libproc APIs are private/changeable interfaces and
require native drift acceptance, not just SDK compilation.

Signal mode accepts only individual positive PID, captured start microseconds,
both current UIDs and TERM/KILL. Two immediate kernel metadata reads must match before
kill. Start/UID mismatch rejects; successful kill is not completed cleanup. This
reduces PID-reuse/UID visibility gaps but is not an atomic kernel process handle
and cannot close between-scan escaped-child containment.

Inspector-backed 250ms watches use metadata only. Cleanup still obtains bounded
private ps marker matches as ambiguity checks, merges them through explicit native
PID lookup, and refuses marked unowned survivors. Native tracked UID transition
retires authority and latches failed cleanup. Root emergency cleanup also uses
the inspector and captured identity; no unchecked process.kill fallback. Signal
promises are awaited and failure preserves rejected shared drain/admission barrier.
Optional injection leaves ordinary POSIX behavior unchanged; Windows unavailable.

`ANTIGRAVITY_IDENTITY_PROBE=1 npx tsx scripts/probe-antigravity-process-identity.ts`
is native macOS fixture evidence, with zero model/auth work. It rejects altered
start and real UID then drains a TERM-resistant fixture through checked SIGKILL;
success flags are set only after all final assertions. Failures keep passed:false.
The fixture has a15-second self-exit deadline so failure before initial identity
capture cannot leave it running indefinitely. Unknown capture does not authorize
fallback signals; any failure remains failed rather than certified cleanup.
Early native metadata/drain attempts failed and remain recorded. Subsequent
fixture passed; this is not a universal reliability claim. Native agy Stop and
root-crash now pass after the strict independent metadata fix below. Production
factory/adapter and G03 remain blocked. Direct tests exercise real/effective/both
UID changes, subsecond replacement, unavailable root identity, checked-signal
failure/no unchecked retry, marker-only rejection and zero-ps watch behavior.

`ANTIGRAVITY_PROCESS_INSPECTOR` is accepted only by saved-auth research. It names a
prebuilt local native helper, passively pinned before native root spawn. It is not
an application setting, public environment contract or auth/isolation override.

#### Exact native EPERM diagnosis and alternate metadata read

During real agy enumeration, a failed libproc read was classified only as
untracked/live, not unrelated/absent. The sysctl state check was metadata-only
and did not grant authority. Saved native errno is captured before kill0 so the
second call cannot misclassify policy. Apple XNU source shows real-UID lists may
include processes with a different effective UID, while PROC_PIDTBSDINFO performs
a same-effective-user check; MAC policy also exists. This explains a possible
denial, not proof of the particular host target or a Hardened Runtime restriction.

Only proc_pidinfo zero result with saved errno EPERM may consult independent
read-only sysctl CTL_KERN/KERN_PROC/KERN_PROC_PID. Require successful exact-size
kinfo_proc, exact requested PID, nonnegative PPID, positive PGID, recognized
status and positive signed timeval with0<=usec<1e6, checked uint64 conversion.
Project only allowlisted parent/group/UID/start/status fields; never output entire
kinfo_proc (which also carries private command/login/pointer metadata). Empty,
short, oversized, denied or malformed sysctl output stays unknown/failure,
never disappearance. No fallback for EACCES or partial libproc results.

The alternate source supplies the same kernel start/credential metadata; it is
not task-port access, disabling OS protection or a signal-permission override.
Both pre-signal reads may use either source but must match expected PID/start/
both UIDs each time. Native signal EPERM still rejects. Source agreement/native
passes do not make final read-to-kill atomic or close escaped-child containment.

C syscall fault controls compile the actual helper with injected metadata/list/
signal functions; no terminating signal is issued by fault tests. They cover list
saturation/misalignment, live denied vs explicit ESRCH, partial reads, saved errno
clobber, exact EPERM fallback, sysctl size/PID/parent/group/time/status/UID failures,
mixed-source mismatch/second-read failure, stopped/zombie classification and native
kill denial. Exact fixture receipts prove test branches; absent receipts cannot
be replaced by fabricated passing results. Native fixture mismatch/escalation and
real agy Stop/root-crash with this inspector pass in the tested topology. Other
mandatory registration and between-scan ownership gaps remain open.

`scripts/probe-antigravity-updater.ts` implements a credential/model-free dynamic
automatic-trigger positive control on exact1.5.9 macOS arm64. A full copied binary,
private HOME/Gemini/app path, no fresh timestamp and writable executable parent are
used under the anonymous network/keychain/shared-read denial sandbox. A supervised
Python fcntl helper holds the native updater lock until all control roots drain.
Native AUTO_UPDATER_TEST_MODE=true with zero positional args invokes the unforced
trigger but not CLI/model startup. Absent suppression/1/TRUE reaches the active-lock
branch; literal lowercase AGY_CLI_DISABLE_AUTO_UPDATE=true reaches the earlier
disabled branch. Require exact branch markers, not exit zero/nonmutation alone.
Executable and updater state remain unchanged. Helper readiness and cleanup are
bounded; failure keeps report passed:false. This proves the pinned branch, not a
stable vendor contract, package activation prevention or long-lived runtime safety.

Saved-auth research keeps native keyring/Gemini reads shared but passes a relative
app-data path resolving to scratch. Narrow PTY/null device writes are permitted
for real shell tools; shared file writes and repository reads stay denied. Earlier
synthetic Allow attempts failed while native tool data pointed at a denied shared
directory; those are recorded failures, not successful shell evidence. The final
exact printf Allow requires a matching completed native tool with synthetic marker
in actual tool content, not assistant answer. Deny retains failed-tool proof.
Native session_info_update appeared with private app data and is accepted as
metadata only, never answer or tool/usage authority.

`antigravityQuestions.ts` supports one observed elicitation/create form on1.5.9:
mode:form, same session, bounded native tool ID, exact message, object properties
q1 single string with2-10 unique const/title options and q1_other optional string.
It validates allowed keys, exact Other description and no required/extra/multi/URL
schema. Browser answer uses fresh opaque UUID/generation and exact option title;
native const IDs remain private. Native accept content contains only q1:selected
const; custom/freeform is not enabled. Unsupported form declines; cancel retires
ownership and uses elicitation action:cancel, never a permission envelope. Readiness
waits for subscriber claim, repeated/stale/closed answers cannot authorize. Native
single-select answer and explicit decline passed; they do not certify multi/forms
or plan execution. Questions remain separate from command permissions.

The question probe requires one observed ask_question ID shared by form and native
completed tool. The synchronous response hook retires unanswered ownership before
queued answers can execute after terminal. Late work/flood/capture failures retire
the transport. Real-transport premature same-burst terminal regression verifies
there is no late accept. Native plan enter/exit tools hand off between models;
standard ACP plan notifications are not user execution approval. Plan actions and
revision remain unavailable pending a real human decision schema.

Process scope offers sanitized hasObserved/observedProcesses copies for research
barriers, not caller signal authority. Fixture root exits/malformed triggers now
wait for actual successful descendant observation instead of fixed500/600ms sleeps;
finalizers await process teardown. Native containment research approves only one
exact bounded shell trap-TERM/sleep command, requires matching running native tool,
identifies the actual shell/sleep pair inside tracked ancestry, then deliberately
retires the transport or crashes its owned root. Request rejection must match that
retirement cause; saved descendants receive an independent post-drain liveness
check. Stop/root-crash proofs apply only to the observed topology. They do not
close same-second PID reuse, escaped/markerless children, dual-UID visibility,
atomic signal handles or native immediate replacement.

`npm run e2e:antigravity -- --list` launches no process and prints the 31 grouped
catalog entries (`primitive`, `application`, `workflow`, `browser`, `platform`). Native
`ANTIGRAVITY_E2E=1` with repeatable `--probe <id>`, `--group <group>` or `--all`
selects the bounded serial catalog under `scripts/antigravityCompatibility.ts`
(`browser`/`platform` scopes additionally require `ANTIGRAVITY_COMPAT_ASSETS_READY=1`
after frozen-source full Jest and client builds). The runner pins and re-verifies both
the reviewed 1.5.9 `agy` binary and packaged native helper (`resolveAntigravityNativeHelper`),
scrubs inherited `PM2_HOME`/`AUTO_UPDATER_TEST_MODE`/`COCKPIT_CORTEX_MCP_0_*` values,
uses per-probe deadlines covering sequential prompts, waits child close/stdout drain,
supervises observed ancestry via `AntigravityProcessScope` + `antigravityMacInspector`,
and handles SIGINT/TERM without new admission.
Process diagnostics preserve only first acquisition code category/killed/signal/
stdout-byte count; no native argv/environment/error text. A subsequent good scan
must not erase the fact that watch observation failed.
Any failed/unknown inner outcome, timeout, interrupt, pin drift or drain retains the
lock; only successful verified owner cleanup removes it. There is no automatic retry
or stale-lock removal. Report validates fixed scope-specific outcomes across both
legacy `report.json` and registered-adapter `compatibility-report.json` formats and
publishes only allowlisted platform/build/revision/group/pass booleans,
`adapterRegistered:true` and `completeIntegrationCertified:false`; native reports/logs
stay private. Catalog, supervisor signals/failures/drain and scope predicates have
direct tests.

Passing a selected check or group does not certify `--all` or deferred capabilities.
The full 14-probe `primitive` group (`anonymous` through `root-crash`, receipt
`agy-compat-rcjmVy`) and multi-probe registered-adapter scopes (`packaging` +
`mcp-search`, receipt `agy-compat-NDnZiu`) pass end-to-end; `media`/`ui-media`
additionally depend on account catalog availability of `gemini-3.8-flash`. See the
capability audit for independent deferrals and non-macOS platform gates.

## Native command/MCP permission ownership foundation

`antigravityInteractions.ts` owns observed ACP1.5.9 command/MCP permission requests.
It does not register an adapter or enable questions/forms/planning, public setup or
native shell execution. A handled reverse request uses only its transport-issued
`AntigravityReply`; native RPC/tool IDs are never browser answer authority.

For a matching live session/generation with tools explicitly allowed, recognize
session/request_permission with run_command/execute/pending and nonempty
bounded toolCallId/title. The displayed title must exactly match rawInput.CommandLine;
when native args are present, args.CommandLine must match too.
do not approve a misleading summary or truncated command. Exactly two ordinary
options are recognized: allow/Allow/allow_once and deny/Deny/reject_once, with no
extra option fields or permission/tool metadata. Another native version, restricted
scope, foreign/stale owner, another pending request, plan/form/question or unknown
shape is cancelled, never approved. Other reverse methods receive rejection,
not a mismatched permission result shape.

MCP admission is explicit and defaults to empty: the constructor's optional
`mcpToolNames` copies at most 1,000 literal native names into a private set.
Names match `mcp_` plus 1-200 ASCII letters/digits/underscore/hyphen; invalid
admission rejects construction. No prefix-only approval, server-name parsing,
native-title lookup, or caller mutation grants tool authority. Recognized MCP
requests require `kind:'other'`, exact admitted name, `status:'pending'`, literal
`title:'Run '+name`, equal object-shaped args/rawInput, at most 4,000 serialized
input bytes, ordinary Allow/Deny options and only the observed tool fields.
Unknown metadata/fields or mismatched input/title are cancelled without a card.
The MCP card displays the full native name and JSON input, not toolSummary alone.
MCP input is displayed only for that explicit decision; account/env configuration
and native RPC/tool IDs remain private. Terminal/reply/generation rules are shared
with commands, and no production route/adapter instantiates this helper yet.

Each accepted request emits a decisionBound AskUserQuestion card with a fresh
UUID/ordinal decision ID, explicit Allow/Deny options and no freeform input.
Only exact rendered label plus decision ID and matching live generation can
submit a selected native allow/deny option. There are no prose aliases or
allow-always choices. Command raw extras/outputs and native IDs are not projected;
the admitted MCP card intentionally displays only its validated literal input.
The pending slot is cleared before reply or outcome emission so duplicate/reentrant
answers cannot authorize another operation. Lost transport reply authority settles
the card as interrupted and does not retry. Cancel retires the generation,
responds cancelled for a pending request and settles its card once; transport
unsubscribe/close invalidates native reply authority independently.
Answer readiness begins in the microtask after request handling returns and the
subscriber claims its native reply. Synchronous card-emission reentry is rejected;
an unsubscribed owner's staged reply cannot be reported as allowed success.

This class does not own process cancellation. A future Stop orchestrator must
close/drain native runtime before resolving decisions or publishing terminal done;
permission cancellation can allow the native model to continue with failure text,
so it is not process-tree drain or strict zero-tool proof. UI routes/adapters still
do not instantiate this helper. Desktop/mobile already render generic question
cards, but actual client permission acceptance remains a separate gate.

The opt-in saved-auth `ANTIGRAVITY_PERMISSION_PROBE=1` invokes one synthetic
/usr/bin/printf command request and denies through the production helper, never
auto-approving execution. It requires the same observed native run_command/tool
ID and exact synthetic command, one decision and a failed (not completed) native
tool update. Native selected deny and cancelled outcomes are both observed on
1.5.9; denial can finish end_turn without a DENIED assistant chunk, so prose is
not the denial proof. Capture is bounded/private and report contains fixed flags/
field names/observed standard option IDs only. The subscriber remains through
EOF and rejects late turn work. Permission/read/usage flags require independent
native scopes. Exact synthetic Allow tool output, one single-form answer and
observed shell Stop now have research evidence above. Write permissions,
multi/freeform elicitation, finished-plan execution/revision and durable native Stop
remain unverified. A21 is
partial and production registration remains blocked.

## Normal ACP updater observation

`scripts/probe-antigravity-updater-lifecycle.ts` is opt-in
(`ANTIGRAVITY_UPDATER_LIFECYCLE_PROBE=1`) for exact official1.5.9 macOS arm64.
It passively resolves the retained executable, copies/pins it in private scratch,
uses a disposable HOME/workspace and minimal managed env with exact suppression
true, no AUTO_UPDATER_TEST_MODE. Existing sandbox denies outbound connections,
shared-home/repository reads and outside-scratch writes. Optional prebuilt pinned
inspector provides ordinary owned cleanup; no install/download/update/login,
credentials, model prompts, tool requests or production runtime executes.

`antigravityUpdaterLifecycle.ts` owns protocol/state observation. Initialize
requires protocol1/version1.5.9. Six10-second idle windows each assert the
transport stayed live and send only `session/list {cwd}`; exact-32000
`Authentication required` confirms the anonymous scope. Initial plus six
checkpoints compare copied executable pin and private updater state, with another
post-EOF check. The updater directory and separate app-root last_check.timestamp
are observed distinctly. State receipts include missing/present root/mode, sorted
child relative paths/modes/sizes/mtime and bounded content digests; root symlinks,
nonregular entries, depth>8, >1,000 entries or >4 MiB contents reject. Nofollow
bounded descriptor reads check identity/size/time consistency, never turn a denied
read into empty-state success. Receipts remain private and only unchanged booleans
are published. Duration must cover at least60 seconds. Unknown notifications,
reverse/tool activity, transport failure or state mutation fails.

Lifetime notification denial remains installed through intentional stdin EOF,
readable output drain/root exit and awaited process scope teardown. Success needs
normal transport EOF, no forced termination, root code0, final unchanged pins/state
and clean cleanup. Failure reports contain only stage/fixed diagnostics. Catalog
`updater-lifecycle` is distinct from locked automatic-trigger `updater`; the serial
runner validates finite duration/window/check receipts and retains failed/unknown
locks. Interruption during asynchronous report load or cleanup must recheck before
publishing any overall pass; no prompt or native attempt retries.

**Evidence limit:** this is a finite normal-ACP nonmutation observation, not a
suppression-branch or arbitrary-duration acceptance certificate. Static direct-call
inspection of exact1.5.9 indicates recognized ACP dispatch exits before known root
MaybeLaunchCLI; AUTO_UPDATER_TEST_MODE true instead intercepts before dispatch and
calls that trigger, so the earlier locked control does not exercise normal ACP.
Direct-call evidence does not exclude every indirect/worker side effect. Trigger
last_check.timestamp uses15-minute launch throttle and terminal status refresh
uses30-minute ticker; these are not proven ACP recurring schedules. One minute
does not cover either boundary or download/activation. Reports explicitly keep
suppressionBranchReachedVerified/arbitraryDurationVerified/
completeUpdaterAcceptanceCertified false; A13/G02 remain partial, launch policy
and auth/process/registration gates unchanged.

## Kernel identity-checked macOS signaling follow-up

The inspector's terminating signals now use public
`proc_signal_with_audittoken`, never numeric `kill` after metadata checks. Each
signal first acquires a **task-name** send right with `task_name_for_pid` and
reads `TASK_AUDIT_TOKEN` using `task_info`. It deallocates the acquired right even
after a failed token read; invalid/dead ports, denied access, unexpected token
count or release failure reject. BSM accessors validate token PID and both
effective/real UID against the helper's current user; production never constructs
an audit token or reads private proc-info flavors17/18. No task/debug control,
delegate entitlement or protection disabling is requested.

The first token precedes the existing two independent exact PID/start/bothUID
metadata checks (including the bounded exact-EPERM sysctl path). A second token
follows; all token bytes must agree before signaling. Intentional exec or audit/
credential changes during this window therefore reject. `proc_signal_with_audittoken`
returns0 on success or an errno value directly, not kill-style-1/errno. Every
nonzero result fails. ESRCH becomes `gone` only if another independent metadata
inspection confirms absence: a stale pidversion may instead identify a live
same-start process after exec. Token acquisition failure likewise allows `gone`
only on independent explicit absence, never inaccessible metadata. `kill(pid,0)`
remains a nonterminating absence check; no numeric terminating fallback exists.

Native same-user/no-entitlement C fixture verifies TERM/KILL, wrong pidversion
denial, real self-exec with unchanged microsecond start and changed pidversion,
stale pre-exec token ESRCH while worker survives, matched post-exec KILL and
post-reap token ESRCH. Syscall controls cover token read/count/PID/bothUID/port/
release/version/session failures, direct positive errors, stale versus independently
gone targets and zero raw terminating signals. Fixture ownership is retired at
successful waitpid before later assertions; bounded lifetimes and checked cleanup
never reacquire a reaped PID. Native identity, packaged helper and actual agy
observed Stop/root-crash checks pass with this path.

This removes the final unchecked PID-only lookup for this helper's signal path.
It is not an atomic no-exec/no-credential-change-through-delivery guarantee;
kernel normal signal authorization is weaker than the bothUID ownership check,
and finite pidversion wrap, arbitrary PID-reuse forcing and other OS releases
remain unverified. Published XNU12377 source differs from running XNU13432; native
fixtures establish only this tested host behavior. Escaped/unobserved descendant
discovery remains unchanged and G03/production registration stays blocked.
Compile the helper/fixtures with system libbsm; no additional npm dependency,
private ABI or runtime compiler is introduced.

## Restricted no-child feasibility research

`scripts/antigravityForkBoundary.ts` constructs a research-only Seatbelt profile
by appending `(deny process-fork)` to the caller's existing restrictions. It is
not an application option, runtime factory, production sandbox or capability.
`sandbox-exec` is deprecated and its profile operations are not a supported
third-party Apple contract. A no-child gate cannot offer general tool-enabled
chat, shells, stdio MCP or native helper subprocesses.

`test/fixtures/antigravityForkBoundary.c` uses bounded self-exiting processes to
compare ordinary process creation with restricted denial. Native tests cover
fork/reparent/setsid/marker removal/self-exec, vfork+exec, posix_spawn of the same
worker, posix_spawn of /bin/sh and in-place exec followed by fork. Unrestricted
positive controls require real worker output and creation, not only zero exit.
Restricted controls require no worker and explicit EPERM. Both existing marked/
markerless escape fixtures receive their stdin gate under the restriction and
fail at fork, before setsid/reparent/exec. This verifies denied process birth,
not containment of permitted descendants, delegation or kill-on-owner-death.
Fixture alarms bound lifetime; inherited output is awaited before scratch removal.
Deprecated vfork is deliberately included as a test-only denial control, with a
narrow compiler diagnostic exception rather than weakening all warning checks.

The same fixture separately sets soft+hard `RLIMIT_NPROC` to zero in its own
non-root process, verifies both and a denied hard-limit raise, then execs the
control. Public macOS resource limits block all five creation variants; fresh
unlimited parent controls still create workers. No limit is changed in Jest or
Cockpit. This is public-API direct-child prevention evidence, not an Antigravity
launcher: no production helper or actual agy RLIMIT launch is added. Privilege
acquisition, external launchd/XPC/LaunchServices/Mach/UDS delegation, inherited
rights and root-worker lifetime are independent limits. A positive limit based
on current UID count is not a per-tree quota and must not replace zero.

`ANTIGRAVITY_FORK_BOUNDARY_PROBE=1` selects
`scripts/probe-antigravity-fork-boundary.ts` for copied pinned1.5.9 native version
and anonymous initialize/new/list, disposable HOME and existing network/keychain/
shared-read/write research restrictions plus no-fork. Source and copied candidate
must match reviewed hash before any native launch; copy/version/source pins are
rechecked. Existing anonymous owner enforces guarded EOF, root0, no forced
termination and awaited scope/output drain; failures retain a sanitized fixed
category/private native log and never retry. `report.passed` means this anonymous
scope only. CompleteContainment/supportedProductionSandbox/productionLaunch flags
stay false. Final native receipt fork-boundary-ARWCmp/report.json passes zero
prompts/auth and owned EOF/drain. Earlier TLlQMM/bhtInn receipts predate final copy/
shared-owner corrections and are not the final acceptance receipt.

Saved-auth research permits `ANTIGRAVITY_NO_FORK_PROBE=1` only together with fresh
inference scope, never MCP/commands/other probe scopes. It applies no-fork to the
existing private synthetic workspace sandbox and retains normal terminal login;
no credentials are extracted or substituted. Actual saved-vTx2Dc/report.json
failed at session/new before any model prompt. Private native logs explicitly
report `fork/exec /usr/bin/security: operation not permitted` while accessing the
OS credential manager, followed by missing-auth fallback. The native keyring
helper is incompatible with blanket no-child execution in this build. No forced
login/logout, credential copying, plaintext-storage approval, broad child bypass
or inference retry was attempted. There is no authenticated no-fork acceptance.

Research did not identify a documented supported unprivileged macOS boundary
that allows arbitrary subprocesses and guarantees their supervisor lifetime.
App Sandbox inheritance restricts resources, not teardown; launchd cleanup covers
same-group members only; coalitions are private/privileged and terminate is not
hereditary kill. macOS27 descendant Endpoint Security clients remove root/TCC
requirements but still need Apple-approved entitlement, have NOTIFY_FORK rather
than AUTH_FORK, can drop notifications, and provide no verified atomic subtree
drain/owner-death guarantee. No such entitlement/helper is installed or enabled.
Native Antigravity `--sandbox` documents terminal filesystem/network restrictions,
not ACP-wide lifetime; documented unavailable fallback cannot certify containment.
G03 remains blocked for general tool-enabled chat. No static claim substitutes
for matching-host acceptance, and no private setsid/syscall policy is adopted.

## Prebuilt macOS process helper packaging

`scripts/build-antigravity-native.js` (`npm run native:antigravity:build --
--out-dir <new absolute directory>`) is a **build-time** macOS arm64 operation.
It refuses an existing output directory or another host, compiles the actual C
inspector with Xcode clang C11/O2/Wall/Wextra/Werror and macOS13 minimum load
target, then records protocol1, platform/arch, fixed relative binary/source paths,
source digest, binary digest and size in manifest.json. Compiler failure deletes
only the newly created build output; source digest is captured before compilation
and rechecked afterward so concurrent changes cannot describe different source.
The minimum load target is not macOS13
native acceptance; tested metadata behavior remains this host's SDK/OS scope.

`antigravity-native-bundle.js` validates a bounded16 KiB manifest, exact fixed
paths/version/platform, native thin arm64 executable header, 64-byte to1 MiB
binary, executable/non-group/world-writable POSIX mode and matching source/binary
SHA-256. It rejects symlink files/directories, nonregular/oversized source and
changed bytes. `package-release.js --native-helper-dir <absolute bundle>` stages
only native/manifest.json and native/darwin-arm64/antigravity-process-inspector,
then revalidates staged content. Both tar and ZIP contain that optional bundle;
the external release manifest records nativeHelpers and normal per-file hashes.
No arbitrary build-folder files/logs are copied. Without this option existing
package behavior is unchanged; Windows/Linux smoke does not compile a helper.
Source parents must be real directories (not external scripts symlinks); staged
source bytes are independently revalidated before archiving. Opt-in helper
staging requires POSIX archive modes and rejects on Windows; default Windows
packaging remains supported, and Linux publish constructs both archives.

Release preparation adds a macos-15 arm64 helper-build job; upload/download
artifact v7 transfers the bundle to the Linux publish job, which restores0755
before verified staging. Release waits for that job and both existing platform
smokes. No workflow is triggered by these edits. Installer/self-update layout,
macOS symlink activation and app/runtime Node requirements remain unchanged.
The cross-platform archive may contain a dormant macOS helper; no other platform
can select it. Hosted CI execution and signed/notarized distribution remain
unverified; the local native archive/admission/cleanup probe is separate evidence.

`antigravityNativeHelper.ts` exports passive `resolveAntigravityNativeHelper(appRoot)`.
It requires macOS arm64 and absolute caller-owned application root, selects only
the fixed release-local native directory, validates source/manifest/header/digest/
size/mode and captures the normal realpath/content identity pin. No environment,
profile, cwd, PATH or fallback helper override is searched, and no version,
compiler or native process executes. Existing `antigravityMacInspector` rechecks
that pin before each call. Digests establish package consistency, not protection
against a malicious application-root owner replacing source/manifest/binary
together; activation and verify-to-exec races remain explicit limits.

Opt-in `ANTIGRAVITY_PACKAGING_PROBE=1 npx tsx
scripts/probe-antigravity-packaging.ts` compiles a scratch bundle, packages the
actual source/prebuilt clients, extracts the tar, passively admits the exact
helper and drains a TERM-resistant synthetic fixture through checked SIGKILL.
Changing packaged binary bytes then fails passive admission. It uses zero model
prompts and never starts agy; raw package material stays scratch. This closes
local packaging/admission preparation, not production start/escaped-child G03.

Opt-in `ANTIGRAVITY_MACOS_PROBE=1 ANTIGRAVITY_MACOS_ASSETS_READY=1 npx tsx
scripts/probe-antigravity-macos.ts` certifies A45 packaged macOS arm64 production
acceptance against a local release archive built with `--native-helper-dir`,
SHA256SUMS verification, `<install>/releases/<packageRoot>` + `<install>/current`
symlink activation, real `scripts/install-macos.sh` helper functions, a unique
current-user `launchd` LaunchAgent (`com.agent-cockpit.antigravity-probe.<hex>`),
a private `PM2_HOME` inside `/tmp/ag-macos-*`, and shared terminal `HOME`/Keychain
credentials. It verifies passive packaged-helper admission with zero install-time
or startup compilation, fresh service `Check login`, baseline + model-scoped
metadata discovery, Desktop `/v2/` chat with rendered command `Allow` + file write
+ usage + pinned `agy` observation, private `pm2 restart` old-process drain +
cold `session/resume` recall without replay, Desktop `Stop agent` live-command
drain via the packaged `antigravityMacInspector` + post-Stop recovery, and
complete LaunchAgent/private-PM2/disposable-install removal without touching
`com.agent-cockpit.server` or `~/.local/bin/agy`. Explicit kickstart does not
certify a new user-login event; public GitHub Release download, private Node
bootstrap, macOS x64, Ubuntu/Windows (A46/A47), two-account isolation and
escaped-child containment remain separate.

Native escape regression holds the inspector's root-only snapshot while a C
fixture forks, setsid/reparents and execs before ancestry delivery. The marked
fixture uses its own executable to preserve independently checked ps marker
visibility; cleanup must reject the unowned marker without killing it. The
markerless fixture self-execs after removing the scope variable. Both workers
acknowledge readiness only after exec following reparent; inherited output pipes
and bounded self-exit are awaited even if inspector capture/signal fails. Observed-only
drain can report success while that orphan survives: the test intentionally
records this unsupported boundary and independently drains it by captured
fixture identity. It never makes marker/group signal authority or enables launch.
Published XNU source indicates parent unique IDs can survive reparenting but be
rewritten on exec; unseen/reaped intermediate lineage is still missing. kqueue
NOTE_TRACK/CHILD is unsupported and NOTE_FORK gives no child PID/count. These
source findings are not host-matching universal containment. G03 stays open.

## Native session continuity foundation

`antigravityContinuity.ts` exports `openAntigravitySession(client, {version, cwd,
savedSessionId?, mcpServers?, instructionAppend?})`. It owns preparation only on an already caller-owned ACP
transport; it does not spawn, register an adapter or persist a conversation.
Version must be exactly `1.5.9`, cwd absolute, and any saved ID a nonempty string
of at most 500 characters without control characters. Invalid preflight sends
nothing. With no ID it sends exactly one `session/new`; with an ID exactly one
`session/resume`. Both carry cwd and current explicit MCP (default `[]`), with
optional native instruction append. Native MCP continuity acceptance remains
blocked; see the preparation follow-up below. It never uses `session/load` or automatically creates a
replacement after an error, including a missing-looking error.

Preparation accepts at most 1,000 commands/config/usage/session-info metadata
updates belonging to one session. A new owner's first metadata binds its ID.
Historical user/assistant/thinking/tools, unknown notifications, foreign sessions
and reverse requests retire the transport. The synchronous RPC result hook
validates the returned session ID (same saved ID for resume), native select
catalog/model availability and permission `mode:'default'` before a following
same-burst frame can dispatch. Configuration-update catalogs must also validate
default permission mode and match confirmed selections after the result; drift
cannot leave a stale successful preparation state. Captured defaults are frozen and exclude `_meta`,
legacy model/mode projection and account data. Preparation failures await close
and use local error text; cleanup rejection remains a cleanup failure. No prompt,
retry, login or recovery is sent. After return, normal turn/lifetime owners must
keep session metadata and late-activity validation installed.
`guardAntigravitySessionPreparation` retains metadata-only ownership across
asynchronous configuration (rejecting historical text/tools before submission),
then is synchronously replaced by the new turn observer without an await. During
deliberate configuration it validates safe catalogs/default mode; after selection
confirmation and throughout the probe's turn/EOF it additionally rejects drift
from the confirmed option IDs/current values. Both first new and resumed setup
use the same preparation helper; binding never waits for an async continuation.
`configureAntigravitySession` wraps deliberate model/effort mutation: its scoped
metadata owner releases the old expected selection only while the native set is
pending, then synchronously validates/seals that response's catalog before another
frame can arrive. The existing model helper confirms the requested invariant;
same-burst post-confirmation selection drift retires the transport and cannot
reach a prompt. Cleanup stays awaited and the confirmed configuration is copied
back to the caller's session. This wrapper must be used for continuity setup, not
an unguarded async configuration call followed by delayed selection capture.

The opt-in `ANTIGRAVITY_CONTINUITY_PROBE=1` saved-auth scope seeds a synthetic
random code while asking for a long fictional paragraph, closes session/stdin and
awaits first root/pipe/owned drain, then starts a fresh process with the same
private native app-data directory. It resumes the saved ID and asks for the code
without including the code or prior transcript in that prompt. Production event
decoding and usage validation seal each prompt synchronously; late text/tool and
reverse activity fail through EOF. No historical output is emitted or charged.
The two prompts use no tools; this is not strict zero-tool capability proof.

Native macOS arm64 1.5.9 accepts `session/resume` and recalls the exact code after
first-process drain. The response returns the same session ID/configOptions and
no historical text in this scope. **Thinking effort is not retained:** selecting
low in the first process returns high on resume. Reapply explicit model/effort
through `configureAntigravity` before sending the new prompt; never assume the
resumed native catalog carries the saved selection. After low is reapplied,
seed output 222 versus resumed output 29 proves noncumulative output; each total
is separately validated (9,013 and 9,271 including 6,752 cached-read tokens in
the resumed contribution). This proves one exact resumed turn, not child/failed
usage completeness, active-turn reattachment, interrupted-tool recovery,
relocated cwd, missing-session recovery, actual MCP or durable application/client
acceptance. A24/G09 remain partial; production launch gates remain unchanged.

## Explicit MCP and instruction preparation

`antigravityMcp.ts` projects only explicitly supplied app-owned stdio
`McpServerConfig` entries into native canonical `mcpServers` arrays. Each entry
has `name`, absolute `command`, literal `args` and array-shaped `env` with
`{name,value}` pairs; no `type` discriminator, shell command concatenation,
top-level environment, disk manifest or discovered servers. The special command
`node` is replaced by Cockpit's `process.execPath`, so installed applications
need no global Node shim. Other bare commands fail preflight. Projection is
filesystem/launch-free and copies arrays/env entries before asynchronous work.
It does not certify tool enablement or suppress native ambient configuration.

Validation rejects duplicate/control-character/empty server names, invalid
commands/arguments/environment, duplicate variables, and overrides of the native
process ownership scope variable. Environment names use ASCII identifier syntax.
Bounds are 32 servers; 200-byte names; 4,096-byte commands; 100 arguments of
16,384 bytes; 100 variables per server with 200-byte names and 65,536-byte values;
and 1 MiB aggregate serialized payload. Arguments/environment values may be empty
but contain no NUL. Errors are locally authored and reveal no variable values.
Returned configuration is private transport state, never browser/profile metadata.

`openAntigravitySession` now accepts optional current `mcpServers` and
`instructionAppend` on both new and history-free resume. Empty MCP remains `[]`.
Append is at most 64 KiB, NUL-free, and encoded exactly as
`params._meta.antigravity.systemPrompt.append`; top-level `params.systemPrompt`
is not the reviewed 1.5.9 shape. Native advertised capability is
`agentCapabilities._meta.antigravity.systemPrompt.append:true`. The research
runner checks it before sending append. Invalid preparation fails before RPC;
normal preparation ownership/configuration/cleanup rules remain unchanged.
No adapter or production runtime is registered by these primitives.

Exact-binary static inspection verifies canonical server env array parsing and
the append extension in new and load/resume handlers. Native extraction trims
append and inserts an appended `acp_system_prompt` section, not replacement of
native instructions. Current vendor docs describing newer top-level systemPrompt
support must not replace the pinned contract without new compatibility evidence.
Documented upward AGENTS/GEMINI/customization discovery and limits are distinct
from native append acceptance. No universal hook/MCP suppression was verified.

The selected `instructions` scope runs two synthetic code checks with one fully
drained process between them. Codes occur only in instruction append, not user
prompts. A changed code is supplied on resume; production decoder verifies exact
answers, turn-local usage, no tool/decision frames and guarded session close/EOF.
Native macOS arm64 1.5.9 passed both. This verifies current append delivery and
refresh, not AGENTS discovery, real managed workspace context, interrupted work,
application persistence or instruction priority under adversarial input.

`antigravityMcpProbe.ts` prepares copies of the actual dependency-free Memory/KB
stdio shims in private scratch with ephemeral synthetic loopback HTTP endpoints
and distinct private tokens. Endpoints accept only exact Memory search / KB
search_topics query+limit with matching tokens, cap bodies at 16 KiB and reject
notes/other paths/actions. Answers are random synthetic content, not workspace
data; no persistent Memory or KB store is used. A synthetic AGENTS format code
is separate from tool result codes. The passing path requires exactly two
completed `other` tools, exact answer, both HTTP receipts, two owned MCP Allow
decisions and no other permission/non-MCP tools, verified usage, config invariants, full drain before token/endpoint/
instruction rotation and fresh same-session resume. Capture is bounded at 1,000
frames/4 MiB; terminal sealing is synchronous and late activity rejects through
EOF. Fixture close is idempotent and follows native cleanup. Reports expose fixed
booleans/counts only; captures/tokens/logs stay private. Compatibility validators
require both independent turn outcomes; a top-level pass is insufficient.
Tool terminal status cannot change: failed/completed contradictions reject, and
both production-decoded outcomes must be successful. Any RPC/assertion failure
awaits native close before removing the observer or running diagnostic file I/O;
cleanup rejection remains a cleanup failure, never merely answer mismatch.

The actual first MCP native turn accepted/preloaded two server definitions but
encountered an unverified native permission request and was retired, not approved
or replayed. A subsequent bounded, non-granting capture established exact pending
MCP request names/args/title and ordinary options. The new explicit admission path
then passed synthetic native new/resume research with current real shim copies.
This supersedes the initial MCP acceptance failure only in the exact scope below.

Research grants only `mcp_cockpit-memory_memory_search` and
`mcp_cockpit-kb_search_topics` with exact query `cockpit-synthetic`, limit1 and an
optional bounded toolSummary; args/rawInput must agree. Each permission must match
the already observed pending native ID/name/complete input. The prompt asks once
each and prohibits retries/other work. Separate requested/waiting/committed sets
prevent early completion from claiming approval. Immediately before deferred
opaque Allow, recheck current pending ID/name/input/status. No in_progress,
completed or failed frame may occur while that decision waits. Duplicate native
starts (even identical completed IDs), duplicate name grants, changed arguments,
backwards status after execution, pending decision at prompt terminal and late
work all retire the owner. Successfully committed Allow precedes tool completion;
two successful production-decoded outcomes and HTTP receipts are required.
Only this research fixture synthesizes explicit answers to its predefined safe
calls; production human decisions are never automatically approved.
Native initially reports an in_progress announcement before pending; that alone
is not execution evidence. Once pending is observed, a return to in_progress
without committed permission is rejected, including before the request arrives.
Every research tool update carries the observed full name/kind/title/args/input;
sparse updates fail closed rather than borrowing older arguments to infer consent.
The static alternate ask_permission/action=mcp wrapper and lazy call_mcp_tool
path remain denied. Alias collisions can change native server names; no string
splitting/title parsing establishes source server or narrow grant lifetime.

Final native macOS arm64/1.5.9 receipt `saved-SearSS/report.json` passes two turns,
four exact owned Allow decisions, actual Memory/KB shim HTTP calls, exact result
content/AGENTS format code, cold token/endpoint/instruction rotation and two owned
drains with no diagnostic failure. Initial `saved-z1XIcn` pass predates stricter
grant-commit/status/start checks; final receipt is authoritative for those.
The PzLTK6 pass predates the final pending-to-in_progress pre-request guard;
SearSS verifies that guard against actual native behavior. Receipt paths are
private `/private/tmp/cockpit-antigravity-*`. This verifies
scratch cwd AGENTS delivery and refresh without observed file-read tools, not
upward/nested discovery, priority/truncation or actual managed Context. No governed
Memory/KB database or durable note, token revocation API, application reset/delete
or production MCP wiring was exercised. G06/A25 remain partial for those;
G01/G02/G03 and registration remain unchanged.

## ACP usage accounting foundation

`antigravityUsage.ts` supports only the reviewed ACP 1.5.9 contract. Native prompt
usage is turn-local consumed step aggregation, not the documented headless stream's
cumulative session totals. Each accepted prompt uses a fresh `AntigravityTurnUsage`
generation; no ACP baseline subtraction is performed. This contract is not
automatically applied to headless, another version or another native counter shape.

`antigravityUsageCounters` accepts only explicit nonnegative safe-integer values
for inputTokens/outputTokens/cachedReadTokens/cachedWriteTokens/thoughtTokens/
totalTokens. It requires exact safe total = input + output + both cache buckets
and thought <= output. Native ACP output already includes thinking; thought is
not added again. Cache buckets remain separate rather than subtracted from input.
Missing/partial/ambiguous counters are unavailable, not fabricated zero. Unknown
extra native payload fields are discarded, never returned to browser/accounting.

Live usage_update used/size is context occupancy only. A valid latest snapshot
requires safe nonnegative used <= positive size; invalid current values clear
stale occupancy. It emits no billable event or inferred input tokens. On successful
end_turn with verified complete counters, `complete` contributes once per matching
generation and optionally carries the context percentage; later snapshots and
duplicate finalization do nothing. Stale generation cannot consume finalization.
Cancelled/error turns do not become a successful usage contribution; missing
failed-turn consumption remains an unverified accounting gap.

The per-turn event decoder opts into accounting with explicit reviewed
version/model metadata. Usage is emitted after result and before done only for
successful fully settled turns. No decision, native pending tool or poisoned
decoder is made successful by complete-looking counters. Cost is the repository's
unknown-price placeholder (`costUsd:0`, `costSource:'none'`), not free usage.
There is no token-to-credit/subscription/USD conversion or invented price.

Native two-turn synthetic long/short prompts verify decreasing input/output and
nonzero second-turn cached read. Both turn contributions match each native total
and repeated contribution returns null. Static inspection of the exact binary
independently confirms step-key replacement/consumption and separate context
occupancy. This two-turn proof alone does not establish cold resume; the separate
continuity scope above verifies one fresh resumed contribution. Child inclusion/
overlap, per-model splits, canceled-turn completeness and provider billing remain
unknown. A22 remains partial; durable ledger/client wiring and native tool/agent
evidence are future work. The opt-in usage probe reports numeric counters/fixed assertions only.
Its synchronous result hook seals counters/context before another same-burst frame;
late context does not replace the completed turn. The last observer remains through
EOF to reject late turn text/tools. Probe text/thought input and frame counts are
bounded. Usage and read-event flags require separate native runs to avoid mixing
completed generation subscribers.

## Owned event/terminal foundation

`antigravityEvents.ts` exports a per-turn `AntigravityEventDecoder`. Native session
ID alone does not establish ownership: every decode/finish/fail must carry the
exact caller-owned generation symbol. Foreign sessions, stale generations,
explicit history replay, reverse RPC requests and updates after terminal are
ignored rather than delivered as new chat. No adapter subscribes this decoder in
production yet; it does not establish an active-turn reattachment contract.

Owned agent_message_chunk text maps to streaming text and agent_thought_chunk to
streaming thinking, never root answer prose. The aggregate text budget is 4 MiB.
Metadata updates (commands/config/usage/session-info/current-mode) and user echo
produce no browser event or accumulated usage; optional reviewed accounting takes
context snapshots and charges final prompt usage once, never metadata used tokens.
Unknown update kinds, unsupported text/media, invalid tool identity/status or
limit violations poison the decoder; a later end_turn cannot turn that failure
into success. The caller must retire the native owner after decoder failure.

Tool identities are namespaced by caller turn ID plus encoded native toolCallId.
Valid native statuses are pending/in_progress/completed/failed. Kind maps only
through own-property known ACP tool labels; unknown/prototype-named kinds remain
literal `Tool`. A first update creates one activity; repeated completion is
deduplicated. Updates arriving before a separate start still create activity and
outcome. Tool start after assistant text emits a turn_boundary and resets final
answer segmentation. Root error RPC text/raw data never become browser errors;
native title is capped and rawInput/rawOutput are not projected.

Explicit content text or diff blocks become capped tool-outcome text, not artifact
bytes or arbitrary file/resource fetching. Progress content is retained if a
completion omits content. Other resource/media blocks fail until an explicit
contract is implemented. Tools are capped at 1,000 and content at 1 MiB per update;
visible outcome is at most 1,000 characters. Completed/failed yield one success/
error outcome. No tool kind or prose invents questions, plan controls or agent cards.

`finish` accepts end_turn only with no pending tool and no decoder failure, then
emits one result for the current answer segment and one done. Cancelled/incomplete
turns settle pending tools as cancelled/interrupted and emit error/done without
success result. Terminal calls and late output are idempotently suppressed.
`antigravityErrors.ts` recognizes only exact missing-auth -32000/Authentication
required; other RPC/runtime diagnostics are locally authored generic errors.
Quota/network/provider-specific native signatures remain unverified, not guessed.

The opted-in synthetic read helper `scripts/antigravityEventProbe.ts` requires
exact file nonce, exclusive native read tools, completed read outcome and mapped
assistant text/result/done. It rejects foreign/unknown/permission/nonread activity,
does not auto-approve native requests and retains late-activity rejection through
session close/EOF. Capture is bounded at 1,000 frames/4 MiB.
The response hook seals its decoder before a post-result frame in the same stdout
chunk can masquerade as current-turn work. Acceptance checks the final result text
as well as concatenated streamed text; late read/tool/text invalidates the run. Raw synthetic frames
stay private scratch; report exposes field names, kinds and fixed outcomes only.
Actual 1.5.9 shared-auth macOS read evidence passed the production decoder. Its
read completion omitted content, so outcome remains native `completed`, not invented
file text. Shell/write/diff/error interactions and background completion/Stop
remain separate native acceptance. A20 remains partial until those and durable
orchestration are verified; A21/A22 remain independent.

## Runtime lease lifecycle foundation

`antigravitySessions.ts` owns per-conversation lifecycle only. Its default factory
rejects with the shared unavailable reason; it neither resolves/spawns a native
process nor registers an adapter. An explicit injected factory permits focused
fixtures now and a separately certified native owner later. This injection does
not change `launchPolicy` or any production availability gate. Managed runtime,
factory and lease interfaces live in declaration-only `src/types/antigravity.ts`.

`acquire(id,candidate,signal?)` reserves the conversation synchronously before
any async factory/old-owner cleanup. Overlapping active leases reject. Matching
fingerprint/nonclosed idle owners may be reused; changed profile/env/executable/
cwd/context fingerprints or closed owners require awaited disposal before any
replacement factory call. Independent IDs have independent entries. There is
no automatic fallback, prompt replay, catalog request, native prepare or auth
interpretation. A rejected ordinary startup may be explicitly retried after its
registered owner drains; failed cleanup blocks that ID permanently in this pool.

The injected factory receives the pool's AbortSignal and an `own(runtime)` hook.
It must register exactly one owner before asynchronous preparation, and return
that same owner. The pool can close an early registered owner while its startup
is pending, avoiding deadlock where preparation only ends after teardown. Native
factory failure before registration must itself drain any unregistered resources;
the pool cannot prove cleanup of resources it never owned. A factory that ignores
abort and never settles remains draining and admission stays closed, not success.

Returned immutable leases carry a unique per-acquisition release generation.
`release()` succeeds once only for that exact active entry/token; stale handles
cannot unlock a reused or replacement runtime. Release removes the caller's abort
listener and records idle time. Caller abort while acquiring/active triggers
disposal, never release into idle reuse. Pool abort/reset/shutdown invalidate
startup admission; late-returned owners close before a cancelled acquire rejects.

`reset(id)` aborts and returns the entry's shared drain promise, including failure.
The drain is published before abort listeners can reenter reset/shutdown. Runtime
close is shared exactly once and awaited even if startup rejects. The old entry
is not deleted until verified disposal; failed drains remain rejected and a
per-ID failure latch rejects subsequent acquisition without replay/retry.

`shutdown(permanent=false)` synchronously closes admission and increments the pool
generation. It aborts/drains all entries and awaits all settlements even when one
close rejects early. Concurrent calls share a promise; a permanent request can
upgrade an in-flight reusable shutdown. Successful reusable shutdown reopens an
empty pool for later explicit work; permanent shutdown never reopens. Any failed
shutdown retains its rejected barrier. `evictIdle(idleMs,now)` validates finite
nonnegative limits, ignores active owners and disposes only entries idle past
the threshold; failed eviction retains the same cleanup barrier.

Lifecycle fixture tests do not prove native start cancellation, idle background
tool ownership, cold resume or complete shutdown containment. No native factory
or production call site is added. A13/G02 and A14/G03 stay open; A16's implemented
foundation is recorded separately from application/native acceptance.

## Verified saved-auth/catalog research boundary

`antigravityModels.ts` validates native select options with unique nonempty IDs,
unique nonempty choice values/labels and an offered currentValue. Invalid/ambiguous
catalogs reject without value disclosure; no static fallback or repair is applied.
Projection preserves exact model IDs/labels and native default. Only the currently
selected model receives the currently offered recognized effort levels; other
models require fresh native selection/discovery. Media, tools and pricing are not
inferred from names or advertised flags. Projection currently declares text only.

`configureAntigravity` uses literal session/set_config_option with native configId
and value, applies model before effort and refreshes from each confirmed response.
Omitted model restores captured session default; omitted effort restores the
captured default for that selected model, seeded from its first native model-set
response. No cross-model effort default or invented `auto` is applied.
An unavailable saved selection fails before that mutation request. Unconfirmed,
failed or invalid post-mutation state clears the catalog and awaits session close.
These helpers have no production adapter/catalog route call site yet.

`antigravityAuthVerification.ts` performs exactly one synthetic random-nonce native
session/prompt, bounded to 120 seconds, on a caller-owned fresh session. Expected
session updates are limited to commands/config-option metadata/usage/user text/
assistant text/thinking chunks; wrong
session, unknown activity, tools, questions, nontext/oversized answer, non-end_turn,
wrong answer or retired transport fail and close ownership. It returns fixed
verification booleans, no native text/account/usage payload. There is no inference
retry, browser login or token extraction. Observing no tool events in this prompt
does not establish a strict zero-tool capability.
`guardAntigravityVerification` retains the same session/update-kind restriction
through native session close and EOF, so late tools/questions/unknown/foreign
session activity cannot preserve a successful result after nonce subscription ends.

The user-authorized opt-in `scripts/probe-antigravity-saved-auth.ts` inspects the
installed exact 1.5.9 build, copies it to private scratch, uses shared terminal HOME
through native auth APIs, an absolute Gemini directory and relative app-data dir,
synthetic cwd, no MCP/customizations and outside-scratch filesystem writes denied.
It creates/closes a native session, checks catalog/effort restoration and optionally
runs one fresh verification with `ANTIGRAVITY_INFERENCE_PROBE=1`. Logs stay private,
reports contain validated catalog/fixed outcomes; shared filesystem writes are
blocked but native keyring refresh/account isolation is not certified.

Native exact-response inference and low/default effort roundtrip pass on the user's
installed macOS arm64 1.5.9 build. Empty HOME failed silent saved auth while shared
HOME succeeded. No account-mode detection or OAuth method is invented. Official
external ACP personal authentication is documented, but broad access terms still
leave Cockpit-specific eligibility unresolved. Public setup/auth routes and adapter
availability remain blocked; no isolated account, API-key, enterprise, pricing,
durable chat or native tool acceptance is inferred.

## Anonymous native acceptance probe

`scripts/probe-antigravity-native.ts` is an explicit research-only launcher, not
a production runtime start helper. It requires `ANTIGRAVITY_NATIVE_PROBE=1`, an
absolute retained official executable in `ANTIGRAVITY_PROBE_COMMAND`, macOS arm64
and exact 1.5.9 content SHA-256. It copies the retained executable into a private
disposable `/tmp` root and uses empty synthetic HOME/cwd/TMPDIR plus minimal env.
It does not consume profile credentials, authenticate, prompt a model, invoke
tools, install, update or send repository/account contents. Production candidate
launch policy remains blocked.

Every native child runs under `sandbox-exec`: all outbound network denied,
loopback bind/inbound permitted for native backend listeners, shared terminal HOME/repository
reads denied, writes outside the disposable root denied, and securityd/secd Mach
lookup denied. Positive controls require actual EPERM/EACCES for shared-home/repo
reads, external writes and both loopback/non-loopback outbound sockets, while confirming loopback bind
works; unrelated errors cannot count as denial. This is a narrowly tested macOS
research sandbox, not a general security or account-isolation guarantee.

The passive pinned `--version` check requires exact 1.5.9, unchanged executable
identity/content and unchanged empty disposable HOME. The ACP child uses literal
prepared args plus valid relative `.gemini`/`antigravity-cli` directory flags and
a private log file. `scripts/antigravityProbe.ts` permits only initialize,
session/new and session/list. Initialize must negotiate protocol 1/version 1.5.9;
both session operations must reject with exact -32000/Authentication required.
Success, other codes/auth text or transport errors fail rather than certify
missing auth. Unexpected native notifications/reverse callbacks fail the process,
including updates arriving during EOF. No authenticate/session/prompt fallback or retry exists. Advertised
capabilities are projected to booleans only and are not tested feature support.

After RPC checks the input closes, a bounded graceful exit is attempted, and
the dedicated scope drain is awaited; unproven drain remains failure. Normal EOF
uses transport `endInput()` so late activity/malformed frames remain checked;
must produce native exit code zero, no unexpected activity, a normal output/exit
closing reason and no forced cleanup termination. Root exit and cleanup have distinct evidence.
The separate version launch also uses a fresh ownership token/scope and bounded
awaited exit/drain, not bare execFile timeout. Reports contain build/OS/Node/revision/dirty identity, fixed outcomes and byte
counts, never raw auth URLs/native responses/env values. The securityd/secd
Mach-lookup deny rule is configured but has no independent native positive control;
do not claim keychain/account-isolation acceptance. Raw native logs remain
private scratch files; a failed stage cannot be a successful top-level report.

Native 1.5.9 macOS arm64 evidence verifies passive version, anonymous initialization,
expected missing-auth new/list and clean EOF/drain under this sandbox. A first
all-network-denied control reached initialize but denied the backend's necessary
loopback listener; it was not a missing-auth pass. Update suppression is forced,
but no updater-branch positive control is exercised and the sandbox itself can
prevent mutation. Therefore A13/G02 stay open. No native tools/detached-child
execution or stronger PID ownership is tested, so A14/G03 stay open too.

## Verification and remaining gates

Focused suites are `antigravityProfiles.test.ts`, `antigravityAdmission.test.ts`,
`antigravityProtocol.test.ts`, `antigravityRuntime.test.ts`, `antigravityProcess.test.ts`,
`antigravitySessions.test.ts`, `antigravityProbe.test.ts`, `antigravitySelection.test.ts`,
`antigravityResetProfiles.test.ts`, `antigravitySettings.test.ts` and
`antigravityMobileSettings.test.ts`, with existing
profile/processor/auth/updater and desktop/mobile regressions. See
[testing](spec-testing.md) for commands/evidence. Deterministic tests establish
only their exercised boundaries.

The clean full deterministic run passed 231 suites and 3,774 tests, with seven
existing opt-in suites/72 tests skipped. It used installed Node 26 matching the
native SQLite ABI and removed inherited CoCo MCP variables only in the test child.
Transport coverage measured 100% statements/lines/functions and 98.64% branches.
Both clients built; measured retained-profile/reset UI growth is recorded in the
tracker and frontend bundle budgets, without changing native runtime support.

Open gates include vendor account eligibility, passive executable/version policy,
identity-checked process cleanup, authenticated inference/catalog, native events/
forms/usage, actual MCP/instructions, cold resume, durable HTTP/WS chat,
desktop/mobile native acceptance and every processor/media/platform/parity item
in the tracker. Disabled approvals are not zero-tool proof; headless SUCCESS
after required-tool denial must not certify a workflow. No current feature
support is inferred from documentation or an anonymous initialize response.
