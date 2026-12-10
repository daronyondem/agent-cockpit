# Google Antigravity status

**Installed Antigravity can now be selected for local text chat on macOS arm64
standalone builds.** Use your existing terminal installation/login; no second
CLI or VM is required. Script wrappers and non-macOS-arm64 platforms fail the
runtime check rather than silently running another harness.

In Settings, add a Google Antigravity CLI Profile using existing shared terminal
login. Save it, use Check login for one fresh quota-consuming verification, then
select that profile in a conversation. Choose its native model/effort explicitly.
Model discovery does not send a prompt or verify login. Selecting another model
discovers that model's actual effort choices; leaving effort unset uses its native
default. Saved unavailable choices remain visible until you explicitly change them.
Only a verified authentication-required response means signed out. Other check
failures report authentication as unknown with fixed repair/check guidance, not an
invented network, quota or model-entitlement diagnosis. Failed cleanup blocks new
checks until the server is restarted.
Some native models advertise no recognized effort setting. The UI does not borrow
another model's choices; Runtime default explicitly removes a saved effort override.
Settings discovery/login and both-client catalog preservation now have native tests
on macOS arm64, not certification of every listed model's access.
No configDir/auth-home isolation or Cockpit-managed login is supported. Never copy
credentials or install a similarly named npm package. Development checkout must
prepare the process helper during build; packaged releases stage it, not startup.

Stop awaits tracked native process cleanup before replacement, but is not a
security sandbox guaranteeing containment of unobserved detached children. Public
application-specific vendor policy remains unresolved, not a confirmed ACP ban.
Guided authentication, tool-free Memory, direct non-PNG media, goals, agents,
steering and plan execution remain unavailable. Install Doctor / Welcome can
passively discover standalone `~/.local/bin/agy` (`Login has not been checked.`)
and optionally install the latest official `darwin_arm64.json` standalone release
(verified by `sha512`) when missing without modifying shell profiles or overwriting
an existing binary. Settings CLI Updates (and the Chat Composer update popover)
passively check standalone `agy` version/manifest status and run `agy update` in
place just like Codex when a newer release is available, blocking updates whenever
Antigravity chat, processor, catalog or login-check work is active and draining
idle runtimes afterward. Native resumed effort is explicitly reapplied. A failed saved-session
resume does not replay history or create a new conversation automatically. Select
a replacement provider explicitly when needed.

Desktop and mobile display the full cache-inclusive token count and detailed
fresh-input/output/cache-read/cache-write breakdown, with context shown separately.
Antigravity pricing is unknown and shown as n/a, not zero cost. Supported command
Allow/Deny and single-select questions use the exact rendered choices. Queued
follow-ups stay paused after Stop/reload until you explicitly Resume; interrupted
commands are not replayed. These supported browser paths have scoped native tests,
not full background workflow or physical-device certification.

PNG images and OCR require a supported Gemini vision model (`gemini-4-neon`,
`gemini-4-carbon`, `gemini-4-hydrogen`, `gemini-4-argon`, or `gemini-3.8-flash`) on
macOS arm64. Upload the image explicitly; a path or URL in prose is not
native image input. Each turn accepts at most four PNGs, 5 MiB per image and 10 MiB
total, with at most 20 million pixels per image. OCR uses the selected invocation's
profile/model/effort without changing the saved chat selection. Original KB image
bytes are retained while visual JPEG/PDF/DOCX/PPTX conversion prepares downscaled
`.ai.png` siblings (`ANTIGRAVITY_KB_VISUAL_PROBE=1` / `--probe kb-visual`). Explicit owned-turn deliverables (binary tool resources, confined `file:` tool
links, tool-backed `<!-- FILE_DELIVERY:/abs/path -->` markers, and native
image generation/editing via Antigravity's built-in `image-generator` /
`generate_image` tool backed by `gemini-nano-banana-3` on Google Account login)
are persisted into the conversation's authorized artifact store (`--probe artifacts`,
`--probe imagegen`), while read-only Desktop and Mobile session history viewers
strip internal path syntax and support inline file previews (`--probe ui-history`).
Other direct chat image input formats and PDF/audio/video chat attachments remain gated.
The selected native desktop/mobile-view media scope now passes uploads, native and
cached OCR, newer draft preservation, immediate image replies, queued image reload
and automatic drain with retained selection. Pending questions still block composer
queue admission; the compatibility fixture seeds that queue through its API. This
does not certify physical devices or visual Office/PDF ingestion. Developer probe:
`ANTIGRAVITY_UI_PROBE=1 ANTIGRAVITY_UI_ASSETS_READY=1 ANTIGRAVITY_UI_SCOPE=media`
with `scripts/probe-antigravity-ui.ts`, after full Jest and both client rebuilds.

Explicit tool-enabled one-shot/sequential processors are supported on the same
reviewed native build. They require tool authorization, use an ephemeral ACP
session and one overall deadline, reject unknown human decisions/failed commands/
empty results and await cleanup. This exposes tool-enabled processor selection;
it does not alone certify every KB/Context/Routine workflow. Tool-free Memory remains
unavailable. Native development acceptance is the opt-in
`ANTIGRAVITY_PROCESSORS_PROBE=1` runner `scripts/probe-antigravity-processors.ts`.

KB text workflows now have actual native acceptance for Markdown and text-only
DOCX/PPTX/PDF conversion, sequential digestion/gleaning, dreaming/re-dreaming,
materialized entries/topics, real local embeddings and KB MCP search/revocation.
The new opt-in `ANTIGRAVITY_KB_PROBE=1` runner is
`scripts/probe-antigravity-kb.ts`. It requires existing Pandoc, LibreOffice and
local Ollama `nomic-embed-text`, uses isolated synthetic application data and
retains private failure evidence. Local PDF backup images are not Antigravity
image/OCR transport. Context and Routines have their separate acceptance below.

Workspace Context now has native scan/maintenance/scheduling acceptance. It reads
conversation/uploaded sources and accepted active Memory, updates context markdown,
preserves exact references/assets and retains unaccepted Memory after Stop/failure.
Stop requests cancellation; the active run owns native cleanup before fresh work.
Cleanup failure remains failed, not ordinary stopped success. Context edits or
an already-in-flight inbox deletion are not rolled back. Native developer probe:
`ANTIGRAVITY_CONTEXT_PROBE=1 ANTIGRAVITY_CONTEXT_EFFORT=high` with
`scripts/probe-antigravity-context.ts`.

Routines now have native proposal/install and manual/scheduled execution acceptance
on the same reviewed build. They use the selected profile/model/effort and existing
workspace opt-in, output/history and persistent-state files. A real one-minute
timeout retains partial files, withholds failed native-run notification and drains
owned native work before a fresh run. Native compatibility outreach is stubbed;
this is not a test of real Telegram delivery or full browser Routine interactions.
No user routines were activated or rescheduled. Developer acceptance uses
`ANTIGRAVITY_ROUTINES_PROBE=1` with `scripts/probe-antigravity-routines.ts`.

Strict tool-free research remains deferred. The tested custom-agent `tools:[]`
candidate retained native tools and hooks, and no outgoing model request was
captured. A clean exit or denied tool approval is not proof. Tool-free Memory
remains unavailable; no tool-enabled substitute or configuration bypass is used.
See [the research findings](../research/antigravity-restricted-processors.md).

## Developer compatibility checks

List the available research checks without launching `agy`:

```bash
npm run e2e:antigravity -- --list
```

Native execution requires explicit opt-in, exact reviewed 1.5.9 binary, macOS arm64
and (for model checks) an existing native terminal login. Select one scope:

```bash
ANTIGRAVITY_E2E=1 npm run e2e:antigravity -- --probe question
```

`--all` runs the catalog serially. Model checks consume native account quota;
no failed prompt is automatically retried. The command uses private scratch data
and does not install/update the CLI or force login/logout. Read-only catalog
listing is safe without login. Only `compatibility-report.json` is a sanitized
shareable summary; raw logs, captures and scratch folders remain private.

A failed/unknown cleanup retains the runner lock. Do not remove that lock blindly
or start another probe; verify the recorded owner and native cleanup first.
Passing research checks does not enable chat or certify full compatibility.
The `continuity` scope checks two synthetic prompts separated by owned process
drain/restart and saved-session resume; it does not reconnect an interrupted turn.
Developer release preparation can build/stage a verified macOS process helper;
normal app startup never requires Xcode. Packaging alone does not certify runtime
acceptance: markerless escape tests demonstrate why observed-process drain is not full
containment. See the spec's packaging/escape section for current limitations.
The `updater-lifecycle` scope observes normal anonymousACP for six10-second idle
windows without updates/model quota. A pass is finite nonmutation evidence, not
proof of stable updater suppression or production availability.
The `instructions` scope verifies native append delivery and refresh across
cold resume with two synthetic prompts. The `mcp` scope now passes narrow
native eager permissions, actual Memory/KB shims against synthetic local responses,
rotated tokens/endpoints and scratch AGENTS formatting after cold resume. The
earlier unknown-permission runs failed closed. The separate actual-application
probe verifies real Memory lexical/KB keyword searches and Memory token revocation
after reset, using the registered adapter. Broader write governance, KB token
revocation, semantic embeddings and instruction discovery remain unverified.
Never bypass unknown permission guards or infer processor support from chat MCP.
Process-restriction research blocks direct child creation and permits anonymous
ACP startup, but also blocks Antigravity's macOS keyring helper. Saved-login
session preparation fails before inference. It is not a usable chat workaround;
do not copy credentials or approve plaintext storage to bypass that restriction.

See the [implementation tracker](../design/antigravity-implementation-plan.md)
for current evidence and unresolved gates.
