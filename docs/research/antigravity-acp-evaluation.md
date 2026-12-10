# Google Antigravity CLI integration evaluation

**Date:** 2026-11-14. **CLI:** official `1.5.9`, macOS arm64.
**Scope:** Initial public vendor research plus anonymous protocol inspection;
later user-authorized saved-auth synthetic inference is recorded below. No
repository contents or confidential workspace data were sent.
No production installation or shared settings changes were performed.

See [the implementation tracker](../design/antigravity-implementation-plan.md)
and [current spec](../spec-antigravity.md) for implementation status.

## Sources and policy

- [Official CLI repository](https://github.com/google-antigravity/antigravity-cli)
  and [1.5.9 release](https://github.com/google-antigravity/antigravity-cli/releases/tag/1.5.9).
- [Native ACP](https://antigravity.google/docs/ide/extensions/acp/),
  [headless protocol](https://antigravity.google/docs/cli/headless/),
  [CLI reference](https://antigravity.google/docs/cli/reference/),
  [authentication](https://antigravity.google/docs/install/),
  [MCP](https://antigravity.google/docs/mcp/) and
  [rules](https://antigravity.google/docs/rules/).
- [FAQ](https://antigravity.google/docs/faq/) says consumer plans do not support
  wrapping headless `agy` inside third-party applications. The
  [terms](https://antigravity.google/terms/) also restrict third-party access.
  The ACP guide explicitly documents external clients, but this research does
  not establish Cockpit consumer-login eligibility. API-key/enterprise methods
  are candidates to investigate, not blanket legal or native certification.
- The 1.5.1 changelog removes the earlier editor-name restriction on available
  models, although the ACP guide still lists it. No account catalog was tested;
  native profile discovery must establish actual entitlement.

## Explicit MCP and instruction follow-up (2026-11-15)

Read-only exact-hash reflection/disassembly confirms new/resume canonical
`mcpServers` arrays with per-server array `{name,value}` env, no type discriminator.
`buildMCPServerSpec` at `0x102f1f770` calls `parseKeyValuePairs` at `0x102f1f970`;
the native parser can silently skip malformed entries, so Cockpit validates
strictly before RPC. Disk map-shaped MCP config is not this transport shape.
`extractAntigravitySystemPrompt` at `0x102f17c50` expects
`_meta.antigravity.systemPrompt.append:string`, trims it, and is called by new
and load/resume. `mcpAndProjectConfig` at `0x102f1eda0` inserts appended
`acp_system_prompt` content. No top-level request systemPrompt was verified for
1.5.9, despite newer current ACP docs. [Official customization discovery](https://antigravity.google/docs/customization-discovery/)
documents upward root/cwd scope, not automatic descendant AGENTS loading;
[hooks](https://antigravity.google/docs/hooks/) do not establish universal
suppression. None of these static/documented findings alone proves execution.

Native instruction append receipt saved-uGYrlV/report.json passed two exact
random synthetic code replies, codes supplied only in append. First process
closed/drained before cold resume with a rotated instruction code; no tools or
native decisions observed, selected effort reapplied, production decoder/usage
checks passed. Shared auth is native; no credential extraction/config mutation.
This certifies append refresh in one synthetic scope, not AGENTS discovery,
managed Context instruction delivery, adversarial priority or production wiring.

MCP fixture uses actual copied Cockpit Memory/KB stdio shims, app Node executable,
array-shaped private tokens and ephemeral synthetic loopback HTTP responses.
Native first turn saved-NbvmWS/report.json accepted/preloaded two definitions
but failed closed on unverified permission activity. No approval, prompt retry,
native shim-call success or instruction output is claimed. Deterministic tests
separately exercise the actual shims and exact HTTP receipt/token validation.
The prepared native `mcp` scope requires fresh receipts and rotated tokens/
endpoint/instruction after cold resume; that acceptance is still blocked.
Paths refer to private `/private/tmp/cockpit-antigravity-*` receipts. Raw native
logs/captures and tokens are not published. G06 and public registration remain open.

## Native MCP permission acceptance follow-up (2026-11-16)

The first unverified native MCP request remained denied/retired. A fresh bounded
capture saved-rtDgbq establishes the exact native eager call schema: pending
`mcp_cockpit-memory_memory_search`, kind `other`, title `Run ` plus complete name,
matching rawInput/args query/limit/toolSummary and ordinary Allow/Deny options.
Subsequent scratch native new/resume acceptance saved-SearSS passes actual copied
Memory/KB Node shims with exact authenticated synthetic loopback HTTP receipts,
four opaque-generation owned Allow responses, complete decoded successful tools,
exact random contents and scratch AGENTS format code. The first process drained
before rotated token/endpoint/instruction and fresh same-session resume; both
drains show no process diagnostic failure. No real governed service/database or
durable Memory note was used; tokens/credentials/settings were not extracted or
modified. Earlier NbvmWS/rtDgbq failures are not converted into passes. Initial
z1XIcn acceptance predates stricter grant/start/status guards; PzLTK6 precedes
the final pending-to-in_progress pre-request guard. SearSS is the final receipt.

Probe review found pre-commit permission publication and reused completed starts
could falsely certify once-each work in deterministic transports. Waiting versus
requested versus committed state, immediate pending/ID/input revalidation and
pre-grant/repeated-start/backwards-status rejection fix those defects. Unknown
sparse/lazy/wrapper shapes fail closed, not inferred from upstream ACP flexibility.

Independent read-only exact-binary follow-up locates
requestPermissionFromClient (`0x102f25450`), pending ToolCallSessionUpdate wrapper
and exact ordinary options; mapper (`0x102f290d0`) also has a distinct
ask_permission action=mcp branch (`kind:execute`, Permit mcp on target).
Eager/lazy native converters, alias sanitation/collision fingerprints and
additional action(target) grant construction mean a native name must never be
split to recover server identity or a broad target treated as one-call approval.
The accepted captured eager request is not that unverified ask_permission or
call_mcp_tool path. Those remain denied. Exact allow_once option spelling does
not certify every grant lifetime/background/repeated-invocation scope.
Current docs: [MCP](https://antigravity.google/docs/mcp/),
[permissions](https://antigravity.google/docs/permissions?tab=cli),
[generic ACP](https://agentclientprotocol.com/protocol/v1/tool-calls.md).

Scratch AGENTS delivery/refresh is verified without observed file-read tools;
upward/nested scope/truncation/priority, actual Context, token revocation and
application restart/reset/delete/browser lifecycles remain unverified. No
production native factory/adapter/registration changes. G06/A25 remain partial.

## Restricted-process feasibility follow-up (2026-11-16)

Bounded native controls verify deprecated Seatbelt `(deny process-fork)` prevents
fork, vfork, posix_spawn/self, shell spawn and fork after in-place exec. Both
marked/markerless escape fixtures fail before creating children; unrestricted
positive controls actually run workers. Public child-only `setrlimit(RLIMIT_NPROC,
{0,0})` independently prevents the same5 variants, persists through exec and
denies a hard-limit raise for this non-root caller; parent controls remain normal.
No other same-UID process limits or Cockpit server limits changed.

Pinned native agy no-fork anonymous receipt fork-boundary-ARWCmp passes exact
version/initialize/missing-auth new/list and guarded root/pipe/scope EOF, zero
model prompts/shared credentials. Saved login receipt saved-vTx2Dc fails at
session/new, zero prompts: native credential storage invokes `/usr/bin/security`
and no-fork rejects it. This is a concrete incompatibility, not proof credentials
are absent. No credential extraction, forced login/logout, plaintext approval or
fallback account was used. No authenticated no-child support is certified.

Sources: [Apple setrlimit](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/setrlimit.2.html),
[public XNU pinned revision](https://github.com/apple-oss-distributions/xnu/tree/f6217f891ac0bb64f3d375211650a4c1ff8ca1ea),
[App Sandbox inheritance](https://developer.apple.com/library/archive/documentation/Miscellaneous/Reference/EntitlementKeyReference/Chapters/EnablingAppSandbox.html),
[macOS27 descendants ES client](https://developer.apple.com/documentation/endpointsecurity/es_new_descendants_client(_:_:)),
[ES entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.endpoint-security.client),
[vendor terminal sandbox](https://antigravity.google/docs/sandbox/).
Local sandbox-exec manual marks deprecated; SDK sandbox.h no longer supported;
Apple application.sb labels private interface and permits process-fork. Published
XNU checks calling-process/real-UID limit before fork/spawn; privileged hard-limit
raises and external execution delegation remain independent. Published source is
not verified matching-host kernel code. launchd cleanup applies same-group only;
coalitions offer no supported unprivileged hereditary kill. ES descendants client
still requires entitlement, notifies rather than authorizes forks and can drop
events; no owner-death/atomic subtree guarantee found. Vendor --sandbox controls
terminal files/network, not runtime lifetime, and can fall back when unavailable.
G03 remains blocked; no privileged/helper/VM/container path installed or selected.

## Native observations

The macOS arm64 archive contains a standalone `antigravity` executable; official
installation exposes `agy`. It was extracted only into a temporary research
folder. An empty HOME/cwd and minimal environment were used. Native help/version
ran, followed by a small JSON-RPC client that sent only initialize/new/list.

| Operation | Result |
|---|---|
| `--version` | `1.5.9` |
| `--help` | ACP and headless commands present; per-session root `--settings` accepts JSON/file and claims no persistence |
| `acp --help` | Telemetry, customization, Gemini/app-directory, stdio, login, sandbox and process-per-session flags present |
| ACP initialize | Protocol 1; agent name `Antigravity ACP Server`; version `1.5.9` |
| Prompt capabilities | `image:true`, `audio:false`, `embeddedContext:true` |
| Session capabilities | load/resume/list/close/additionalDirectories advertised |
| Private metadata | `antigravity.tier:true`, `antigravity.systemPrompt.append:true` |
| Auth methods | `oauth-personal`, `oauth-business`, `gemini-api-key`, `agent-platform` advertised |
| New/list with absolute app directory | `-32603`: native app-data directory must not be absolute |
| New/list with valid relative flags | `-32000`: `Authentication required` |
| Close | Input closed, process exited cleanly; no research roots remained |

Terminal-login advertisement is capability-dependent according to docs; the
anonymous client did not advertise terminal authentication and did not receive
that method. The client advertised no filesystem/terminal callbacks. No session
prompt or authenticate request was submitted. Capability advertisement does not
verify images, instruction delivery, resume, auth entitlement or cleanup of tools.

## Documented behavior requiring tests

ACP is the primary chat candidate: official JSON-RPC stdio, native model/thinking
controls, tools/diffs/permissions, question forms, steering and saved sessions.
HTTP MCP passed by a client requires `--process-per-session`; Cockpit currently
passes stdio shims, so their compatibility must be tested independently.

Headless JSONL starts with init, emits step updates, and ends each turn with a
result. Sequential input is text-only and rejects control-request/response events.
Result response text is turn-local; usage/duration/turn counts are cumulative.
Tools needing unavailable human approval can be soft-denied while the run reports
SUCCESS. Successful exit is therefore not proof of a successful tool workflow or
a strict zero-tool boundary. No tool-removal mechanism was verified.

Authentication docs describe shared OS keyring credentials, API keys and ADC.
The root headless API-key path additionally needs `modelProvider:'gemini'`; ACP
has a native authentication method. These paths must not be assumed equivalent.
Directory flags do not establish isolated account/keyring behavior.

The official installer documents background self-updates. A compatible passive
update-suppression control is now statically verified for the retained 1.5.9 build
(below), but dynamic acceptance remains pending. Proactive native version/install/
updater integration must not copy another vendor's flags or infer release stability.

Upstream releases contain relevant lifecycle/security changes: 1.5.1 cancellation
and late-update fixes, 1.5.3 shutdown/persistence fixes, and 1.5.9 an HTTP-MCP
cross-origin header leak fix. A pinned compatibility baseline is needed; none of
these release notes certifies Cockpit process ownership.

## A13 passive runtime follow-up

The retained macOS arm64 archive SHA-256 is
`51fb8eb7e18c53d4665f0043b761f04f4d0d4b2eb046bac6c2dcbe32473b5b2e`, matching
the official GitHub 1.5.9 asset digest. It contains only `antigravity`, a 223,424,816
byte native Mach-O arm64 executable. Its content SHA-256 is
`fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a`.
Filesystem-only Cockpit preparation and pin recheck accepted that exact file;
this check executed neither the native CLI nor a version command. Anonymous
root/ACP help was also rechecked using the disposable research HOME and minimal
environment, with no authentication or prompts. Neither help lists an updater
control.

Read-only static inspection independently found
`AGY_CLI_DISABLE_AUTO_UPDATE=true` in this official binary, not merely in community
reports. `updater.triggerUpdateShared` calls `os.Getenv` for that exact name,
requires four bytes equal to lowercase `true`, and takes a return path before
resolving updater paths. `1`, `TRUE`, empty and other values do not satisfy it.
Forced updates bypass the check; explicit `agy update` calls the update path
directly. This control is not an all-updates prohibition.

Reproducible inspection for this retained build (addresses are build-specific):

```bash
/usr/bin/objdump --disassemble --start-address=0x1031db010 --stop-address=0x1031db0b4 /tmp/agent-cockpit-antigravity-research/antigravity
```

The environment lookup is at `0x1031db054-060`, exact comparison at
`0x1031db064-078`, and suppression branch at `0x1031db088` goes to the disabled
return path `0x1031dc0e0-164`. Root interactive/headless launch passes an unforced
argument through `MaybeLaunchCLI`; root version/help has early exit branches.
ACP dispatch follows a separate handler rather than `MaybeLaunchCLI`; no direct
updater calls were found in inspected ACP functions. These observations do not
prove complete ACP side-effect freedom or absence of indirect updater behavior.

Public reference/headless/ACP/settings/schema docs do not document the control.
Reports in official issues [1046](https://github.com/google-antigravity/antigravity-cli/issues/1046)
and [942](https://github.com/google-antigravity/antigravity-cli/issues/942) agree
with the exact value but are community reports without inspected maintainer
confirmation. Runtime suppression positive controls, long-lived ACP nonmutation,
and native Windows/Linux behavior were not exercised. A13/G02 remain open.

Read-only official [Unix bootstrap](https://antigravity.google/cli/install.sh),
[PowerShell bootstrap](https://antigravity.google/cli/install.ps1) and
[CMD bootstrap](https://antigravity.google/cli/install.cmd) show flat standalone
installation: `$HOME/.local/bin/agy` and `%LOCALAPPDATA%\agy\bin\agy.exe`, with
custom `-d`/`--dir` directories and staging under `$HOME/.cache/antigravity/staging`
or `%LOCALAPPDATA%\antigravity\staging`. Unix copies/renames the archive member;
Windows downloads a direct manifest EXE. Both hand off to native `install`, which
was not run. There is no versioned activation directory or npm shim in these
bootstrap scripts. The Unix script's accepted dir/help flags do not match the
auth guide's bootstrap skip-aliases/skip-path description; do not expose those
options without native validation.

## Next evidence

A15 follow-up uses the repository's opt-in `scripts/probe-antigravity-native.ts`
against the exact retained hash. On macOS arm64 / Darwin 27.2.0 / Node 22.22.3 /
revision `e267668da18df2c1fe3412b159a4415ef9ecf8e6` with uncommitted foundation
work, the production transport negotiated protocol 1/version 1.5.9. New/list each
failed with exact -32000/Authentication required, no notifications/tools were
accepted, EOF produced native exit zero and the dedicated scope drain succeeded.
Stdout was 1,223 bytes; stderr zero. Version left the disposable HOME empty and
both copied/retained binaries unchanged. No login or model prompt was sent.

Positive controls established shared-home/repository read denial, outside-root
write denial, loopback bind allowed and all outbound sockets denied (including
loopback). The first blanket-network-denied run failed on native backend loopback
bind, not authentication; a sandbox syntax attempt also failed before native
launch. Corrected final runs pass. Keychain Mach deny is configured, not separately
positively tested. The sandbox can itself prevent writes/network, so unchanged
activation does not certify updater suppression; A13/G02 and A14/G03 remain open.

## User-authorized installed CLI follow-up

The user installed `agy` and explicitly authorized reuse of their native login.
Installed macOS arm64 executable content matches the retained official 1.5.9 hash.
Current official ACP instructions explicitly support any ACP client, personal
`oauth-personal` and cached terminal credentials. The headless consumer-wrapping
restriction names `agy -p`; it is not alone a blanket ACP ban. Broad third-party
FAQ/terms language remains in tension with the explicit ACP invitation, so custom
Cockpit application eligibility is unresolved, not claimed certified by user consent.

`scripts/probe-antigravity-saved-auth.ts` uses native credential APIs only, never
extracts/copies tokens or forces login/logout. An empty HOME session failed native
silent sign-in; shared terminal HOME succeeded. Thus custom HOME is not verified
account isolation. Native logs also establish `--gemini-dir` must be absolute;
relative `.gemini` emits a fallback warning even though the earlier anonymous
expected-failure control still passed. `--app-data-dir` remains relative.

With shared HOME, synthetic cwd, exact copied native build, no MCP callbacks,
default customizations disabled and sandbox-denied writes outside private scratch,
native session/new returned model, thought_level and mode options. This account's
catalog includes Gemini 3.8 Flash, Claude Sonnet/Opus and GPT-OSS; no editor-name
impersonation was used. Gemini 3.8 Flash was default, with low/medium/high effort.
Native low-effort mutation/restoration passed through `session/set_config_option`.
A fresh random-nonce prompt returned exactly the nonce/end_turn without tool or
decision events. Subsequent fresh-process verification used the production nonce
verifier. Native session close/EOF and awaited scope cleanup succeeded.

These checks establish saved credential/model access for this exact native test,
not consumer setup eligibility, isolation, strict zero-tool, general catalog
compatibility, pricing, native tool containment or durable chat. Shared filesystem
writes were denied; native keyring refresh is not an isolation/no-mutation proof.
Raw native logs remain private scratch; repository evidence is sanitized.

User-authorized A20 research ran one native read in synthetic scratch. The prompt
required reading only a nonce file, not commands, writes, MCP or delegation.
Actual updates included agent_thought_chunk, tool_call (`kind:read`, `name:read_file`,
`status:in_progress`, rawInput.Path/title/locations), tool_call_update completed
without content, then streamed answer and end_turn. Current usage_update carries
context used/size, not accumulated billing. No permission request was required.
Production event decoder verified separated thinking, scoped matching Read
activity/outcome, exact answer segment, one result/done and no error. No raw
capture was committed; private synthetic frames remain scratch evidence.

Native read success is not proof of shell/write/diff contracts, error/quota schemas,
background/tool cancellation, strict processors or durable application lifecycle.
A20 remains partial. Review corrected same-burst post-result update acceptance
with a synchronous RPC result hook, foreign/nonread/late/flood probe activity and
prototype tool names; final native decoder smoke passes under those boundaries.

## ACP usage follow-up

Two authorized synthetic ACP turns on native 1.5.9 Gemini 3.8 Flash/low establish
turn-local counters. First: input 8,695, output 222, cache read/write zero,
thought zero, total 8,917. Second: input 2,340, output 1, cache read 6,655,
cache write/thought zero, total 8,996. Output/input decreased, disproving cumulative
ACP session counters for this probe; cache is separate input in the total equation.
Context used/size is a separate snapshot. Production accounting revalidation
also passed two turns with once-only contributions equaling each native total.
The initial repetition-based synthetic output controls failed response checks;
they were not used as two-turn acceptance or automatically replayed.

Static read-only inspection independently confirms the exact binary's ACP
`usageFromModelUsageStats` at `0x102f2afb0-0x102f2b0c0`: response and thinking
are summed into output; thinking is reported as a subset. Input/cache buckets are
copied separately and total is their sum plus output. `RecordStepUsage` replaces
snapshots keyed by step index, and `consumeTurnUsageLocked` sums/consumes eligible
steps once per turn; no cumulative baseline subtraction. `RecordContextUsage`
stores latest occupancy separately. These addresses are exact-build-specific.
No native binary or credentials were executed/read by the static inspection.

Unknowns remain child-agent inclusion/overlap, per-model breakdown, upstream
provider normalization, canceled-turn completeness, cold-resume scope and billing
equivalence. Native prompt usage can be absent, not known zero. Official headless
cumulative documentation remains a distinct contract. A22 stays partial.

## Command-permission follow-up

Authorized synthetic ACP1.5.9 research requested exactly `/usr/bin/printf
AGY_PERMISSION_SYNTHETIC`, with no writes, reads, URLs, MCP or delegation.
Native callback method was session/request_permission with string RPC ID,
same-session run_command/execute/pending tool call and literal command title,
rawInput.CommandLine. Options were allow/Allow/allow_once and
deny/Deny/reject_once. No form/question metadata was present.

Initial cancelled response and later production selected deny both led to native
tool_call_update failed, with empty native text content/rawOutput.output; the CLI
can return end_turn with no assistant chunk after denial. Denial acceptance
requires one same-tool callback and failed outcome, not SUCCESS/end_turn or
model-authored refusal prose. The final exact-identity probe passed one production
decision activity/outcome, normal session close/EOF, exit zero and awaited scope
cleanup. No permission was auto-approved, and no raw frames/logs were committed.

Native Allow execution, background/Stop ownership, write permissions, questions/
elicitation and finished-plan approval/revision remain unverified. The dedicated
decision helper version-gates the exact ordinary command schema and opaque UI
generation; unsupported requests deny. These primitives do not change public
capabilities, adapter registration, account-policy or strict processor gates.

## Final local completion attempt

The locked updater positive control passed on the pinned binary: AUTO_UPDATER_TEST_MODE
with absent/1/TRUE suppression reaches active-lock skip, exact lowercase true reaches
disabled-before-lock. No updater child/download/activation, credentials or prompts
were involved; copied/source executables and updater state stayed unchanged.
This is dynamic pinned branch evidence, not stable contract or full runtime safety.

Moving native app data into scratch through relative app-data semantics enables
the exact synthetic printf command under outside-shared-write denial, with narrow
PTY device writes allowed. Native Allow completes with the actual output marker.
The prior shared app-data Allow attempts failed; no success was inferred from them.
Native elicitation/create single-select q1/q1_other and separate action envelopes
were captured; explicit decline and production Square accept completed the same
ask_question tool. Multi/freeform/URL forms and model-handoff plan actions remain gated.

Native exact shell trap-TERM/sleep work passed both deliberate transport Stop and
root-crash checks after matching native tool/permission, independently identified
shell/sleep ancestry and outstanding-prompt barriers. Saved descendants received
post-drain liveness checks. These are observed-topology proofs, not coverage of
between-scan escape, UID transitions or atomic PID identity; G03 remains open.

The new serial compatibility catalog validates outcomes without exporting raw
reports. Its first --all run passed anonymous/updater and failed fresh-auth.
The root cause was not captured conclusively; an independent fresh inference
subsequently passed after allowing observed session-info metadata. There is no
automatic replay/retry and no consolidated complete pass. Failure retains lock
and report passed:false; supervisor handles interrupts/unknown inner cleanup.

Full repository Jest passed246 suites/4,095 tests with7 native suites/72 tests
skipped. A later scoped aggregate failed one Antigravity malformed-pipe fixture
with bounded ps command-acquisition rejection. Observation-barrier changes remove
fixed timing assumptions but do not prove that acquisition failure solved. New
first-failure counters/category diagnostics remain value-free; bounds/admission
rejection were not weakened. See the tracker for final verification.

## High-resolution macOS identity follow-up

The optional libproc helper returns metadata-only JSONL with exact start
microseconds, both UIDs and parent/group, using real/effective UID list union plus
tracked/marked explicit queries. Checked TERM/KILL performs two direct identity
reads before individual kill, rejects mismatched start/UID and never signals a
group. Node wrapper pins binary and rejects invalid/capped/failed snapshots;
production has no compiler dependency or implicit native/fallback selection.

Native helper fixture rejected changed start and real UID without killing its
TERM-resistant process, then drained via checked SIGKILL. That single pass does
not override earlier failed metadata/drain attempts. Actual agy optional-helper
Stop runs failed; final sanitized error was zero-byte proc_pidinfo/errno1 (EPERM).
Even when a later snapshot was good, watch failure correctly retained cleanup
rejection. The denied PID/data are not logged. Precise cause/target of kernel
denial and original ps intermittent acquisition remain unverified.

Neither protected/inaccessible process metadata nor helper failure can be treated
as empty/absent success. This closes deterministic subsecond/dual-UID signal
authority tests, not full native runtime/escaped-child reliability. G03 remains
open and native adapter registration remains unavailable.

### Native EPERM correction

Sanitized independent state diagnostics classified a subsequent denied libproc
read as untracked/live. That was not proof it was unrelated or an escaped owner.
The original caller also did not retain native errno before kill0; this is now
fixed. Source inspection of Apple XNU shows real-UID enumeration and same-effective-
user libproc metadata policy can disagree; a separate MAC policy exists. No
Hardened Runtime cause is asserted without host evidence.

Exact libproc zero/EPERM now tries read-only KERN_PROC_PID metadata. Success
requires the complete SDK struct, requested PID, parent/group, both UIDs, recognized
status and signed/overflow-safe microsecond start. Only those fields are projected.
No empty/short/denied response means absence; no arbitrary-error fallback. Both
pre-signal identity reads remain mandatory and signal permissions are unchanged.
Public XNU field sources agree; interfaces are SPI and future drift remains gated.

Actual agy checked-inspector Stop and root-crash both pass after this fix with
the two observed shell/sleep descendants and awaited drain. Fresh native identity
fixture also passes changed start/UID rejection and SIGKILL escalation. Earlier
failed controls are retained, not relabeled. This is tested topology evidence,
not atomic PID handling or escaped-child containment.

C syscall fault injection compiles the actual inspector with fake list/metadata/
signal functions, delivering no terminating signals. Verified receipts cover35
cases including live denied vs gone, size/list/time/UID/status errors, mixed-source
reads and second-read failure, errno clobbering and signal EPERM. Final27 suites/
551 Antigravity tests pass plus all-client typechecks/lint/doc gates; no full
repository rerun was claimed in this correction.

## Normal ACP updater lifecycle evidence

Static installed exact1.5.9 direct-call inspection shows `main.main` testmode
intercepts before handleSubcommand; exacttrue invokes MaybeLaunchCLI and exits.
Normal recognizedACP dispatch handleACPCommand/acp.Run exits before root's
MaybeLaunchCLI automatic trigger. No directACP calls to updater entries were
found; this is not exhaustive indirect-worker proof. Startup trigger last-check
mtime throttle900 seconds and terminal refresh ticker1800 seconds are distinct
from background download/activation and do not establishACP recurring schedules.

NormalACP lifecycle probe now holds an initialized anonymous runtime for six
10-second windows with guarded `session/list` exact missing-auth responses. It
compares copied/retained executable, private updater directory and separate
last-check state through EOF/owned drain. No testmode/prompt/login/update, no
shared credential access, outbound denied, scratch writes only. Reports keep
branchReached/arbitraryDuration/completeAcceptance false:60s nonmutation alone
cannot prove suppression if normalACP never enters trigger, nor15/30-minute or
download/activation behavior. G02 stays partial. Review fixes interrupted pass
publication after async report/drain and root mode receipt; failed controls remain
truthful and no native inference attempt is automatically repeated.
Final native sFVRrJ report observes62,123ms, six anonymous exact checks, unchanged
copied/retained executable/updater/last-check receipts and normalEOF/root/owned
drain with no inspector failure. Initial CQdggV run preceded added last-check/mode
checks. Neither certifies fullG02, held-lock branch nor arbitrary-duration behavior.

## Public audit-token signaling follow-up

Host SDK27.2 exposes `proc_signal_with_audittoken` and public task-name
TASK_AUDIT_TOKEN acquisition. Published libproc/XNU12377 returns0 or positive
errno directly, matches PID/pidversion and signals a referenced target after
MAC/ordinary privilege checks; no delegate entitlement for ordinary API. Host
XNU13432 differs, so source alone was not counted as native proof.

Helper now brackets its two start/bothUID metadata reads with public tokens,
validates BSM pid/euid/ruid and full token equality/count, releases task-name
rights, and uses kernel token signaling without private metadata/token synthesis
or numeric terminating fallback. Signal ESRCH can mean exec version mismatch;
only independent explicit disappearance returns gone. Unknown/denied/stale reads
fail closed, preserving admission barriers.

Native same-user C fixture observes actual exec preserving start but changing
pidversion; invalid/stale token SIGKILL denied while worker survives, fresh TERM/
KILL succeeds and token fails after reap. Fault receipts verify token/metadata/
port/release/change/errors and no raw terminating calls. Review fixed fixture
post-reap cleanup ownership before later failure could reacquire reused PID.
Native identity/real packaged helper and actual agy Stop/root-crash all pass
through corrected signal path. This avoids unchecked PID-only final lookup, not
atomic exec/UID invariants, pidversion wrap or escaped-child discovery. Native
markerless escape blocker remains unchanged. Final38 suites/753 tests and all
type/quality/doc gates pass; no full-repo/browser/release/platform certification.
Source references: [signal return wrapper](https://github.com/apple-oss-distributions/xnu/blob/xnu-12377.121.6/libsyscall/wrappers/libproc/libproc.c#L487-L495),
[kernel signal checks](https://github.com/apple-oss-distributions/xnu/blob/xnu-12377.121.6/bsd/kern/proc_info.c#L3596-L3726),
[public task-name authorization](https://github.com/apple-oss-distributions/xnu/blob/xnu-12377.121.6/bsd/kern/kern_proc.c#L6029-L6112),
[audit token name-port query](https://github.com/apple-oss-distributions/xnu/blob/xnu-12377.121.6/osfmk/kern/task.c#L6417-L6436).

## Build-only helper package and escaped-child controls

Real build/package/tar extraction/passive app-root helper admission verifies the
source/binary manifest, checked TERM-resistant fixture SIGKILL drain and rejection
after binary tampering. No compiler runs at app startup, no agy/model inference
was used, no shared install changed. Native helper packaging is prepared, not a
hosted release/signing/production activation acceptance claim. ZIP/tar fixtures
verify extracted source bytes/binary digest0755; Windows native opt-in staging
rejects POSIX mode loss while default package behavior remains unchanged.

Read-only published Apple XNU inspection finds original-parent unique IDs survive
ordinary reparent but exec replacement can recompute them from current parent;
never-seen/reaped intermediary chains remain unresolved. SDK NOTE_TRACK/TRACKERR/
CHILD unsupported since10.5; NOTE_FORK lacks child PID and flags coalesce. These
are not universal lineage capture or atomic signaling. Published source examined
through12377.121.6 differs from native host13432.41.4, so no host-specific guarantee
is invented. Native scopes retain ancestry/marker ambiguity, not new SPI authority.

New C fixture barrier captures only the root before detaching child and root exit.
Marked self-exec child remains unowned and forces cleanup rejection without kill;
markerless worker survives after observed drain reports success. The supervisor
then identity-checks fixture cleanup. Tests deliberately record this G03 blocker.
Initial marked /bin/sleep control did not expose its marker in ps eww, so it was
not counted as a positive marker proof; corrected self-exec marker is explicitly
visible. Source-parent symlink and simulated Windows archive mode review failures
were corrected, not relabeled as valid support. No additional platform accepted.
Final worker now self-execs after reparent and acknowledges readiness; failed
metadata capture/checked-signal still awaits bounded worker exit and inherited
pipe drain. A capture-failure control prevents fixture cleanup from returning
while an untracked child still runs, without unchecked numeric signal fallback.

## Cold saved-session continuity follow-up

Exact macOS arm64 1.5.9 saved-auth research now proves two processes sharing only
the private native app-data directory can continue a synthetic conversation.
Process A records a random code in its prompt and answers with a long fictional
paragraph, then session-close/EOF/root/pipe/owned drain complete before process B
starts. B sends `session/resume {sessionId,cwd,mcpServers:[]}` and asks for the
previous code without including the code/transcript. Exact recall passes with no
tools, decisions or historical prose. Both production event decoding and usage
contribution validation run on the new turn. This is continuity, not active-turn
reattachment or interrupted-tool recovery.

The resume response has the same sessionId and current configOptions plus legacy
model/mode/account metadata; the helper returns only normalized configuration.
Native thought_level did **not** persist low: resume returned high. The corrected
probe revalidates/reapplies explicit model/low before prompting. Seed input8,791/
output222/total9,013; resumed input2,490/output29/cache-read6,752/total9,271.
Decreasing output plus exact per-turn sums confirms a resumed turn-local output
contribution in this scope, not cumulative usage or complete child/failed billing.

Static exact-build dispatch independently shows load enables historical replay
and resume disables it while advancing consumed saved steps. Both return the
NewSessionResult configuration shape. History can contain old pending tool states;
these are not live execution. Resume unreadability returns -32603 with `Failed to
read session <id>; retry, or load it with session/load`: this generic error is not
a unique missing-on-disk signature. No automatic fallback/new/prompt retry is
implemented. Production continuity/MCP and application lifecycle are still open.

Private initial contract receipt: saved-6ali5F; production helper/reapplied effort:
saved-5baWv5. An earlier bare-PATH preflight failed before any native/model work;
the absolute installed command corrected resolution. Raw response/account/log
material remains private. No full catalog/native browser/platform pass claimed.
Review exposed same-burst initial ownership/config drift and history during the
async resume-to-prompt gap. Metadata-only preparation guards now span config,
and synchronous set-response validation seals selected values before later frames.
Combined safe/drift/history fixtures never prompt on invalid transitions. Final
corrected native receipt is saved-ckZVOr: exact recall, effort reset then reapplied,
first drain before replacement, no history/replay and clean second drain. Output
185 then29; totals8,966/9,224 with6,742 cached-read on resumed turn. Earlier receipts
are controls for earlier code, not evidence for the final correction.

Continue policy clarification and use synthetic workspaces
to establish exact-response inference, native catalog/configuration, real event
and decision schemas, usage deltas, instruction/MCP fidelity, cold resume and
owned Stop/root-crash/descendant cleanup. Application browser/workflow/platform
acceptance remains separate from every primitive probe.
