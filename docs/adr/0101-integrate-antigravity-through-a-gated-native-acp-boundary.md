---
id: 0101
title: Integrate Antigravity through a gated native ACP boundary
status: Accepted
date: 2026-11-14
supersedes: []
superseded-by: null
tags: [backends, cli-profiles, security]
affects:
  - src/contracts/cliProfiles.ts
  - src/contracts/backendCapabilities.ts
  - src/services/cliProfiles.ts
  - src/services/settingsService.ts
  - src/services/antigravityInstallation.ts
  - src/services/antigravityMigration.ts
  - src/services/antigravityUpdates.ts
  - src/services/cliUpdateService.ts
  - src/services/dataMigrationService.ts
  - src/services/installDoctorService.ts
  - src/services/backends/antigravityProtocol.ts
  - src/services/backends/antigravity.ts
  - src/services/backends/antigravityAdmission.ts
  - src/services/backends/antigravityArtifacts.ts
  - src/services/backends/antigravityImageSubagent.ts
  - src/services/backends/antigravityReadiness.ts
  - src/services/backends/antigravityTurn.ts
  - src/services/backends/antigravityShots.ts
  - src/services/backends/antigravityProcessorTurn.ts
  - src/services/backends/antigravityAttachments.ts
  - src/routes/chat.ts
  - src/routes/chat/uploadRoutes.ts
  - scripts/probe-antigravity-artifacts.ts
  - scripts/probe-antigravity-imagegen.ts
  - scripts/probe-antigravity-images.ts
  - scripts/probe-antigravity-install.ts
  - scripts/probe-antigravity-kb-visual.ts
  - scripts/probe-antigravity-media.ts
  - scripts/probe-antigravity-processors.ts
  - scripts/probe-antigravity-kb.ts
  - scripts/probe-antigravity-updates.ts
  - src/services/knowledgeBase/ingestion.ts
  - src/services/knowledgeBase/ingestion/pageConversion.ts
  - src/services/knowledgeBase/ingestion/pptxSlideRender.ts
  - src/services/knowledgeBase/digest.ts
  - src/services/knowledgeBase/dream.ts
  - src/services/backends/base.ts
  - src/services/workspaceContext/service.ts
  - scripts/probe-antigravity-context.ts
  - scripts/probe-antigravity-routines.ts
  - src/services/backends/antigravityNativeRuntime.ts
  - src/routes/chat/streamRoutes.ts
  - src/routes/chat/conversationRoutes.ts
  - src/services/kbSearchMcp/index.ts
  - src/services/memoryMcp/index.ts
  - scripts/probe-antigravity-chat.ts
  - scripts/probe-antigravity-mcp-application.ts
  - scripts/antigravityMcpGovernedProbe.ts
  - scripts/antigravityHistoryUiScenarios.ts
  - scripts/probe-antigravity-ui.ts
  - src/services/backends/antigravityRuntime.ts
  - src/services/backends/antigravityProcess.ts
  - src/services/backends/antigravityMacProcess.ts
  - src/services/backends/antigravityNativeHelper.ts
  - scripts/antigravity-process-inspector.c
  - scripts/antigravity-native-bundle.js
  - scripts/build-antigravity-native.js
  - scripts/probe-antigravity-packaging.ts
  - scripts/probe-antigravity-macos.ts
  - scripts/package-release.js
  - .github/workflows/release.yml
  - src/services/backends/antigravitySessions.ts
  - src/services/backends/antigravityContinuity.ts
  - src/services/backends/antigravityMcp.ts
  - scripts/antigravityMcpProbe.ts
  - src/services/backends/antigravityModels.ts
  - src/services/backends/antigravityAuthVerification.ts
  - src/services/backends/antigravityEvents.ts
  - src/services/backends/antigravityErrors.ts
  - src/services/backends/antigravityUsage.ts
  - src/services/backends/antigravityInteractions.ts
  - src/services/backends/antigravityQuestions.ts
  - scripts/antigravityCompatibility.ts
  - scripts/run-antigravity-compat.ts
  - scripts/antigravityUsageProbe.ts
  - scripts/antigravityContainmentProbe.ts
  - scripts/probe-antigravity-saved-auth.ts
  - scripts/probe-antigravity-updater.ts
  - scripts/probe-antigravity-updater-lifecycle.ts
  - scripts/antigravityUpdaterLifecycle.ts
  - scripts/probe-antigravity-native.ts
  - scripts/antigravityForkBoundary.ts
  - scripts/probe-antigravity-fork-boundary.ts
  - scripts/antigravityContinuityProbe.ts
  - web/AgentCockpitWeb/src/chat/resetProfiles.ts
  - docs/spec-antigravity.md
  - docs/design/antigravity-implementation-plan.md
  - docs/research/antigravity-capability-decisions.md
  - docs/user/antigravity.md
---

## Context

Google Antigravity provides an official local ACP server and headless JSONL, but
anonymous protocol availability does not establish eligible authentication,
process cleanup, strict processors or full application compatibility. Consumer
headless wrapping is explicitly unsupported upstream; broad access terms and
the external ACP invitation require clarification for Cockpit. Existing profile
defaults and legacy processor capability fallback could otherwise activate an
unverified new harness.

## Decision

Unattended tool-enabled jobs use dedicated ephemeral ACP ownership, not native
bypass-mode guesses, headless JSONL substitution or browser-question handling.
Explicit `allowTools:true` grants the reviewed exact once-only command/configured
MCP schema; correlate observed pending tool identity/input before a claimed reply
is answered. Unknown human interactions and failed/incomplete/empty results fail
the processor even if native termination otherwise succeeds. One overall deadline
and all-settled shutdown/cleanup barriers prevent replay or orphaned job admission.
Strict zero-tool Memory and complete application workflows need separate evidence.
Research A38 concludes with G11 unproved: the native custom-agent tools[] candidate
retains startup tools/hooks and the attempted local model endpoint provides no
outgoing request capture. Keep A39 deferred rather than substituting permission
denial, formatter flags or successful-looking text for tool-removal proof.

A40/A35 image input uses verified Gemini vision models (`gemini-3.8-flash`,
`gemini-4-hydrogen`, `gemini-4-carbon`, `gemini-4-neon`, `gemini-4-argon`) on
standalone macOS arm64 builds plus retained native image capability, not
catalog-name guesses or prompt file paths. Chat/OCR admission snapshots immutable
validated PNG bytes under the conversation root; processors prepare explicit
server-owned paths under the existing deadline, forward the verified model when
OCR/KB model is unset, downscale `.ai.png` siblings within `5 MiB`/`20M px`
(`ensureAiReadyImage`), and isolate headless LibreOffice profiles for visual
PDF/DOCX/PPTX/JPEG KB conversion (`probe-antigravity-kb-visual.ts`).
A41 explicit artifact delivery (`antigravityArtifacts.ts`,
`antigravityImageSubagent.ts`) emits verified `dataBase64` snapshots only from
completed owned-turn binary tool resources, confined `file:` links, tool-backed
`<!-- FILE_DELIVERY:... -->` markers, or trajectory-scoped `generate_image` /
`invoke_subagent` (`TypeName: "image-generator"`, projected as `ImageGen`)
outputs in `<HOME>/.gemini/antigravity-cli/brain/<sessionId>` (awaiting 1.5.9
background `image-generator` completion + wake-up text, isolating pre-turn
baselines, and checking image magic bytes), never arbitrary tool prose, remote
URLs or symlinks. A42 (`antigravityInstallation.ts`) discovers standalone
`~/.local/bin/agy` across CLI versions without auth claims and offers
non-overwriting `darwin_arm64.json` `sha512`-verified standalone installation on
macOS arm64 without shell-profile edits. A43 (`antigravityUpdates.ts`) provides
Codex-style managed CLI updates: passive Mach-O-first version/manifest checks,
enabled in-place `agy update` without blocking version cautions (marking Homebrew
paths `unknown`), `AGY_CLI_DISABLE_AUTO_UPDATE` stripped only on explicit `update`,
`hasActiveWork()` reservation across all Antigravity owners, and no-retry runtime
draining—paired with dynamic ACP `agentInfo.version` capture, `1.5.10+`
`mode -> 'default'` normalization, and `1.5.26+` `_meta.antigravity.eagerMcpServers`
/ `forceAllToolsEager: true` opt-in so CLI updates do not break chat, permissions,
or MCP tools. A30 (`sessionsModal.jsx`, mobile attachment/history hooks) preserves
drafts/completed uploads across reset and conversation switches and renders
stripped read-only file previews (`antigravityHistoryUiScenarios.ts`).

KB workflow verification preserves native processor strict completion without
turning legitimate zero-addition gleaning into an empty-result exception. The
shared glean contract uses an exact nonempty NO_ADDITIONAL_ENTRIES marker, while
nonmarker prose is invalid. No-retry synthesis cannot clear a pending batch from
empty operations alone. Existing partially valid operation application,
cooperative Dream Stop and re-dream wipe-after-preflight remain explicit; text-
only conversion/read/search/persistence evidence does not certify media transport.

Workspace Context uses its existing selected tool-enabled processor/run-owned
AbortSignal rather than a harness-specific path. A shared typed cleanup error
lets Context distinguish unproved native drain from ordinary user cancellation;
otherwise an aborted run would incorrectly erase the cleanup failure and report
stopped. Context Stop acknowledgement remains separate from processing/native
completion. Zero-source runs follow the same cancellation terminal boundary and
cannot deliberately promote aborted scans to completed cadence.

Routine workflows reuse existing opt-in authoring/proposal/execution/storage
infrastructure and the tool-enabled processor owner, not a harness-specific
coordinator or new Stop API. Cross-run continuity is ordinary persistent-state
files, not replayed native sessions. Compatibility execution uses an injected
outreach stub on every owning route; partial failed native work cannot justify
notification or a successful run. Real manifest-deadline and observed-drain
evidence stays separate from shorter processor or deterministic timer checks.
Scoped A37 native proposal/manual/scheduled/state/history/stuboutreach and real
minute-timeout/drain/fresh-run acceptance now passes. This does not authorize
normal Routine activation, transactional outreach or broader client/platform
claims. Review evidence remains version/platform scoped and the ADR Proposed.

The approved local-chat implementation registers `AntigravityAdapter` for the
installed, reviewed macOS arm64 `agy` 1.5.9 binary and shared terminal
authentication. Its cleanup contract is bounded, awaited teardown of
identity-checked observed work, with ambiguity/failure
admission barriers; it is not universal containment of detached unseen children.
This aligns scope with existing POSIX backends without weakening Antigravity's
stricter signal/ownership checks. The markerless escape regression remains an
explicit limitation, not a closed security gate. No VM or blanket no-fork policy
or credential copying is required. Public release/account-policy/platform
certification remains separate from user-authorized local integration. Guided
login, managed updates, processors,
media, goals, delegated agents and steering remain unavailable independently of
chat registration. Stable updater suppression remains a limitation: exact branch
controls and finite observations do not establish arbitrary-duration safety.

Preserve `antigravity` profiles and explicit local-chat selection while keeping
automatic default promotion unavailable. Use dedicated native ACP modules
without depending on other harness adapters. Keep configuration, implementation,
installation, authentication and model entitlement separate. Gate chat,
processors, interactions, media, goals, steering, pricing and each platform by
their own evidence. Preserve saved unavailable selections; never silently reroute
them. Cockpit-managed consumer OAuth remains unavailable pending policy
clarification; API-key and enterprise methods require independent verification.
Do not extract tokens, impersonate editors or use headless permission denial as
zero-tool proof.
Native personal OAuth/cached login for external ACP is explicitly documented;
the public Cockpit setup gate reflects unresolved application-specific terms,
not an established blanket ACP ban. Shared-login local chat and its fresh
nonce-only Check login do not certify account isolation or public eligibility.
Keep filesystem-only executable pins separate from launch authority; the native
factory admits only the reviewed build/platform and pins the executable before
launch. Historical unavailable-only foundations are not the current registration
policy. Build a versioned native process helper during development/release builds
and validate/stage its content/source manifest with the app. Helper admission must
be passive and release-local, never compiler/PATH/profile fallback. Packaging
does not certify escaped-child containment or additional platforms.

Stop shares one awaited drain between HTTP and native turn ownership, including
duplicate Stop requests, before stream terminal/finalization. Native cleanup takes
an ownership snapshot before root exit/reparenting, then sends identity-checked
`SIGSTOP` parent-first and verifies all live tracked owners are stopped before
checked `SIGKILL`. Resnapshot newly discovered children before termination;
never treat stopped state as drain. Sequential terminating signals alone were
rejected after native command-continuation failures. Cleanup/transport failures
retain admission barriers rather than becoming ordinary cancellation. The current
native app Stop/marker-absence/fresh-turn scope passes; historical primitive
Stop receipts do not certify this implementation.

Base native HTTP/WS chat, cold resume and command permission passed in their
local scopes. Actual application MCP Memory/KB search (`search`) and governed
write/revocation lifecycle (`governed`) both pass, including governed `memory_note`
(via a separate `restrictedText` Memory processor) + `kb_ingest`, workspace-disabled
`403`, settled-permission `409`, `<cwd>/AGENTS.md` + `systemPrompt.append` refresh,
router shutdown/restart port+token rotation, and Memory+KB `401` revocation across
reset/archive/delete/workspace-archive. Antigravity strict zero-tool Memory,
semantic embeddings, complete browser workflows and physical devices remain separate.
Full repository tests and selected native desktop/mobile text/selection/reload/
private-PM2 cleanup pass. Selected browser decisions/lifecycle/usage now pass
their exact outcomes; full background workflows/richer forms/physical devices
remain uncertified. Packaged macOS arm64 production startup (`probe-antigravity-macos.ts`)
passes via a local release archive (`--native-helper-dir`), real `install-macos.sh`
helpers, a unique current-user LaunchAgent and private `PM2_HOME` with shared
terminal `HOME`/Keychain credentials, `pm2 restart` + cold `session/resume`, and
Desktop `Stop agent` drain without install-time or startup compilation; public
release download, private Node bootstrap, new-login trigger, macOS x64 and
Ubuntu/Windows remain separate. Registration alone is not completed acceptance.

## Alternatives Considered

- **Terminal scraping or community bridges:** Rejected because the official ACP
  transport exists and avoids an additional private terminal/dependency boundary.
- **Generic cross-harness ACP refactor:** Rejected as prerequisite scope; existing
  native extensions and process/auth policies differ materially.
- **Immediately register a permissive adapter:** Rejected because docs/handshake
  cannot certify real inference, ownership, eligible accounts or workflows.

## Consequences

Browser lifecycle and usage acceptance is split into selected bounded native
scopes rather than expanding the backend's capabilities. Fixed-choice answers
retain rendered generation authority, and usage display gets an Antigravity
projection because the generic fallback omitted cache contributions. Reuse
browser-safe accounting contracts, not another provider's price identity.

- Saved data and existing harness defaults remain stable during staged delivery.
- Dedicated boundaries keep upstream drift and security policy testable.
- An explicitly selected configured profile can use local chat on the reviewed
  build/platform; it is never automatically promoted to a default or processor.
- Observed cleanup is awaited and failures block replacements, but unseen escapes
  remain a disclosed limitation. No VM, no-fork or credential-copy workaround is
  part of this local-chat contract.
- Native evidence and vendor clarification still gate public eligibility,
  additional capabilities and platforms; mocks and historical primitive receipts
  cannot certify current application/browser acceptance or authorize replay.

## References

- [Current specification](../spec-antigravity.md)
- [Implementation tracker](../design/antigravity-implementation-plan.md)
- [Vendor/native evaluation](../research/antigravity-acp-evaluation.md)
- [Current acceptance and independent deferrals](../research/antigravity-capability-decisions.md)
- [Shared contracts and ownership](0051-adopt-shared-contracts-and-logging-foundations.md)
