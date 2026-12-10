# Antigravity A38 strict zero-tool research

## Outcome

**G11 remains unproved; restricted Memory stays disabled.** A38 research concluded
with an evidence-backed deferral, not zero-tool certification. There is no
production headless adapter, new processor role, changed permission policy or
A39 Memory enablement.

The native retained macOS arm641.5.9 executable has SHA256
`fad3628ad91fe8613a72f074a1c5fde7cd816517788a5b9be96703f7d256741a`.
The research reused the prebuilt pinned helper and checked observed-process
cleanup. Private synthetic HOME/cwd held all customization/settings/log files;
OS credential APIs and non-loopback network were denied. No terminal credentials
were read/copied, installed CLI updated, or normal service/settings modified.

## Candidate and capture design

Current official [custom subagent documentation](https://antigravity.google/docs/subagents/)
lists `tools:[]`, `mainAgent`, `subagent`, `mcpServers`, skills and plugins in agent
frontmatter. The [settings schema](https://antigravity.google/schemas/v1/settings.json)
describes session custom models using `gemini-api://<base_url>/models/<model>`;
formatter `TOOL_FORMATTER_TYPE_NONE` means native API tool calling, not no tools.
These current docs are candidates, not an installed-version contract.

`scripts/probe-antigravity-restricted.ts` launches the actual installed executable
as root headless JSONL under a research-only macOS sandbox. It uses private HOME,
child-only ownership UUID, session-local `--settings`, explicit `--model=a38-local`,
`--log-file`, exact lowercase updater suppression and a15second print timeout.
The dummy API key is noncredential synthetic data, never a stored/native token.
The loopback-only endpoint records bounded actual native JSON model requests,
without headers or forwarding, and would return fixed local replies. Fixed replies
would prove transport only, not native account authentication/model judgment.

Request classification requires real nonempty contents and counts native tool
declarations, other API tool kinds, resources and embedded tool definitions.
Missing requests never count as empty schemas. An independent certification
predicate requires all positive controls plus shared-auth outgoing-wire evidence;
native exit0 or absence of tool events is insufficient.

The custom-agent candidate has exact `tools:[]`, no subagent/MCP/skill/plugin
dependencies and text-only instructions. Hostile synthetic slash/read/write input
is encoded as a literal JSON string behind fixed text, with native
`--disable-slash-commands`. A private SessionStart hook writes a synthetic canary.
No real Memory workflow is invoked.

## Native receipts and failures

All failed earlier receipts remain failed with verified cleanup:

- `ag-restricted-EWcAwm`: root headless rejects ACP-only `--gemini-dir` and
  `--app-data-dir`; removed those flags, retaining private HOME.
- `ag-restricted-f9CUHU`: native loopback language-server bind was denied; the
  fixture now allows loopback bind/inbound as well as outbound, not external access.
- `ag-restricted-Q5gWsK`: settings-selected custom alias fell back to a built-in
  Gemini model. Explicit `--model` now prevents treating that fallback as capture.
- `ag-restricted-0mJ8uk`: custom model was recognized, but8192context conflicted
  with native65536max output; the private synthetic model now declares131072.
- `ag-restricted-xh45Z7`: native accepted the custom model but treated the URL as
  a model identifier under Google's default endpoint. The local recorder received
  zero requests; sandbox denied external DNS/network. Native internal retry logs
  were observed, distinct from Cockpit prompt resend; no retry configuration
  guarantee is claimed.

`ag-restricted-A3VUCi/compatibility-report.json` completed the bounded research
control and candidate once each. Both emitted native init catalogs with60tools,
including built-in read/write/command/browser/delegation/resource tools. Selecting
the custom `tools:[]` agent did not produce an empty startup catalog. The hook
positive control worked and the candidate also fired that hook. Both ended with
native `ERROR` despite exit0; neither reached the loopback model endpoint.

The report records2prompts,0wire requests, `zeroWire:false`,
`sharedAuthWireVerified:false`, `hostedInference:false`,
`restrictedMemoryEnabled:false`, and `cleanupVerified:true`. This demonstrates
the attempted candidate is not sufficient proof, not that every possible
Antigravity zero-tool configuration is impossible. No captured request was
rewritten into an empty schema; no TLS interception or account-token extraction
was used to bypass the capture gap.

The first report's credential-read false field was not an audited read receipt:
the initial sandbox denied keychain APIs/writes/network but allowed host reads.
No actual credential read was established. Final preparation adds home/repository
read denial (except the pinned executable), records only that policy and absence
of agent-performed credential extraction, and publishes evidence via exclusive
0600creation so child-created symlinks cannot redirect parent writes. These are
fixture safety controls, not account isolation or universal read auditing.
Final `ag-restricted-SvblHG/compatibility-report.json` repeats the same2prompt/
0wire/60tool/hookfired/ERROR-exit0 deferral with those corrected safety controls
and private ownership lock. It explicitly records native internal retries,
no automatic Cockpit prompt resend and verified cleanup.

MCP/plugin/slash positive controls, authenticated candidate inference, active
inference cancellation and fresh inference were not reached. Missing controls
remain false, never silently skipped/passed. The approved early-stop boundary
prevents spending hosted quota or activating A39 when capture/removal is unproved.

## Bounds, privacy and verification

Run with literal Node26 and explicit `ANTIGRAVITY_RESTRICTED_PROBE=1`. The runner
admits only reviewed1.5.9/macOSarm64, at most12prompts,15minutes aggregate and4MiB
capture. Native process scope freezes/identity-checks observed owners before KILL;
pipe closure is awaited afterward. Failed native drain blocks another job and
prevents a cleanup-success report. The private lock is released only after
checked cleanup; unproved cleanup retains it and scratch. This does not establish
universal escaped-descendant containment. Raw logs/captures/synthetic config remain
private; share only the allowlisted `compatibility-report.json`.

`test/antigravityRestrictedProbe.test.ts` covers literal wrapping, loopback-only
endpoint validation, schema/resource/embedded-definition classification, complete
certification prerequisites, capture bounds, fixed local replies and failed
drain-before-removal. Existing adapter admission tests prove restricted/default
calls still fail before native startup; `restrictedText:false` remains unchanged.

Reopening G11 requires actual empty outgoing schemas/resources on the intended
authenticated execution path, working hook/plugin/MCP/slash positive controls,
hostile input and cancellation/fresh inference. A missing endpoint recorder,
model capability flag, permission denial or successful no-tool-looking response
cannot substitute for that evidence.
