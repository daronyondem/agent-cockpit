# 4. Backend Services

Antigravity PNG preparation belongs in `backends/antigravityAttachments.ts`:
conversation upload-root for chat, explicit server-owned parents for processors,
no prose-path promotion. Reviewed1.5.9/gemini-3.8-flash and explicit native image
capability are required. PNG bytes use scoped non-symlink immutable regularfile
reads, decode/dimension/count/byte bounds and literal ACP blocks. HTTP chat checks
before history/start; OCR checks its uploadroot before using processor authority.
Native turn/processor prepare after configuration and recheck cancellation before
dispatch. Processor deadline includes preparation and cleanup; no automatic retry.
KB requests PNGsiblings while preserving originals. Other image models/direct
formats/PDF/audio/video/artifacts and strict Memory stay unavailable.

`BackendCleanupError` is the generic service-visible runtime-drain failure
boundary exported by the backend base module. Antigravity processor/turn cleanup
raises it after failed owned cleanup while retaining native admission barriers.
Workspace Context must propagate that typed failure and record failed even when
its caller AbortSignal is already aborted; ordinary cancellation still records
stopped. Context imports no harness-specific runtime to make this distinction.

Antigravity's prepared unattended APIs override both `runOneShot` and
`runSessionShot` through the dedicated `AntigravityShots` owner. Default/false
allowTools and attachments reject; approved jobs use explicit profile, native
default mode, correlated exact once-only command/current Cockpit MCP grants and
one deadline across startup/preparation/all prompts/cleanup. Failed tools,
unsupported human interactions or empty final output fail the call, no automatic
retry or inherited sequential transcript replay. Shutdown awaits all owners even
after one rejects, and failed processor cleanup blocks new native starts across
unique job IDs. Native processor proof enables explicit toolEnabled/sequential
roles; restrictedText/media stay false and no legacy processor fallback is used.

[← Back to index](SPEC.md)

Installed Antigravity local text chat is registered through dedicated native
owner/turn/adapter modules, specified in [spec-antigravity.md](spec-antigravity.md).
Readiness orchestration lives in `antigravityReadiness.ts`; safe typed local reasons
survive transport validation without exposing native RPC text/data. One fresh check
reuses its own catalog. All Antigravity owners (chat, idle cache, catalog,
processors and Check login) share `AntigravityAdmission` (`BackendCleanupError`)
failed-drain authority, wired by the application router and bound to
`AntigravitySessions`. Optional model metadata configures a
disposable session without inference, retains the original default model and offers
effort only for the confirmed selection. Missing effort controls remain absent.
Settings/catalog browser acceptance and full regression evidence are scoped in the
Antigravity specification; they do not verify entitlement to every offered model.
The initial scope requires reviewed macOS arm64/1.5.9 and shared terminal login;
identity pins, awaited scoped cleanup/failure barriers and no replay remain
mandatory. Processor/media/guided-login/install/update/goals remain independently
unavailable. This is not universal containment or public-policy certification.

---

## 4.1 ChatService

**File:** `src/services/chatService.ts`

**Constructor:** `new ChatService(appRoot, options)` — sets `baseDir` to `<options.dataRoot || appRoot/data>/chat`, creates `workspaces/` and `artifacts/` dirs synchronously at startup, initializes the workspace identity registry, and maintains an in-memory `Map<convId, workspaceId>` for fast lookup. `server.ts` passes `config.AGENT_COCKPIT_DATA_DIR`, so production installs can keep chat data outside replaceable app code while existing callers without `dataRoot` preserve the legacy `<appRoot>/data/chat` layout.

`ChatService` remains the public facade for conversation, workspace, memory, KB, Workspace Context, settings, queue, usage, artifact, workspace-archive, workspace-location, workspace-instruction, and worktree-isolation operations. Pure attachment helpers stay in `src/services/chat/attachments.ts` and are re-exported where legacy imports still expect them from `chatService.ts`; generated artifact persistence lives in `src/services/chat/artifactStore.ts` behind `createConversationArtifact`; workspace/session pathing, `index.json` and `session-N.json` reads/writes, and the convId→workspaceId lookup rebuild live in `src/services/chat/workspaceSessionStore.ts`; conversation sidebar listing and simple lifecycle/index mutations (`rename`, archive/restore, unread state, external session ID persistence) live in `src/services/chat/conversationLifecycleStore.ts`; message append/edit/pin operations, session history/message reads, and message-window/pinned-message projection helpers live in `src/services/chat/conversationMessageStore.ts`; session boundary mutation lives in `src/services/chat/sessionTransition.ts` and runs only under caller-held workspace locks; conversation option policy and title fallback/cutoff rules live in `src/services/chat/conversationPolicy.ts`; transcript Markdown rendering lives in `src/services/chat/transcriptMarkdown.ts`; conversation/session usage accumulation and per-backend usage buckets live in `src/services/chat/conversationUsageStore.ts`; workspace Memory pathing, snapshot/state JSON persistence, and consolidation audit files live in `src/services/chat/workspaceMemoryStore.ts`; Memory sidecar normalization lives in `src/services/chat/memoryMetadata.ts`; Memory lexical scoring lives in `src/services/chat/memorySearch.ts`; Memory capture merge, notes, lifecycle metadata, search delegation, and pointer text live in `src/services/chat/workspaceMemoryService.ts`; workspace KB pathing plus SQLite DB and PGLite vector-store caches live in `src/services/chat/workspaceKnowledgeStore.ts`; KB snapshot assembly and embedding-counter enrichment live in `src/services/chat/kbStateSnapshot.ts`; Workspace Context status-state normalization and recursive context markdown counting live in `src/services/chat/workspaceContextStatus.ts`; legacy conversation/archive and CLI-profile backfill migrations live in `src/services/chat/legacyMigrations.ts`; message-queue persistence and legacy queue normalization live in `src/services/chat/messageQueueStore.ts` behind the same public `getQueue`/`setQueue`/`clearQueue` methods; workspace archive summary/lifecycle persistence lives in `src/services/chat/workspaceArchiveStore.ts`; workspace file snapshots, checksum verification, safe extraction, product-trash cleanup, and default restore destinations live in `src/services/chat/workspaceSnapshotService.ts`; usage-ledger persistence/aggregation lives in `src/services/chat/usageLedgerStore.ts` behind `addUsage`, `getUsageStats`, and `clearUsageStats`; external Claude transcript usage import lives in `src/services/claudeTranscriptUsageImportService.ts` and feeds only the global usage ledger; usage-pricing defaults, estimation, and mutable overrides live in `src/services/usagePricing/` behind `getUsagePricingCatalog`, `saveUsagePricingOverrides`, and `clearUsagePricingOverrides`; stable workspace identity and legacy storage-key resolution live in `src/services/chat/workspaceIdentityStore.ts`; workspace Memory, KB, Workspace Context, and Workspace Routines enablement/settings flags live in `src/services/chat/workspaceFeatureSettingsStore.ts`; workspace-instruction compatibility detection and pointer-file creation live in `src/services/chat/workspaceInstructionStore.ts` behind the existing instruction facade methods; Git worktree probing/lifecycle commands live in `src/services/chat/worktreeIsolationService.ts`, while bulk enable/disable orchestration lives in `src/services/chat/worktreeIsolationToggle.ts` behind ChatService lock/confirmation handling. This keeps helper/store behavior testable without changing the service API.

Chat API route registration is split by domain. `src/routes/chat.ts` owns dependency construction, stream lifecycle orchestration, and route composition. Focused routers own status/settings (`statusRoutes.ts`), CLI profile metadata/auth (`cliProfileRoutes.ts`), conversation/session/queue CRUD (`conversationRoutes.ts`), stream send/input/abort/status (`streamRoutes.ts`), backend goal mutations (`goalRoutes.ts`), conversation uploads and workspace file delivery (`uploadRoutes.ts`), local directory picker routes (`filesystemRoutes.ts`), workspace archive routes (`workspaceArchiveRoutes.ts`), workspace location routes (`workspaceLocationRoutes.ts`), workspace instruction routes (`workspaceInstructionRoutes.ts`), workspace file explorer routes (`explorerRoutes.ts`), read-only workspace/conversation Git status/diff routes (`gitRoutes.ts`), workspace worktree-isolation status/toggle routes (`worktreeIsolationRoutes.ts`), memory routes (`memoryRoutes.ts`), Workspace Context routes including conversation-scoped context/reference/asset previews (`workspaceContextRoutes.ts`), Workspace Routines routes (`routineRoutes.ts`), and KB routes (`kbRoutes.ts`). Common Express helpers live in `src/routes/chat/routeUtils.ts`; goal lifecycle transcript formatting and runtime snapshots live in `src/services/chat/goalEventMessages.ts` so routes and stream processing persist the same `Message.goalEvent` shape. Runtime request validators and small shared response contracts live in focused files under `src/contracts/`; browser-safe wire types avoid importing server-only `src/types` where web/mobile clients use type-only references. Server-only type declarations live in declaration-only domain modules under `src/types/` and are re-exported through `src/types/index.ts`; contracts may import only that `../types` barrel, not deep type modules.

Conversation upload image normalization is owned by focused chat modules rather than `uploadRoutes.ts`. `src/services/chat/dngPreview.ts` is a pure TIFF/DNG parser for the supported baseline TIFF layout (`II`/`MM` endian markers, TIFF magic 42, 32-bit IFD offsets). It scans IFD0, linked IFDs, and SubIFDs up to a bounded depth, considers only single-strip JPEG preview candidates (`Compression=7` or JPEG SOI bytes) with non-linear-raw photometric interpretation and 8-bit-or-smaller samples, parses JPEG SOF dimensions without fully decoding pixels, trims at JPEG EOI when present, and returns the largest readable candidate. Linear raw subimages (`PhotometricInterpretation=34892`) are intentionally skipped; Agent Cockpit does not demosaic RAW sensor data for chat uploads. `src/services/chat/uploadImageNormalization.ts` applies this parser only to `.dng` uploads, writes `<original>.preview.jpg`, and caps the generated JPEG to `CHAT_UPLOAD_IMAGE_MAX_LONG_EDGE_PX = 2576` with `@napi-rs/canvas`/JPEG quality 92 when the embedded preview exceeds the cap. Other upload formats pass through unchanged. The generated JPEG sidecar is the only `AttachmentMeta` returned to clients for the upload, while the original DNG remains on disk until the sidecar is deleted. This decision is captured in [ADR-0083](adr/0083-extract-dng-embedded-previews-for-chat-uploads.md).

`uploadImageNormalization.ts` imports native canvas only after a DNG preview
exceeds the 2576px long-edge limit and actually needs resizing. Ordinary
uploads and already-small DNG previews do not initialize its native GC worker.
The resize/decoding behavior and stored preview format remain unchanged.


### Methods

| Method | Description |
|--------|-------------|
| `initialize()` | Runs migration if legacy `conversations/` dir exists, initializes/rebuilds `data/chat/workspaces.json`, assigns missing `WorkspaceIndex.workspaceId` values, assigns deterministic server-configured `cliProfileId` values to backend-only conversations, ensures matching settings profiles only for those newly migrated backend-only conversations, then builds the convId→workspaceId lookup map. Already-migrated conversations that reference a deleted server-configured profile stay in the missing-profile repair state instead of recreating that profile on every restart. |
| `createConversation(title, workingDir, backend, model?, effort?, cliProfileId?, serviceTier?, claudeCodeMode?)` | Creates or resolves a workspace identity for `workingDir`, writes the entry in that workspace index, and creates empty session-1.json. Falls back to `_defaultWorkspace`. Returns canonical `workspaceId` plus legacy `workspaceHash`. When `cliProfileId` is supplied without an explicit backend, resolves the profile from settings and stores the backend derived from `CliProfile.harness + CliProfile.protocol` (`claude-code + interactive` → `claude-code-interactive`; `claude-code + standard` → `claude-code`; other harnesses map directly). A conflicting explicit `backend` is rejected. When neither profile nor backend is supplied, resolves `settings.defaultCliProfileId` if present and derives the backend from that profile; otherwise it uses legacy `settings.defaultBackend` if present. If neither is configured, creation fails with a CLI-profile-required error instead of falling back to a provider. When only a backend is supplied, derives `cliProfileId` from the selected backend's physical server-configured profile and ensures settings contains it. If the workspace has `worktreeIsolation.enabled`, creates a conversation worktree and a session branch from `origin/main`, stores `checkout`, and returns `executionDir` alongside canonical `workingDir`. `model` is the optional model alias to persist. `effort` is the optional adaptive reasoning level; when unsupported by the chosen model it falls back to `high` if available, then the first supported level, or is dropped if the model has no effort support. `claudeCodeMode` is provider-specific; `"ultracode"` is stored only for Claude Code-family backends when the selected model supports xhigh, otherwise it is dropped. |
| `getConversation(id)` | Returns API-compatible object with messages, including `cliProfileId` when present, or `null`. |
| `listConversations(opts?)` | Scans all workspace indexes. Returns summaries sorted by `lastActivity` desc, each with canonical `workspaceId`, legacy `workspaceHash`, `workspaceKbEnabled` (defaults to `false` for legacy workspaces), and `cliProfileId` when present. Pass `{ archived: true }` to list only archived conversations; default returns active conversations only. Workspaces with `WorkspaceIndex.archive` are skipped unless `opts.includeArchivedWorkspaces` is true. |
| `resolveCliProfileRuntime(cliProfileId, fallbackBackend?)` | Loads settings and resolves runtime adapter identity. A present `cliProfileId` must exist and not be disabled; the returned `profile` is the CLI profile and `backendId` is derived from the profile's harness/protocol unless the profile is legacy and lacks `protocol`, in which case a compatible fallback backend can preserve old conversation records. Without a profile id, returns `fallbackBackend`, then `settings.defaultCliProfileId` / `settings.defaultBackend` if configured, deriving the physical server-configured profile through the backend-to-harness mapping when possible. Throws profile-specific errors for missing/disabled profiles and a CLI-profile-required error when no runtime is configured. |
| `resolveCliProfileRuntimeForSessionReset(cliProfileId, fallbackBackend?)` | Reset-only runtime resolver. It first uses `resolveCliProfileRuntime`; if the stored conversation profile is missing or disabled, it may recover by selecting the only enabled global CLI profile and returning that profile's derived backend. If no enabled CLI profiles exist, throws `CLI profile is required to reset this conversation because no enabled CLI profiles are configured...`; if multiple enabled profiles exist, throws an ambiguity error so the caller does not silently choose the wrong replacement. The reset route can bypass that ambiguity only when the request provides an explicit replacement `cliProfileId` and the stored profile already fails normal resolution. |
| `renameConversation(id, newTitle)` | Updates title in workspace index and sets `titleManuallySet: true` on the conversation entry. The flag locks the title against all subsequent automatic mutations (`addMessage` first-message snapshot, `generateAndUpdateTitle`, `resetSession` "New Chat" stamp), so a manual rename survives session resets. Returns full conversation or `null`. |
| `archiveConversation(id)` | Sets `archived: true` on conversation entry in workspace index. Returns `true` or `false` if not found. Files remain on disk. |
| `restoreConversation(id)` | Removes `archived` flag from conversation entry. Returns `true` or `false` if not found. |
| `setConversationUnread(id, unread)` | Toggles the `unread` flag on the conversation's index entry. `unread:true` writes `unread: true`; `unread:false` deletes the field (so the on-disk file stays lean for the common read state). No-op (returns `true`) when the entry already matches the requested state. Returns `false` when the conversation isn't found. The `unread` field is also surfaced in `listConversations()` summaries so the v2 sidebar can render the unread dot on first paint. |
| `deleteConversation(id)` | Removes from index, deletes session folder + artifacts, removes from lookup map. Works on both active and archived conversations. When the conversation has `checkout.mode === 'worktree'`, verifies the worktree is present and clean, removes it with `git worktree remove`, and blocks with a `WorktreeIsolationError` if it is dirty or missing. |
| `updateConversationBackend(convId, backend)` | Updates backend field in workspace index and, during the CLI-profile transition, updates `cliProfileId` to the matching server-configured profile. When the backend actually changes, clears `conversation.usage.contextUsagePercentage` and the active session's `usage.contextUsagePercentage` before persisting so a prior backend's context-window snapshot (e.g. Kiro's `14.45%`) can't leak into the new backend's top-bar chip. Clears stored `model`/`effort` when `modelSelectionCarriesOver()` reports a profile or harness change. |
| `updateConversationCliProfile(convId, cliProfileId, requestedBackend?)` | Resolves the profile, writes `convEntry.backend` to the profile's protocol-derived backend (or a compatible requested backend only for legacy profiles without an explicit protocol), writes `convEntry.cliProfileId`, and clears Kiro-style `contextUsagePercentage` when the effective backend changes. Clears stored `model`/`effort` unless the profile and harness are unchanged (`modelSelectionCarriesOver()` in `src/services/chat/conversationPolicy.ts`; a missing legacy profile ID counts as the backend's server-configured profile, and Claude Code standard/interactive protocols share a catalog), so a model ID from another catalog cannot reach the new harness. The chat route normally calls this only before the active session has messages; mid-session profile switching returns `409` unless the stored conversation profile no longer resolves, in which case `/message` and goal routes may call it as an explicit missing-profile repair. Those routes re-read the conversation afterwards before applying requested model/effort. |
| `updateConversationModel(convId, model)` | Updates model field in workspace index. Pass `null` to clear. Reconciles the stored `effort` against the new model: preserve if supported, otherwise fall back to `high` if available, then the first supported level, or clear if the new model has no effort support at all. |
| `updateConversationEffort(convId, effort)` | Updates effort field in workspace index. Pass `null` to clear. Preserves supported values; unsupported requests fall back to `high` if available, then the first supported level. |
| `updateConversationClaudeCodeMode(convId, claudeCodeMode)` | Updates the Claude Code-only session mode. Pass `null` to clear. `"ultracode"` persists only when the current backend resolves to the Claude Code harness and the current model advertises `xhigh`; unsupported model/backend combinations clear the field. |
| `addMessage(convId, role, content, backend, thinking, toolActivity, turn, contentBlocks, opts?)` | Appends to active session + updates index metadata. Auto-titles on first user message (session 1 only; post-reset sessions rely on LLM title generation), but skips the auto-title when `titleManuallySet` is true. `thinking` omitted if falsy. `toolActivity` omitted if falsy or empty array. `turn` ('progress'/'final') and `contentBlocks` (ordered interleaving of text/thinking/tool blocks — see Data Models → ContentBlock) are assistant-only; both are omitted for user/system messages. `contentBlocks` is the authoritative representation when present; `content`, `thinking`, and `toolActivity` are derived views kept for back-compat. `opts.streamError`, `opts.goalEvent`, and `opts.sessionRecovery` persist durable system/assistant metadata used by stream failure, goal lifecycle, and native-session recovery messages. |
| `createSessionRecoverySnapshot(convId, { backend, previousNativeSessionId, reason, messageLimit? })` | Writes `workspaces/{storageKey}/{convId}/session-recovery/session-N-latest.json` from the active Agent Cockpit session and returns the snapshot path/count metadata. `messageLimit` lets stream routes capture the transcript prefix before the current failed send is appended. Repeated failures for the same source session overwrite the stable `latest` file with a refreshed full prior discussion and increment `recoveryCount` based on prior recovery system messages. |
| `createConversationArtifact(convId, input)` | Persists backend-generated artifacts into `data/chat/artifacts/{convId}/` and returns a `ConversationArtifact`. `input` accepts either `sourcePath` (copied from disk) or `dataBase64` (decoded; data URLs are accepted), plus optional `filename`, `mimeType`, `title`, and `sourceToolId`. The helper sanitizes filenames, appends a MIME-derived extension when needed, collision-suffixes existing files, infers `kind`/`mimeType`, and returns `null` when the conversation id is unknown. Used by `processStream` for backend-neutral `artifact` stream events. |
| `updateMessageContent(convId, messageId, newContent)` | Truncates after target message, adds edited content as new message. |
| `setMessagePinned(convId, messageId, pinned)` | Updates `Message.pinned` on the active-session message and returns `{ conversation, message }`, or `null` when the conversation/message is missing. `pinned:true` stores `true`; `pinned:false` deletes the field. The mutation writes only the session file and intentionally does not change workspace-index activity metadata. |
| `generateAndUpdateTitle(convId, userMessage)` | Resolves the conversation's `cliProfileId` to a harness adapter, generates a new title via that adapter's `generateTitle()`, hard-cuts it to max 8 whitespace-separated words, and persists it. The clamp runs after the adapter (and after the fallback path) so every backend is bounded uniformly. Short-circuits before calling the adapter when `titleManuallySet` is true and returns the existing title — avoids both the wasted backend round-trip and clobbering a manual rename. The lock-internal write also re-checks the flag to defeat a rename landing concurrently with the adapter call. Returns the title or `null`. |
| `resetSession(convId, opts?)` | Archives active session (endedAt plus immediate fallback summary), creates new session, resets title to "New Chat" **only when the title is auto-managed** — when `titleManuallySet` is true the existing title is preserved across the reset. Before the session boundary, resolves a runtime through `opts.runtime` or `resolveCliProfileRuntimeForSessionReset`; if the stored conversation profile was deleted and exactly one enabled global CLI profile remains, the conversation is reassigned to that profile/backend so the reset can proceed. A reassignment to a different profile or harness clears the stored `model`/`effort` by the same `modelSelectionCarriesOver()` rule; an ordinary reset on the same profile keeps them. When multiple possible replacements exist, `POST /conversations/:id/reset` accepts an explicit replacement `cliProfileId`/`backend` only if the stored profile already fails normal resolution; valid stored profiles still reject reset-time profile switching. If the conversation owns a worktree, verifies it is clean, fetches `origin`, checks out a fresh session branch from `origin/main`, updates `checkout`, and records `branchName`/`baseRef` on the new session entry. Slow summary generation is not part of this method; the router enqueues a `session_summary` finalizer, and `generateAndStoreSessionSummary()` later patches the archived session entry. Clears the active-session summary metadata in the workspace index (`lastMessage: null`, `unread` removed, `lastActivity` bumped to reset time) so list views show the new empty session instead of the archived session preview. Also clears `conversation.usage.contextUsagePercentage` at the top of the reset so the old session's context-window snapshot can't persist onto the new (empty) session's chip. Returns `{ conversation, newSessionNumber, archivedSession }`. |
| `generateAndStoreSessionSummary(convId, sessionNumber, opts?)` | Reads an archived session file, resolves the requested backend/profile runtime, generates a backend summary, and patches that session's `summary` field in the workspace index. Returns the stored summary or `null` when the conversation/session no longer exists. Used by the session finalizer queue so reset does not wait on a one-shot backend call. |
| `getSessionHistory(convId)` | Returns sessions array with `isCurrent` flag and `summary`. |
| `getSessionMessages(convId, sessionNumber)` | Reads session file directly. Returns messages or `null`. |
| `sessionToMarkdown(convId, sessionNumber)` | Exports single session as markdown. |
| `conversationToMarkdown(convId)` | Exports all sessions as single markdown document. |
| `getWorkspaceInstructions(hash)` | Returns instructions string, empty string if unset, `null` if workspace not found. |
| `setWorkspaceInstructions(hash, instructions)` | Saves to workspace index. Returns string or `null`. |
| `getWorkspaceInstructionCompatibility(hash)` | Computes native CLI instruction-file coverage for the workspace. Detects `AGENTS.md` (Codex/OpenCode/harness-neutral), `CLAUDE.md` (Claude Code), and any `*.md` under `.kiro/steering/` (Kiro). Returns `WorkspaceInstructionCompatibilityStatus` or `null`. |
| `createWorkspaceInstructionPointers(hash)` | Creates missing compatibility pointer files without overwriting existing files. Missing `AGENTS.md` is created from existing `CLAUDE.md` and/or Kiro steering files; missing `CLAUDE.md` imports `AGENTS.md`; missing Kiro steering creates `.kiro/steering/agents-md.md` pointing at `AGENTS.md`. Returns `{ status, created }` or `null`. |
| `dismissWorkspaceInstructionCompatibility(hash)` | Stores the current status fingerprint on `WorkspaceIndex.instructionCompatibilityDismissedFingerprint` and returns the recomputed status. The fingerprint is derived from detected source paths + missing harnesses, so changes to instruction-file coverage invalidate the dismissal. |
| `getWorkspaceHashForConv(convId)` | Returns the legacy workspace hash for compatibility/debugging or `null`. New routing code should use `getWorkspaceIdForConv`. |
| `getWorkspaceIdForConv(convId)` | Returns canonical workspaceId or `null`. |
| `getWorkspaceIdForRef(ref)` | Resolves a workspaceId, legacy hash, or storage key to the canonical workspaceId, or `null` when unknown. Route fan-out uses this before comparing workspace refs against conversation workspace IDs. |
| `getWorkspaceStorageKey(ref)` | Resolves a workspaceId, legacy hash, or storage key to the on-disk storage folder key, or `null` when unknown. |
| `listWorkspaces(opts?)` / `getWorkspaceSummary(ref)` | Reads workspace indexes through `WorkspaceArchiveStore` and returns active/archived workspace summaries with path availability, archive metadata, conversation counts, and feature flags. `opts.archived` returns only archived workspaces; `opts.includeArchived` returns active and archived. |
| `isWorkspaceArchived(ref)` | Returns true when `WorkspaceIndex.archive` exists for the resolved workspace. Conversation creation uses this guard to return `workspace_archived` instead of reopening a retired workspace. |
| `archiveWorkspace(ref, request)` | Archives a workspace. `history_only` writes `WorkspaceIndex.archive`, records a concise final-learning summary under `archive/summary.md`, and leaves files alone. `file_snapshot` first calls `WorkspaceSnapshotService.createSnapshot()`, stores verified snapshot metadata, then optionally keeps, moves, or permanently deletes the original folder. Permanent deletion requires `confirmDeleteOriginal === "DELETE ORIGINAL"` even for internal callers. Cleanup errors are stored on `archive.originalCleanup.error` after the snapshot remains available. |
| `estimateWorkspaceSnapshot(ref, inclusionPolicy)` | Scans the current workspace folder and returns counts/bytes for a potential snapshot using `exclude_common` or `include_all`. Missing/non-directory workspace paths throw `WorkspaceSnapshotError`. |
| `restoreWorkspace(ref)` | Restores a history-only archive by clearing `WorkspaceIndex.archive`. The current workspace path must still exist; missing paths throw `workspace_path_unavailable` so the user can remap first. |
| `restoreWorkspaceFromSnapshot(ref, destinationPath?)` | Verifies the archived workspace has a verified snapshot, restores it into an empty destination, verifies restored file checksums, remaps the workspace location to that destination, and clears archive state. Without `destinationPath`, the destination is under `data/chat/restored-workspaces/`. |
| `deleteArchivedWorkspaceData(ref)` | Destructively removes retained Agent Cockpit data for an archived workspace: workspace storage, snapshots, matching product-trash entries, conversation artifact folders, lookup-map entries, and the identity-registry record. Active workspaces throw `workspace_not_archived`. |
| `getWorkspaceArchiveFinalizerTargets(ref)` / `completeWorkspaceArchiveFinalLearningPass(ref, error?)` | Supplies active-session targets for archive finalizers and updates the final-learning status after asynchronous finalizers finish or fail. |
| `getWorkspaceLocation(ref)` | Returns `{ workspaceId, workspacePath, legacyHash, previousPaths }` for a workspace reference. |
| `updateWorkspaceLocation(ref, workspacePath)` | Validates and persists a new absolute workspace path without moving the storage folder. Rejects missing/non-directory paths, path collisions with another workspace, and enabled worktree isolation for active workspaces. Archived workspaces may be remapped even if they have worktree-isolation metadata so a missing history-only archive can point at an existing folder before restore. The route layer also rejects active workspace turns and active Workspace Context processing before calling this method. |
| `getConversationExecutionDir(convId)` | Returns `checkout.executionDir` for worktree-isolated conversations, otherwise the canonical workspace path. Conversation-scoped file delivery, Git status/diff, stream send, goals, OCR, and memory capture use this helper whenever they need a runtime cwd. |
| `getWorkspaceWorktreeIsolationStatus(hash)` | Returns normalized status for Workspace Settings: Git availability, configured base/worktree paths, blockers, and per-conversation dirty/missing state. Archived conversations stay in the affected-conversations rows with `archived:true` because their worktrees can still block disablement. Non-Git workspaces return `available:false` with a blocker instead of throwing. |
| `setWorkspaceWorktreeIsolation(hash, { enabled, confirmedSessionReset })` | Enables or disables worktree isolation. Enablement requires explicit confirmation, a clean base checkout, `origin/main` after `git fetch origin`, and successful worktree creation for every existing conversation before the index is rewritten. Disablement requires explicit confirmation, clean base checkout, and clean/present worktrees; it removes worktrees and resets sessions back to shared-folder execution. Both paths run under the workspace index lock and throw structured `WorktreeIsolationError` blockers for dirty/missing/unavailable states. The route wrapper treats the bulk reset like per-conversation `resetSession`: it captures ending runtimes before the mutation, clears stale WS buffers, enqueues session-summary/memory/Workspace Context finalizers, revokes Memory/KB MCP tokens, and calls `adapter.onSessionReset(convId)` for every affected conversation so long-lived backend processes drop stale cwd/thread state. |
| `getWorkspaceDiscussionHistoryPointer(convId)` | **Synchronous.** Returns the workspace discussion-history pointer text or `null`. Prepended to the user message on new sessions. |
| `getWorkspaceMemoryPointer(hash)` | Returns a bracketed pointer block telling the CLI where the workspace's `memory/files/` dir lives on disk, or `null` when memory is disabled for the workspace. `mkdir -p`s `memory/files/` so the model never hits ENOENT on a brand-new workspace. Prepended to the user message on new sessions alongside `getWorkspaceContext`. |
| `saveWorkspaceMemory(hash, snapshot)` | Persists a `MemorySnapshot` to `workspaces/{storageKey}/memory/`. Only wipes and rewrites `memory/files/claude/` (Claude native captures); `memory/files/notes/` (memory_note writes + session extractions) is preserved across captures. The merged snapshot written to `snapshot.json` combines both directories and attaches lifecycle metadata from `memory/state.json`. Runs legacy migration before writing (any loose files at `memory/files/` root are moved into `claude/`). Creates/updates `state.json` with active workspace-scoped sidecar records for present files while preserving existing records for filenames that still exist. |
| `getWorkspaceMemory(hash)` | Loads the stored snapshot, reconciles it with any notes that may have been added since the last CLI capture, attaches lifecycle metadata from `memory/state.json`, and returns the merged view. Returns `null` if neither a stored snapshot nor any notes exist. Older workspaces without `state.json` get synthesized active workspace metadata in the response without forcing a read-time migration. |
| `searchWorkspaceMemory(hash, { query, limit?, types?, statuses? })` | Runs local BM25-style lexical search over the merged memory snapshot. Tokenizes name, description, type, filename, and content; boosts name/description by including them multiple times in the searchable text; adds explicit boosts for exact query matches in name/description/filename and for type matches from the query or caller type filter; then breaks equal-score ties by most recent memory metadata timestamp before filename. Returns scored `MemorySearchResult[]` with snippets and metadata. Defaults to `active + redacted` lifecycle states and excludes `superseded`/`deleted` entries. `limit` is clamped to 1-20. This layer does not use embeddings or the KB Ollama configuration. |
| `captureWorkspaceMemory(convId, backendId, cliProfile?)` | Resolves the workspace for `convId`, invokes the backend adapter's `extractMemory()` with the conversation execution directory when worktree isolation is enabled, and persists the result via `saveWorkspaceMemory`. Returns the raw adapter snapshot or `null`. Never throws — extraction/save errors are logged. |
| `addMemoryNoteEntry(hash, { content, source, filenameHint? })` | Writes a single memory entry into `memory/files/notes/` with a timestamped, slug-based filename (`note_<ts>_<slug>.md` or `session_<ts>_<slug>.md` depending on `source`). Calls `_refreshSnapshotIndex` so `getWorkspaceMemory` immediately reflects the write. Returns the relative path (`notes/<name>`). Used by the Memory MCP server handler and the post-session extraction path. |
| `replaceMemoryNoteEntry(hash, relPath, content)` | Rewrites one existing Agent Cockpit-owned `notes/*.md` memory file in place, validates the path stays inside `memory/files/notes/`, refuses `claude/*` and non-`.md` targets, calls `_refreshSnapshotIndex`, and returns `true` when the file existed. Used only by reviewed consolidation draft apply for normalize rewrites. |
| `restoreMemoryEntry(hash, relPath)` | Restores one superseded memory entry to active state without touching Markdown content. Rebuilds the current metadata index from the snapshot, clears the target entry's `supersededBy`, sets `status:'active'`, removes the target entry ID from any replacement entry's `supersedes[]`, rewrites `memory/state.json`, refreshes `snapshot.json`, and returns the restored metadata. Throws when the entry exists but is not currently superseded. |
| `patchMemoryEntryMetadata(hash, updates)` | Applies Agent Cockpit-owned metadata patches for existing memory files without editing the Markdown content. Supported patches include lifecycle `status`, `scope`, `sourceConversationId`, `supersedes`, `supersededBy`, `confidence`, and `redaction`. Rewrites `memory/state.json`, refreshes `snapshot.json`, and returns the patched metadata records. Used by governed `memory_note` writes to mark redacted entries and superseded predecessors. |
| `deleteMemoryEntry(hash, relPath)` | Deletes a single memory entry by its relative path (`claude/<name>` or `notes/<name>`). Validates the path stays inside `memory/files/` (throws on traversal) and refuses non-`.md` files. `notes/*` entries prune their `state.json` metadata on delete; `claude/*` entries leave a hidden `status:'deleted'` tombstone in `state.json` so later native CLI re-captures do not resurrect a user-deleted capture. Rewrites `snapshot.json` on success. Returns `true` if deleted, `false` if the file didn't exist. |
| `clearWorkspaceMemory(hash)` | Wipes every `.md` under `memory/files/claude/` and `memory/files/notes/`, then rewrites `snapshot.json` and `state.json` to reflect the empty state. Leaves the workspace's `memoryEnabled` flag untouched so the user can keep the feature on and start over. Returns the number of files deleted. Used by the "Clear all memory" button in Workspace Settings → Memory. |
| `saveMemoryConsolidationAudit(hash, audit)` | Writes manual-consolidation audit JSON under `memory/audits/consolidation_<timestamp>.json`. Audit records contain version, createdAt, summary, applied actions, skipped advisory/invalid actions, and optional applied/skipped draft operations. Consolidation audits never delete memory Markdown files; content rewrites are represented only when a reviewed draft apply performed them. |
| `getWorkspaceMemoryEnabled(hash)` | Returns the per-workspace Memory toggle (`WorkspaceIndex.memoryEnabled`). Defaults to `false` for legacy workspaces. |
| `setWorkspaceMemoryEnabled(hash, enabled)` | Persists the toggle to the workspace index. Returns the new value or `null` if the workspace doesn't exist. |
| `getWorkspaceKbEnabled(hash)` | Returns the per-workspace Knowledge Base toggle (`WorkspaceIndex.kbEnabled`). Defaults to `false`. |
| `setWorkspaceKbEnabled(hash, enabled)` | Persists the KB toggle to the workspace index. Returns the new value or `null` if the workspace doesn't exist. Independent of the Memory toggle. |
| `getWorkspaceContextEnabled(hash)` | Returns the per-workspace Workspace Context toggle (`WorkspaceIndex.workspaceContextEnabled`). Defaults to `false`. |
| `setWorkspaceContextEnabled(hash, enabled)` | Persists the Workspace Context toggle to the workspace index. Returns the new value or `null` if the workspace doesn't exist. Independent of Memory and Knowledge Base toggles. The route layer ensures generated files/instructions and starts the first scan asynchronously when a workspace transitions from disabled to enabled. |
| `getWorkspaceRoutinesEnabled(hash)` | Returns the per-workspace Workspace Routines toggle (`WorkspaceIndex.routinesEnabled`). Defaults to `false`. |
| `setWorkspaceRoutinesEnabled(hash, enabled)` | Persists the Workspace Routines toggle to the workspace index. Returns the new value or `null` if the workspace doesn't exist. Independent of Memory, Knowledge Base, and Workspace Context toggles. The route layer installs routine authoring files/instructions on enable and removes only the managed instructions block on disable. |
| `getWorkspaceContextSettings(hash)` | Returns normalized per-workspace Workspace Context settings from `WorkspaceIndex.workspaceContext`, or `{ processorMode:'global' }` when absent. Returns `null` if the workspace does not exist. |
| `setWorkspaceContextSettings(hash, settings)` | Normalizes and persists `WorkspaceIndex.workspaceContext`. Global mode drops CLI override fields; override mode keeps a valid enabled CLI profile and mirrors its protocol-derived backend into `cliBackend` or accepts a valid legacy backend. `scanIntervalMinutes` is rounded/clamped to 1..1440; `maintenanceIntervalHours` is rounded/clamped to 1..8760. Returns the persisted config or `null` if the workspace doesn't exist. |
| `listWorkspaceContextEnabledWorkspaceHashes()` | Scans workspace indexes and returns canonical workspace IDs with `workspaceContextEnabled: true` while skipping archived workspaces (the method name is legacy). Used by `WorkspaceContextScheduler` to discover enabled active workspaces. |
| `listRoutinesEnabledWorkspaceHashes()` | Scans workspace indexes and returns canonical workspace IDs with `routinesEnabled: true` while skipping archived workspaces. Used by `RoutinesScheduler` to discover enabled active workspaces. |
| `getWorkspaceContextDir(hash)` / `getConversationSessionFilePath(hash, convId, sessionNumber)` | Public path helpers for the Workspace Context store and conversation-session source files. |
| `getKbState(hash)` | Reads the per-workspace `KbState` from `knowledge/state.json`. Returns `null` when the workspace doesn't exist or when no state file has been written yet. |
| `saveKbState(hash, state)` | Persists a `KbState` to `knowledge/state.json`, bumping `updatedAt` to now. Creates the `knowledge/` dir on first write. Returns the persisted state. |
| `getOrInitKbState(hash)` | Returns the workspace KB state, creating and persisting an empty scaffold on first call for an enabled workspace. Returns an in-memory empty scaffold (not persisted) for disabled workspaces so the UI can render the disabled state without polluting disk. Returns `null` for unknown workspaces. |
| `getWorkspaceKbPointer(hash)` | Returns a bracketed pointer block telling the CLI where the workspace's `knowledge/` dir lives on disk, or `null` when KB is disabled. `mkdir -p`s `knowledge/entries/` so the CLI never hits ENOENT on a brand-new enabled workspace. Prepended to the user message on new sessions alongside the discussion-history and memory pointers. |
| `getKbRawDir(hash)` / `getKbConvertedDir(hash)` / `getKbEntriesDir(hash)` / `getKbSynthesisDir(hash)` | Public path getters exposing the per-workspace KB subdirectories (synchronous, no I/O). Used by `KbIngestionService` and the chat route handlers so they don't need to recompute workspace paths. |
| `getKbRawFilePath(hash, rawId)` | Async helper that looks up the stored `rawId` in `state.json` and returns the absolute path to `raw/<rawId>.<ext>` (using the persisted extension), or `null` if the entry or workspace doesn't exist. Powers `GET /workspaces/:workspaceId/kb/raw/:rawId`. |
| `searchConversations(query, opts?)` | Case-insensitive: checks title/lastMessage first, then deep-searches session files. Respects `{ archived, includeArchivedWorkspaces }` filters same as `listConversations`. |
| `getSettings()` | Returns settings from disk or defaults. Fresh defaults have no default backend/profile and an empty CLI profile list. Persisted legacy `defaultBackend` values are migrated in memory to a matching server-configured profile. If enabled profiles exist but no default is selected, the first enabled profile is promoted as `defaultCliProfileId`. Persisted Welcome setup account profiles (`setup-codex-account*`, `setup-claude-code-account*`) are migrated at this boundary by removing `configDir` plus auth-home env keys (`CODEX_HOME`, `CLAUDE_CONFIG_DIR`) and saving the stripped settings so stale private setup auth cannot survive. |
| `saveSettings(settings)` | Normalizes CLI profiles, keeps `defaultBackend` synchronized with a valid `defaultCliProfileId`, promotes the first enabled CLI profile when no default is selected, aligns Memory/KB/Workspace Context profile selections with legacy backend mirrors, clamps Workspace Context scan and maintenance intervals/concurrency, migrates legacy `contextMap` settings into `workspaceContext`, forces Kiro profiles to self-configured mode with no runtime overrides, strips setup account profile auth homes as described above, writes settings to disk, and returns the normalized settings. |

CoCo setup is delegated by `CliProfileAuthService` to `CortexAuth`, with focused
native connection/TOML, OAuth ownership, PTY and fresh-inference verification
modules. It reserves a shared auth home across profiles, keeps URL/code/state
out of saved events/settings, and clears handoffs before terminal cleanup.
Chat router shutdown awaits its drain of jobs and direct checks before the
server exits; native version/startup work receives the same abort signal.
With the registered CoCo chat adapter, complete enabled CoCo setup profiles use
the normal default-promotion policy; incomplete drafts remain ineligible and
existing explicit unrelated defaults remain intact.
See [the complete P4 contract](spec-cortex-code.md#shared-connection-and-authentication-setup-p4).

`src/services/cliProfileAuthService.ts` owns remote account-auth jobs for CLI profiles. It supports Codex, Claude Code and Grok Build account profiles plus the dedicated CoCo shared-home flow and shared self-configured Copilot login; other self-configured profiles are treated as already managed on the server, and Kiro remains unsupported until it has a safe dedicated profile/config directory. `profileWithAuthDefaults(settings, profileId)` looks up the profile and, when an explicit non-setup account profile has no `configDir`, assigns a deterministic directory under `data/cli-profiles/<slug>-<sha1>/` so future runtime spawns and the auth job use the same isolated home. For Welcome setup account profiles, the same helper removes stale `configDir`, `CODEX_HOME`, and `CLAUDE_CONFIG_DIR` values instead of assigning a private directory. `checkProfile(profile)` runs the harness status command (`codex login status` or `claude auth status --json`) with the profile command/env/config directory and returns availability/authentication status plus redacted output; Codex is exit-code based, while Claude Code parses the JSON status body and requires `loggedIn: true` so a logged-out exit-0 response does not become a false verified state. On Windows those commands are built from the shared CLI resolver, so installer-managed Codex uses `node.exe <installDir>\cli-tools\node_modules\@openai\codex\bin\codex.js ...` and installer-managed Claude uses the package `claude.exe` before any npm `.cmd` shim fallback. The route-level `/cli-profiles/:id/test` wrapper also asks the registered harness adapter for `getMetadata({ cliProfile })` so the profile-specific model catalog is warmed/read during the check, except for Copilot: its owned SDK check supplies native credential/catalog results, which static fallback metadata must not overwrite. `startAuth(profile)` starts one in-memory job per profile using `codex login --device-auth` or `claude auth login --claudeai`, captures redacted stdout/stderr/info/exit events, and leaves recent job snapshots pollable by ID. A running auth job has a 15-minute timeout; timeout marks it `failed`, records an actionable message, and sends `SIGTERM` to the login process. When the login process exits successfully, the service polls the harness status command before marking the job `succeeded`; Claude Code polling also requires `loggedIn: true`. Status timeout, nonzero status, or repeated logged-out Claude JSON leaves the job `failed` with the last redacted status output. `cancelJob(jobId)` marks a running job cancelled and sends `SIGTERM`; `shutdown()` closes admission, cancels running auth jobs, aborts active Copilot SDK checks and returns a promise that resolves after Copilot checks/login work and CoCo jobs/checks clean up. Shared shutdown waits for all owners to settle before propagating any cleanup failure; a failed Copilot login drain cannot release a still-pending CoCo drain. Closed admission is checked before dispatching CoCo status checks as well as other harness checks. Copilot checks first verify installation with `--version`, then distinguish native authentication from enabled-model catalog access; guided shared login is supported with a cross-profile reservation, native device command and fresh SDK verification. Separate account isolation remains unsupported. See the Copilot SDK runtime and guided auth sections below for its distinct process ownership, cancellation, timeout and cleanup-failure semantics.

`src/routes/chat/cliProfileRoutes.ts` also exposes Welcome/setup auth wrappers at `/cli-profiles/setup-auth/:harness/test` and `/cli-profiles/setup-auth/:harness/start` ([ADR-0060](adr/0060-use-cli-profile-auth-for-setup-login.md), [ADR-0064](adr/0064-use-system-cli-auth-for-welcome-setup.md), [ADR-0065](adr/0065-normalize-setup-profile-auth-homes-at-settings-boundary.md)). These routes intentionally do not call `profileWithAuthDefaults()`: for `codex` and `claude-code`, they reuse the first enabled system-home account profile for the harness or create a first-run account profile (`setup-codex-account` / `setup-claude-code-account`) without `configDir`, then delegate to `checkProfile()` or `startAuth()`. Existing setup profiles from earlier releases that still have generated auth homes are migrated by settings normalization and by the direct profile-auth helper before any check/job so Welcome auth uses the user's normal CLI home and matches terminal `codex` / `claude` behavior no matter whether the UI calls the setup-auth route or the direct profile route; setup-auth route selection also ignores non-setup account profiles that still have `configDir`, `CLAUDE_CONFIG_DIR`, or `CODEX_HOME` so explicit isolated profiles remain isolated. If the current default profile is that harness's server-configured profile, the created setup account profile becomes the default so the completed login is used by new conversations. On Windows, once system-home Claude Code auth verifies with `loggedIn: true`, `CliProfileAuthService` ensures the user's `%USERPROFILE%\.claude.json` contains `hasCompletedOnboarding: true`; this repairs the case where `claude auth status --json` succeeds but plain terminal `claude` still shows Claude Code's first-run login method selector. The onboarding write is skipped for isolated profiles with `CLAUDE_CONFIG_DIR`. `kiro` remains a `400` response because Kiro has no dedicated safe config-home override.

All methods are `async` except `getWorkspaceDiscussionHistoryPointer()`. `getWorkspaceMemoryPointer()` is `async` so it can `mkdir -p` the memory dir on first access.

### Native Session Recovery

Codex, Claude Code, Kiro, OpenCode, and Grok Build all persist opaque native session ids so later turns can resume the CLI's own conversation state ([ADR-0078](adr/0078-recover-missing-native-sessions-from-snapshots.md)). If a later resume/load/run reports that the native session is missing, Agent Cockpit treats it as recoverable instead of dead-ending the chat: the route supplies a `SendMessageOptions.sessionRecovery.createSnapshot()` hook, the adapter writes a refreshed recovery snapshot through `ChatService`, starts a new native session, and prepends a recovery instruction block to the current prompt.

The visible transcript receives one friendly system message: `Your previous harness session could not be resumed. Agent Cockpit recovered the conversation in a new session and will continue from the saved discussion context.` Paths, previous native ids, new native ids, raw error text, source session path/number, snapshot message count, and recovery count are stored only in `Message.sessionRecovery` metadata inside the session JSON. The internal `session_recovery` stream event is consumed by `processStream`; it is not forwarded as a browser wire frame. The retry prompt uses definitive language: the harness MUST read the snapshot file before answering and MUST use it as the prior-turn context source. When the same failure class repeats, the stable `session-N-latest.json` snapshot is overwritten with the latest complete prior discussion before another fresh native session is attempted.

### LocalAuthStore

**File:** `src/services/localAuthStore.ts`

`LocalAuthStore` owns the first-party single-owner auth state for the backend. It stores `owner.json` under `AUTH_DATA_DIR` (default `<AGENT_COCKPIT_DATA_DIR>/auth`) and writes it through `atomicWriteFile`, then chmods the file to `0600`. The directory is created with mode `0700`.

State shape:

```json
{
  "version": 1,
  "owner": {
    "id": "local-owner",
    "email": "owner@example.com",
    "displayName": "Owner User",
    "passwordHash": "scrypt$<salt>$<derived>",
    "createdAt": "2026-05-03T00:00:00.000Z",
    "updatedAt": "2026-05-03T00:00:00.000Z"
  },
  "policy": {
    "passkeyRequired": false
  },
  "passkeys": [],
  "recoveryCodes": [
    {
      "id": "uuid",
      "codeHash": "scrypt$<salt>$<derived>",
      "createdAt": "2026-05-03T00:00:00.000Z",
      "usedAt": "2026-05-03T00:00:00.000Z"
    }
  ]
}
```

Methods:

| Method | Description |
|--------|-------------|
| `hasOwner()` | Returns true when a valid owner state file exists. |
| `getOwner()` | Returns the owner record or null. |
| `getPolicy()` | Returns `{ passkeyRequired }`; throws `owner-missing` before setup. |
| `getRecoveryStatus()` | Returns `{ configured, total, remaining, createdAt }` for recovery-code health. |
| `listPasskeys()` / `getPasskeyByCredentialId(credentialId)` | Reads passkey metadata and stored credential public material. Lists are sorted by creation time descending. |
| `createOwner({ email, displayName, password })` | Creates the single owner. Fails when an owner already exists, when email/display name are blank or invalid, or when the password is shorter than 12 characters. Email is normalized to lowercase. |
| `verifyPassword(email, password)` | Verifies the submitted password against the stored scrypt hash with `crypto.timingSafeEqual`. Returns the owner on success, null on wrong credentials, and throws `owner-missing` when setup has not happened. |
| `regenerateRecoveryCodes(count?)` | Replaces all recovery codes with `count` new single-use codes (default 10, max 50), stores only scrypt hashes, and returns plaintext codes for one-time display. |
| `useRecoveryCode(code)` | Matches one unused recovery-code hash, marks it used, disables `passkeyRequired`, and returns the owner. Invalid or already-used codes return null. |
| `setPasskeyRequired(required)` | Updates policy. Enabling passkey-required throws `unsafe-policy` unless at least one passkey and one unused recovery code exist. |
| `createPasskey({ name?, credentialId, publicKey, counter, transports? })` | Stores verified WebAuthn credential public material with a display name and created timestamp. Duplicate credential ids and invalid inputs throw `invalid-input`. |
| `renamePasskey(id, name)` | Updates passkey display name; missing ids return null. |
| `updatePasskeyUsage(credentialId, counter)` | Updates authenticator counter and `lastUsedAt` after successful WebAuthn login; missing credentials return null. |
| `deletePasskey(id)` | Deletes a passkey; missing ids return null. Throws `unsafe-policy` instead of deleting the last passkey while passkey-required mode is enabled. |
| `resetOwnerAccess(opts)` | Local CLI reset helper. Can update owner identity/password, disable passkey-required mode, and regenerate recovery codes. |

The password and recovery-code hash format is `scrypt$<base64url salt>$<base64url derived key>`, using a 16-byte random salt and a 64-byte derived key. Plaintext passwords, setup tokens, and recovery codes after display are not stored in this file. Passkeys store only WebAuthn credential public material: credential id, public key, counter, transports, and timestamps.

### Durability primitives

Every JSON file ChatService writes (`workspaces/{storageKey}/index.json`, session files, the usage ledger, memory `snapshot.json`, and `workspaces.json`) goes through `atomicWriteFile` from `src/utils/atomicWrite.ts` — a sibling-tmp + `rename(2)` helper so readers never observe a torn file. `WorkspaceSessionStore` owns the atomic `index.json` and `session-N.json` file operations plus the startup convId→workspaceId lookup rebuild; `ChatService` delegates its private storage helpers through that store so existing public methods keep the same behavior while the storage boundary is directly testable. Read-modify-write methods that mutate a workspace index are wrapped in `_indexLock.run(workspaceId, ...)` (a `KeyedMutex` from `src/utils/keyedMutex.ts`) so concurrent mutators on the same workspace serialize FIFO and never lose updates; different workspaces run in parallel. Public workspace mutators normalize `workspaceId`, legacy hash, and storage-key refs to the canonical `workspaceId` before acquiring this lock, so mixed callers cannot clobber the same `index.json`. Extracted helpers that mutate conversation sessions or workspace worktree settings (`sessionTransition.ts`, `worktreeIsolationToggle.ts`) deliberately receive file/index dependencies from the facade and run only inside those caller-held locks; they do not create a second lock layer. `WorkspaceIdentityStore` also serializes registry mutations behind its own constant mutex key, rechecking path ownership inside the lock so overlapping creates or location remaps cannot assign the same `currentPath` to multiple workspace IDs. `UsageLedgerStore` owns the shared ledger mutex and serializes ledger read-modify-write operations under the constant key `'__usage_ledger__'`. `UsagePricingStore` owns a separate keyed mutex for `usage-pricing-overrides.json`; corrupt override files are logged and ignored without overwriting the user's file. `generateAndUpdateTitle` and `generateAndStoreSessionSummary` keep slow backend adapter calls **outside** the lock (only the persist step acquires it) so a hung backend can't stall other writes on the workspace. `initialize()`'s identity-store pass rebuilds a missing/corrupt workspace registry from workspace indexes, and the lookup-map rebuild catches `JSON.parse` failures per workspace, logs a warning, and keeps building — a single corrupt `index.json` degrades access to that workspace but cannot crash the server into a restart loop.

`src/services/streamJobRegistry.ts` applies the same atomic-write + keyed-mutex pattern to `data/chat/stream-jobs.json`, the chat router's operational registry for active CLI turns. The registry is not transcript history: it contains only accepted/preparing/running/abort-requested/finalizing jobs, and normal completion, explicit abort finalization, delete/archive cleanup, and startup reconciliation remove entries once a conversation message or terminal `streamError` is durable.

### Structured Logging

`src/utils/logger.ts` provides the server's structured logging foundation. It supports `error`, `warn`, `info`, and `debug` levels, reads the active threshold from `LOG_LEVEL` (default `info`), emits one line as `[level] message {json}`, and redacts metadata keys containing `token`, `secret`, `password`, `credential`, `authorization`, `cookie`, or `session` before writing. Child loggers attach stable bindings such as `{ subsystem: 'ws' }`.

The WebSocket server has started migrating diagnostic output to this logger. Connection lifecycle and operational events are emitted at `info`/`warn`/`error`; frame-level and stdin-length diagnostics are gated behind `debug`, and stdin content is not logged.

`src/services/streamJobSupervisor.ts` is the runtime owner layered on top of the registry. It owns the process-local `activeStreams` map, pending-send map, temporary `resettingConversations`/`resettingWorkspaces` sets, and state-transition helpers used by the router. `tryBeginSessionReset()` atomically rejects active/preparing/reserved conversations and returns a release callback; `tryBeginWorkspaceReset()` reserves one workspace until its release callback runs. Reservations are transient admission state, not durable stream jobs or browser stream frames. The router also checks workspace reservations when admitting chat/goal turns, and workspace guards check conversation reservations. `hasAnyInFlightTurn()` includes both reservation sets so CLI updates/restarts cannot race reset cleanup. `isResetting(conversationId, workspaceId)` distinguishes a reservation from an actual stream. Message/goal start/resume handlers return `503` with `Retry-After: 1` for reservations; active/preparing stream conflicts retain `409`. This avoids the desktop client treating a reset as an existing stream. Both clients preserve failed-send drafts and queued entries through their normal temporary-error path. `POST /conversations/:id/message` calls `beginAcceptedTurn()` before profile/context setup, records the saved user message id after `ChatService.addMessage`, and calls `markRunning()` once a runtime stream attachment owns the backend iterator. `processStream` calls supervisor finalization/completion helpers before persisting terminal backend/server errors or emitting terminal `done`. The abort path records `abortRequested` before calling the backend abort handle. Delete/archive call `cleanupRuntimeConversation()` so runtime abort, map detachment, and durable active-job deletion use one path. Graceful shutdown calls `prepareForShutdown()` to mark active/pending jobs `finalizing` with `Interrupted by server shutdown` and then detaches runtime maps without deleting those durable jobs, leaving startup reconciliation to persist the terminal `streamError`.

On startup, `server.ts` calls `chatResult.reconcileInterruptedJobs()` immediately after `chatService.initialize()` and before binding the HTTP port. Reconciliation scans active jobs that are not attached to this process's runtime maps. If the referenced user message still exists, it appends a single assistant `streamError` using the recorded terminal reason (`abortRequested` or `terminalError`) or the default `Interrupted by server restart` with `source:'server'`. If the user message was never saved, the job is removed without adding transcript noise. The path is intentionally idempotent: an already-final terminal `streamError` with the same message/source prevents duplicate markers.

`src/services/sessionFinalizerQueue.ts` owns post-reset/archive cleanup jobs whose outputs are useful but not required before the reset/archive HTTP response returns. It persists per-workspace jobs in `workspaces/{storageKey}/session-finalizers.json` using the same atomic-write + keyed-mutex pattern. Job types are `session_summary`, `memory_extraction`, and `workspace_context_conversation_final_pass`; statuses are `pending`, `running`, `retrying`, `completed`, and `failed`. `enqueue()` writes the job, de-duplicates by `(type, payload.source, conversationId, sessionNumber)`, and schedules processing without awaiting execution. `start()` recovers any `running` jobs back to `pending` after a server restart, then drains in the background with bounded concurrency and retries. The chat router's handler updates archived session summaries, mirrors/extracts workspace memory, and runs conversation-only Workspace Context final passes. If a Workspace Context final pass collides with another Workspace Context run, it throws so the queue retries later instead of blocking reset/archive.

### Worktree Isolation Service

`src/services/chat/worktreeIsolationService.ts` is a private ChatService helper
for Git-backed workspace isolation. It is intentionally not a general Git
facade; it owns only the lifecycle needed by the workspace setting:

- repository probing with `git rev-parse --show-toplevel`;
- clean checks with `git status --porcelain=v1 -z --untracked-files=all`;
- `git fetch origin` before enablement and session reset;
- `git worktree add -B <branch> <path> origin/main` for conversation checkout
  creation;
- `git checkout -B <branch> origin/main` inside an existing worktree for
  session reset;
- `git worktree remove <path>` for clean delete/disable cleanup.

Every subprocess call uses `execFile('git', args, { cwd })`, never shell
interpolation. Blockers are normalized into `WorktreeIsolationError` values
with machine-readable codes and optional file lists. The service rejects
dirty base checkouts before enablement/disablement and dirty conversation
worktrees before reset/delete/disablement so Agent Cockpit never discards local
changes. The default worktree parent is a sibling hidden directory named
`.agent-cockpit-worktrees/<repo-name>-<workspaceId>`.

Bulk enable/disable orchestration lives in
`src/services/chat/worktreeIsolationToggle.ts`: it creates every conversation
worktree before committing enablement, rolls back created worktrees in reverse
order on failure, aggregates dirty/missing blockers during disablement, advances
sessions through `sessionTransition.ts`, and writes the workspace index only
after the transition succeeds. `ChatService` still owns the public confirmation
check and runs the toggle helper under the workspace index lock.

Branch names are deterministic by conversation and session:
`ac/<conversationId-prefix>/session-<number>`. The branch belongs to Git, not to
the local worktree metadata; pushing it to GitHub behaves exactly like pushing
any other branch. The base checkout remains the canonical workspace path and is
not used for CLI execution while a conversation has `checkout.executionDir`.

### Workspace Context Injection

When a new CLI session starts, the router prepends up to three bracketed pointer blocks to the outgoing user message (not stored in the conversation's message list). The first is always present; the second is added only when Memory is enabled for the workspace; the third is added only when Knowledge Base is enabled for the workspace.

```
[Workspace discussion history is available at {abs_workspace_path}/
Read index.json for all past and current conversations in this workspace with per-session summaries.
Each conversation subfolder contains session-N.json files with full message histories.
When the user references previous work, decisions, or discussions, consult the relevant session files for context.]

[Workspace memory is available at {abs_workspace_path}/memory/files/
Contains .md files with YAML frontmatter (type, name, description) followed by body text.
Read these when the user references preferences, feedback, decisions, project context, or prior work style.]

[Workspace knowledge base is available at {abs_workspace_path}/knowledge/
- state.json: pipeline state (raw uploads, digested entries, synthesis status).
- entries/*.md: digested knowledge entries with YAML frontmatter (title, tags, source).
- synthesis/*.md: cross-entry synthesis (created by the Dreaming stage).
Read these when the user references documents they've uploaded, domain knowledge, or asks questions the digested entries may cover.]
```

These prefixes are **only added on new sessions**. On resumed sessions the CLI already has them in its conversation history from the original first user message, so the pointers remain visible to the model across `--resume` without re-injection. Memory-enabled resumed messages do prepend one short write-rule reminder: if `memory_note` fails or is unavailable, the CLI must not create/edit local native memory files (`MEMORY.md`, `memory/*.md`, `.claude/**/memory/*.md`, or similar) as a fallback, and must report that the Memory note was not saved with the tool error instead. This reminder keeps older resumed CLI sessions aligned when Memory MCP behavior changes without re-sending the full workspace pointer. The memory pointer is produced by `chatService.getWorkspaceMemoryPointer(hash)`, which returns `null` when memory is disabled and otherwise `mkdir -p`s `memory/files/` before returning so the model never hits ENOENT on a brand-new workspace. The KB pointer is produced by `chatService.getWorkspaceKbPointer(hash)` with the same "return null when disabled / `mkdir -p` when enabled" contract, targeting `knowledge/entries/`.

### Workspace Memory

CLI backends may have their own memory systems (e.g. Claude Code stores memory under `~/.claude/projects/{sanitized}/memory/`). Agent Cockpit captures that memory at the **workspace** level so it survives CLI switches, session resets, and fresh conversations. Non-Claude CLIs that don't have a native memory system instead write memory via an MCP tool (`memory_note`) that the cockpit exposes to them — see **Memory MCP Server** below.

Implementation ownership is split so `ChatService` stays the public facade: `workspaceMemoryStore.ts` owns raw path/file persistence, `memoryMetadata.ts` owns sidecar normalization and deterministic entry IDs, `memorySearch.ts` owns lexical BM25-style scoring and snippet extraction, and `workspaceMemoryService.ts` owns capture merge, notes, lifecycle metadata, search delegation, consolidation audit writes, and pointer text. These modules do not import `chatService.ts`; callers still use the same `ChatService` public methods.

Memory is **opt-in per workspace** via a toggle stored on `WorkspaceIndex.memoryEnabled`. When the toggle is off, every code path that would read or write memory (capture, watcher, injection, MCP addendum) is skipped, and the memory store stays inert. Toggling is done via the workspace Settings modal (Instructions + Memory tabs).

**On-disk layout:** `memory/files/` is split into two subdirectories that correspond to the two write paths:
- `memory/files/claude/` — Claude Code native captures. Wiped and rewritten every time `saveWorkspaceMemory` is called, so the directory always mirrors the current state of the CLI's extraction output.
- `memory/files/notes/` — Entries written via the `memory_note` MCP tool and by post-session extraction. Preserved across captures. Each file has a timestamped, slug-based name (`note_<ts>_<slug>.md` or `session_<ts>_<slug>.md`).
The merged snapshot (`memory/snapshot.json`) combines both directories so callers of `getWorkspaceMemory(hash)` see a single file list with a `source` field (`cli-capture | memory-note | session-extraction`) on each entry.
Agent Cockpit-owned lifecycle metadata lives in `memory/state.json`, a versioned sidecar keyed by the same relative filenames. Each state record stores `entryId`, `filename`, `status` (`active | superseded | redacted | deleted`), `scope` (`workspace | user`), `source`, timestamps, optional source conversation, optional supersession links, optional confidence, and optional redaction metadata. Current write paths persist records for files that exist; deleting Agent Cockpit-owned `notes/*` entries prunes their state record, while deleting mirrored `claude/*` entries retains a hidden `deleted` tombstone so future native CLI captures do not reintroduce the same file. `clearWorkspaceMemory` intentionally drops all records, including tombstones, because it is a full reset. Older workspaces without `state.json` still load because `getWorkspaceMemory` synthesizes active workspace metadata in returned `MemoryFile.metadata`, and the next memory write materializes the sidecar.

**Capture trigger (Claude Code):** On `POST /conversations/:id/reset`, after the session boundary is durable, the router enqueues a `memory_extraction` session-finalizer job when workspace Memory is enabled. The job resolves the ending conversation's CLI profile and calls `chatService.captureWorkspaceMemory(convId, endingBackend, endingProfile)` in the background. The ending backend's `extractMemory(executionDir, { cliProfile })` is invoked, where `executionDir` is the conversation worktree when worktree isolation is enabled or the canonical workspace path otherwise, and the resulting `MemorySnapshot` is persisted via `saveWorkspaceMemory` (which only wipes the `claude/` subtree, preserving notes). Capture is best-effort and retried by the finalizer queue; extraction or persistence errors are logged and never block the reset response. For Claude Code profiles with `configDir`, memory is read from `<configDir>/projects/...` instead of `~/.claude/projects/...`; Claude Code's adapter canonicalizes Git worktrees back to the base repo path so all worktrees for one repository share native memory.

**Post-session extraction (all backends):** The same `memory_extraction` finalizer then calls `memoryMcp.extractMemoryFromSession({ workspaceHash, conversationId, messages })` with the archived transcript for every backend (including Claude Code). The `workspaceHash` property name is legacy; current jobs pass the canonical `workspaceId` in that field. This spawns the globally-configured Memory CLI via `runOneShot` with a prompt that lists existing memory entries (for dedup context) and asks the CLI to extract any new durable memories. The CLI is expected to reply with either `NONE` or one or more frontmatter markdown entries separated by `===` delimiters. Before persistence, each extracted entry is passed through the same deterministic memory redaction used by governed `memory_note` writes; redacted extracted entries are saved with placeholders and receive `metadata.status:'redacted'` plus `metadata.redaction[]` reasons. Each new entry is then written to `notes/` via `addMemoryNoteEntry(hash, { source: 'session-extraction', ... })`. Claude Code still receives its native `captureWorkspaceMemory` first so explicit `#` saves are mirrored to `claude/`; extraction runs on top to catch incidental durable facts mentioned conversationally. When extraction saves entries, it emits a refresh-only `memory_update` (`sourceConversationId:null`, `displayInChat:false`) so Memory surfaces can refresh without adding a synthetic Memory bubble to any chat transcript. This path is best-effort and swallows all errors inside the extraction service; queue-level failures retry the whole memory finalizer.

**Real-time capture (MemoryWatcher):** Session-reset capture misses memories written during long sessions if the browser is closed before the user resets. To close that gap, `src/services/memoryWatcher.ts` wraps `fs.watch()` on the backend's memory directory and re-captures into workspace storage whenever a `.md` file changes. The router (`createChatRouter`) owns one `MemoryWatcher` instance. When a message is sent and a WebSocket is connected for the conversation, the router calls `adapter.getMemoryDir(executionDir, { cliProfile })`; if a directory is returned, `memoryWatcher.watch(convId, memDir, onChange)` is invoked alongside `processStream`. The `onChange` handler calls `chatService.captureWorkspaceMemory(convId, backendId, cliProfile)` — the same code path as session-reset capture — so there is a single write path into workspace memory storage. Change events are debounced (500ms default) to collapse bursts from Claude Code's extraction agent into a single re-snapshot. Non-`.md` files are ignored. The watcher is scoped to a processStream's lifecycle: it is unwatched in `processStream`'s `onDone` callback, in the `processStream().catch` branch, on `DELETE /conversations/:id`, on `PATCH /conversations/:id/archive`, and via `memoryWatcher.unwatchAll()` in `shutdown()`.

**`memory_update` WebSocket frame:** After each successful re-capture, the router emits a lightweight `memory_update` `StreamEvent` to every connected conversation in the same workspace: `{ type: 'memory_update', capturedAt, fileCount, changedFiles, sourceConversationId?, displayInChat?, writeOutcomes? }`. `changedFiles` is computed by maintaining a per-conversation `Map<convId, Map<filename, fingerprint>>` in the router (`memoryFingerprints`) for the conversation whose stream triggered the watcher; fingerprints are a cheap `length:hash` of the first 256 chars of file content (djb2). The diff returns any filename whose fingerprint changed or didn't exist in the previous frame. The map is cleared in every unwatch path (`onDone`, `.catch`, delete, archive, shutdown) so a re-watched conversation starts fresh and reports all files as changed on the first capture. The snapshot is still persisted even when no conversation in the workspace is connected, but no live frame fires in that case. Manual memory delete/clear/consolidation, `memory_note`, post-session extraction, and Workspace Context maintenance consumption use the same workspace-scoped live fan-out. Conversation-visible writes (`MemoryWatcher` and `memory_note`) set `sourceConversationId`; `broadcastMemoryUpdate()` sends `displayInChat: true` only to that source conversation and `false` to other same-workspace recipients, so idle chats refresh silently instead of accumulating Memory bubbles. Manual delete/clear/consolidation, post-session extraction, and Workspace Context maintenance consumption send refresh-only frames with `displayInChat: false`. `memory_note` governed writes include `writeOutcomes` describing `saved`, `redacted_saved`, `superseded_saved`, `skipped_duplicate`, or `skipped_ephemeral` decisions; skip-only outcomes use `changedFiles: []` so the source chat can explain the decision without implying a file changed.

**Memory panel:** V2 handles `memory_update` in `web/AgentCockpitWeb/src/streamStore.js` by dispatching an `ac:memory-update` browser event for workspace surfaces and appending a synthetic in-memory message with `role: 'memory'` only when the frame has `displayInChat: true`. The synthetic message carries `{ capturedAt, fileCount, changedFiles, sourceConversationId, writeOutcomes }` metadata, is client-side only, is not persisted to backend session files, and does not survive a page reload or conversation switch. `web/AgentCockpitWeb/src/shell.jsx` renders it through `MemoryUpdateBubble`, an in-feed memory card with an expandable changed-file or governed-outcome preview and a **View update** action. Clicking the action opens `MemoryUpdateModal`, which fetches `GET /workspaces/:workspaceId/memory`, filters the current snapshot by `changedFiles`, and shows changed memory entries plus any governed write outcomes. The modal's **View all memory items** action opens `WorkspaceSettingsPage` directly on the Memory tab.

The full Memory tab listens for `ac:memory-update` while open and silently refetches the Memory snapshot when the event workspace reference matches; it groups files by type, supports per-entry expansion, exposes delete / clear-all actions, renders search + type/status filters, and exposes superseded-row **Restore**. The removed Memory Review user workflow is not rendered in the tab, composer, or shell. Former review endpoints return `410` and Workspace Context maintenance is the automatic cleanup path for accepted active Memory entries.

**Read access (pointer + search tool, not dump):** On `POST /conversations/:id/message` for a new session, the router calls `chatService.getWorkspaceMemoryPointer(hash)` and prepends the returned bracketed block to the outgoing user message alongside the existing workspace discussion-history pointer from `getWorkspaceContext(convId)`. The pointer is a 3-line text block that names the absolute path to `memory/files/` and tells the CLI to read its `.md` files when the user references preferences, feedback, decisions, project context, or prior work style. Gated on `getWorkspaceMemoryEnabled(hash)`: when the toggle is off, the pointer is skipped entirely. The memory **content** is never serialized into the system prompt — the CLI reads the files on demand via its own file tools, so (a) resumed sessions keep access because the pointer lives in the CLI's conversation history from the first user message, (b) mid-session additions (notes written from another tab via `memory_note`) are visible on the very next turn because each read fetches fresh content, and (c) the static token cost per spawn is bounded by the pointer length rather than the memory size. For every backend (Claude Code included), an additional **Memory MCP addendum** is appended to the system prompt that teaches the CLI to use `memory_search` for targeted recall and call `memory_note` when it encounters durable facts. That addendum also forbids falling back to native/local memory-file writes when `memory_note` fails; the chat route repeats this specific write-failure rule on resumed memory-enabled messages so stale CLI sessions do not save to native files after a Memory MCP processor failure. See the Memory MCP Server subsection below.

### Memory MCP Server

**File:** `src/services/memoryMcp/index.ts` (router + factory) and `src/services/memoryMcp/stub.cjs` (stdio shim).

Exposes `memory_search` and `memory_note` MCP tools to every CLI backend. `memory_search` gives CLIs targeted read access to relevant memory without dumping the whole store into the prompt. `memory_note` lets CLIs persist durable memory into workspace storage. Kiro has no native memory system; Claude Code does (via `#`) but gets both tools too, so incidental durable facts mentioned conversationally are still captured and future turns can retrieve them consistently.

**Architecture:**
1. **Stub (`stub.cjs`)** — A dependency-free CommonJS Node script that implements the minimal MCP protocol (`initialize`, `tools/list`, `tools/call`) over stdio. It exposes `memory_search({ query, limit?, type?, status?, include_content? })` and `memory_note({ content, type?, tags? })`, forwarding `tools/call` invocations to Agent Cockpit's HTTP endpoints over localhost via `X-Memory-Token`. `status` is scoped to `active` (default, active + redacted) or `all` (also include superseded/deleted) so CLIs can intentionally inspect historical memory without exposing the detailed lifecycle filter surface. The stub is spawned by the CLI's MCP host (Kiro's ACP `mcpServers` field, or Claude Code's `--mcp-config` flag) as `node <stub.cjs>` with `MEMORY_TOKEN`, `MEMORY_ENDPOINT`, and `MEMORY_SEARCH_ENDPOINT` in its env. For non-2xx note responses, the stub preserves the server-provided `message`/`error` text and returns an MCP tool result beginning with "Memory note was not saved" so hidden `memory_note` failures are readable in the chat/tool outcome.

2. **Session registry** — `createMemoryMcpServer` maintains an in-memory `Map<token, { conversationId, workspaceHash, createdAt, activeChatProfile? }>` and a reverse `Map<convId, token>`. The `workspaceHash` property name is legacy; current route callers pass `workspaceId`. `issueMemoryMcpSession(convId, hash, { activeChatRuntime? })` is **idempotent per conversation**: if a token is already cached for the same `{convId, workspaceHash}` pair, it is returned unchanged and the active chat profile metadata is refreshed; otherwise a fresh 24-byte hex token is minted and stored. Idempotency is load-bearing — the chat route calls this on every message, but the MCP stub is only spawned once per CLI session and captures its bearer token from its spawn-time env forever. Minting a fresh token on every message would revoke the live token the still-running stub is holding, causing subsequent `memory_search`/`memory_note` HTTP calls to fail with `401 Invalid or missing memory token`. Token rotation only happens at real lifetime boundaries: `revokeMemoryMcpSession(convId)` is called on session reset, conversation delete, and workspace identity change. The optional active chat profile metadata is used only to explain Memory processor failures when the Memory CLI profile differs from the chat runtime profile.

3. **Search endpoint** — `POST /api/chat/mcp/memory/search` (mounted under the chat router at `/mcp/memory/search`). The handler validates `X-Memory-Token`, checks `getWorkspaceMemoryEnabled(hash)`, validates non-empty `query`, clamps `limit` to 1-20, optionally filters by type, maps `status:'active'` to active + redacted and `status:'all'` to active + redacted + superseded + deleted, and calls `chatService.searchWorkspaceMemory`. Results include filename, entry ID, type, source, lifecycle status, score, snippet, and content unless `include_content:false` is passed. Content returned through MCP is capped at 4000 characters with a `truncated` flag. Search is local BM25-style lexical matching and does not use embeddings/Ollama.

4. **Write endpoint** — `POST /api/chat/mcp/memory/notes` (mounted under the chat router at `/mcp/memory/notes`). The handler:
   - Validates `X-Memory-Token` against the session registry (`401` on mismatch)
   - Enforces `getWorkspaceMemoryEnabled(hash)` (`403` if disabled)
   - Deterministically redacts secret-looking raw note content before it is sent to the Memory CLI. The current detectors cover private-key blocks, Authorization bearer/basic values, common API token prefixes (OpenAI, GitHub, Slack, AWS access keys), `password`/`secret`/`token`/`api_key` assignments, and Luhn-valid payment-card numbers. Redacted writes are annotated in `memory/state.json` instead of preserving the original sensitive value.
   - Loads the current merged snapshot for dedup and supersession context
   - Resolves the **Memory CLI profile** from `Settings.memory.cliProfileId` (falling back to legacy `Settings.memory.cliBackend`, then `settings.defaultBackend`)
   - Calls the adapter's `runOneShot(prompt, { model, effort, workingDir, timeoutMs: 90s, cliProfile })` with a prompt template that lists existing entries and asks the CLI to reply with exactly one JSON decision object: `saved`, `skipped_duplicate`, `skipped_ephemeral`, `redacted_saved`, or `superseded_saved`. `workingDir` is resolved from the session conversation's `executionDir`, then `workingDir`, and finally the server cwd if the conversation path is unavailable; only existing directories are passed so a stale global default workspace cannot break Memory MCP note governance. Legacy `SKIP: <filename>` and frontmatter-only responses are still accepted for compatibility.
   - On skip decisions, returns `{ ok, skipped, outcome }` and emits a `memory_update` frame with empty `changedFiles` plus `writeOutcomes`. On saved decisions, writes the entry via `addMemoryNoteEntry(hash, { content, source: 'memory-note', filenameHint })`, patches `memory/state.json` with `sourceConversationId`, redaction metadata, and supersession links as needed, returns `{ ok, filename, outcome }`, and emits a workspace-scoped `memory_update` WS frame to connected conversations in the same workspace.
   - Keeps Memory MCP bearer/session auth failures, disabled-workspace failures, processor configuration failures, processor CLI auth failures, processor runtime failures, and processor bad-output failures distinct. Invalid/missing `X-Memory-Token` stays `401 { error: "Invalid or missing memory token" }`; disabled workspaces stay `403`; processor profile resolution/adapter availability returns `500` with `code:"memory_processor_unavailable"`; `runOneShot` authentication-looking failures return `502` with `code:"memory_processor_auth_failed"`; other `runOneShot` errors return `502` with `code:"memory_processor_runtime_failed"`; empty/invalid processor output returns `502` with `code:"memory_processor_bad_output"`. Processor failure responses include `message`, `statusLabel`, and a redacted `memoryProcessor` snapshot with Memory profile/backend, active chat profile/backend when known, mismatch flag, timestamp, and sanitized error text. Credential-looking paths and token values are redacted before returning or persisting error details.
   - Persists the last known processor status at `Settings.memory.lastProcessorStatus` ([ADR-0053](adr/0053-persist-memory-processor-status.md)). Successful write/skip decisions store `last_succeeded`; processor failures store the classified status plus redacted error details. Settings uses this status to show whether the selected Memory processor last succeeded, failed authentication, was unavailable, failed at runtime, or returned bad output.

5. **Consolidation endpoints** — workspace routes call `memoryMcp.proposeMemoryConsolidation(hash)`, `memoryMcp.applyMemoryConsolidation(hash, { summary, actions })`, `memoryMcp.draftMemoryConsolidation(hash, { action })`, and `memoryMcp.applyMemoryConsolidationDraft(hash, { summary, draft })` for low-level manual consolidation actions. Proposal uses the same configured Memory CLI profile as `memory_note`/post-session extraction, but the prompt is review-only: it lists active/redacted entries, with redacted bodies withheld, and asks for JSON actions. Proposal and draft-generation CLI calls use a 10-minute timeout because they may examine up to 50 memory entries and draft exact file operations. The direct apply path is deliberately narrower than the proposal schema: only `mark_superseded` actions are automatically applied, and they update sidecar lifecycle metadata plus an audit file. Merge/split/normalize actions require a draft step. Draft generation rejects redacted/deleted/superseded sources, sends full non-redacted source content to the Memory CLI, and expects exact `create` or `replace` operations. Draft apply writes created notes through `addMemoryNoteEntry`, rewrites only selected `notes/*` files through `replaceMemoryNoteEntry`, patches supersession/redaction lifecycle metadata, writes an audit with draft operations, and emits a refresh-only `memory_update`. These consolidation primitives remain server-side APIs, but the former scheduled/manual Memory Review UI and scheduler no longer wrap them.

6. **Wiring into backends** — When a message is sent for a memory-enabled workspace, the stream route delegates to the chat composition shell, which calls `memoryMcp.issueMemoryMcpSession` and passes the resulting array as `mcpServers` on `SendMessageOptions`. When KB is also enabled, `kbSearchMcp.issueKbSearchSession(convId, wsHash)` is called and the resulting `mcpServers` config is merged into the same array. `KiroAdapter` forwards the merged array to ACP's `session/new` and `session/load` (env as an array of `{name, value}` pairs per the ACP spec). `ClaudeCodeAdapter` transforms the array into Claude Code's `--mcp-config` JSON shape via `mcpServersToClaudeConfigJson` (env as a plain `Record<string, string>`, keyed by server name) and passes it as a JSON string argument. `OpenCodeAdapter` transforms the same array into OpenCode local MCP entries and injects them through per-process `OPENCODE_CONFIG_CONTENT`. These paths spawn the respective `stub.cjs` processes with the correct env vars. KB Search tokens are revoked alongside Memory tokens on session reset and conversation delete. Workspace Context does not add an MCP server; it is exposed through the managed workspace `AGENTS.md` block and the markdown folder referenced there.

7. **Memory CLI helper** — `BaseBackendAdapter.runOneShot(prompt, options?)` is the cross-backend primitive used by the MCP write handler, the post-session extraction path, KB digestion, and the OCR endpoint. The default base class implementation throws. `memory_search` does not use this helper because it is local lexical retrieval. Memory MCP write governance and post-session extraction pass a validated `workingDir` resolved from the conversation execution/workspace path, falling back to the server cwd only when the stored conversation path no longer exists. `ClaudeCodeAdapter` overrides it with `execFile(profile.command || 'claude', ['--print', '-p', prompt, '--model', ...], { env })`, applies `cliProfile.configDir` as `CLAUDE_CONFIG_DIR`, and closes stdin immediately via `child.stdin?.end()` to prevent the Claude CLI's "no stdin data received" warning. `KiroAdapter` overrides it with an **ephemeral ACP session** (spawn `kiro-cli acp` → `initialize` → `session/new` → `[session/set_model]` → `session/prompt` → kill); the same `_acpOneShot` helper also backs `KiroAdapter.generateTitle` and `KiroAdapter.generateSummary` so every Kiro one-shot LLM call goes through ACP. Details in the KiroAdapter section below. `OpenCodeAdapter` overrides it with `opencode run --format json --dir <workingDir> [--model provider/model] [--variant effort] <prompt>`, sends `--variant` only for models that advertise the requested effort, parses text JSON events, recovers exported final assistant text when the latest assistant message has no stdout text, and injects MCP config through the same per-process inline config path as streaming. ACP is required for Kiro because the alternative `kiro-cli chat --no-interactive` mode interleaves tool-call narration into the answer text whenever the agent decides to call a tool (which OCR forces, since it must `read` the image). Backends respect a hard timeout (default 60s, adaptive per chunk for KB digestion) and throw a typed error on failure.

**Claude Code project path resolution:** `resolveClaudeProjectDir(workspacePath, configDir?)` first tries the exact sanitized match (`/workspace/path` → `-workspace-path`) and falls back to scanning `<config-root>/projects/` for directories whose name starts with the first 200 sanitized chars — this handles the hashed-suffix case Claude Code uses for long paths, where Bun's hash can't be reproduced in Node. Without a profile `configDir`, `<config-root>` is `~/.claude` (with the `HOME` env var preferred over `os.homedir()` so tests can sandbox the lookup). With a Claude Code profile `configDir`, `<config-root>` is that directory, matching `CLAUDE_CONFIG_DIR`. `resolveClaudeMemoryDir(workspacePath, configDir?)` appends `memory` to the resolved project directory for native memory capture. `ClaudeCodeAdapter.getMemoryDir(workspacePath, { cliProfile })` exposes this same path resolution (wrapped with `resolveCanonicalWorkspacePath` for worktrees) as a pure function the `MemoryWatcher` can call without reading the directory contents. `ClaudeCodeAdapter.getGoal()` uses the same project directory to find session JSONL transcripts for transcript-derived goal status.

**Worktree canonicalization:** Before the path lookup, `ClaudeCodeAdapter.extractMemory` and `getMemoryDir` both call `resolveCanonicalWorkspacePath(workspacePath)`, a pure-filesystem helper that detects git worktrees by looking for a `.git` **file** (not directory) containing a `gitdir:` pointer. When a worktree is detected, it reads the `commondir` file inside the worktree's metadata dir to locate the main repo's `.git` directory, and returns its parent as the canonical workspace path. This ensures all worktrees of one repo share a single memory store. Non-git workspaces (no `.git` entry) and main repos (`.git` is a directory) pass through unchanged, as do any worktrees whose metadata is malformed or whose resolved main repo no longer exists.

**`MemorySnapshot` shape:**
```typescript
{
  capturedAt: string,        // ISO 8601
  sourceBackend: string,     // e.g. 'claude-code'
  sourcePath: string | null, // absolute path the snapshot was read from
  index: string,             // raw contents of source MEMORY.md (may be '')
  files: Array<{
    filename: string,
    name: string | null,         // from YAML frontmatter
    description: string | null,  // from YAML frontmatter
    type: 'user' | 'feedback' | 'project' | 'reference' | 'unknown',
    content: string,             // raw .md (frontmatter + body)
    source?: 'cli-capture' | 'memory-note' | 'session-extraction',
    metadata?: {
      entryId: string,
      filename: string,
      status: 'active' | 'superseded' | 'redacted' | 'deleted',
      scope: 'workspace' | 'user',
      source: 'cli-capture' | 'memory-note' | 'session-extraction',
      createdAt: string,
      updatedAt: string,
      sourceConversationId?: string,
      supersedes?: string[],
      supersededBy?: string,
      confidence?: number,
      redaction?: { kind: string, reason: string }[]
    }
  }>
}
```

### Workspace Context Service

**Files:** `src/services/workspaceContext/defaults.ts`,
`src/services/workspaceContext/service.ts`,
`src/services/chat/workspaceContextStatus.ts`,
`src/routes/chat/workspaceContextRoutes.ts`.

Workspace Context is the markdown-first operating-memory feature. It has no
SQLite graph database, no candidate review queue, and no MCP server. Its
canonical data is `workspaces/{storageKey}/workspace-context/context/*.md`.

`DEFAULT_WORKSPACE_CONTEXT_SCAN_INTERVAL_MINUTES` is `5`, and
`DEFAULT_WORKSPACE_CONTEXT_CLI_CONCURRENCY` is `1`.
`DEFAULT_WORKSPACE_CONTEXT_MAINTENANCE_INTERVAL_HOURS` is `24`, and
`DEFAULT_WORKSPACE_CONTEXT_MAINTENANCE_CLI_CONCURRENCY` is `1`.

`WorkspaceContextService.ensureWorkspace(hash)` creates the generated files and
installs the managed Workspace Context block in the workspace root `AGENTS.md`.
The generated `WORKSPACE_CONTEXT.md` instructs the CLI to inspect and update the
markdown files directly, preserve temporal perspective, learn autonomously
without asking for approval, and create focused markdown files when needed.

`WorkspaceContextService.processWorkspace(hash, opts?)` performs scan and maintenance runs
for enabled workspaces. It ensures generated files/instructions, plans source
conversation-session files for scan-like runs, plans current context markdown
plus active Memory inbox entries for maintenance runs, resolves the configured
processor through `ChatService.resolveCliProfileRuntime()`, and calls the
selected adapter's `runOneShot()` with `allowTools:true`, `workingDir` set to
the workspace path, the active run abort signal, and a 10-minute timeout. The
prompt points the processor at `WORKSPACE_CONTEXT.md`, the context markdown
folder, current time, run source, source-window label, and source file paths.
When active Memory entries are included, the maintenance prompt also lists their
paths and requires a fenced `workspace-context-memory-actions` JSON block. The
processor names accepted Memory filenames in `acceptedMemoryFiles`; after a
successful run the service deletes exactly those entries through
`ChatService.deleteMemoryEntry()`, emits a refresh-only `memory_update`, strips
the action block from the stored run summary, and appends the consumed-entry
count. Missing, malformed, or unknown-filename actions fail the maintenance run
visibly instead of deleting memory speculatively. The processor updates
Workspace Context markdown directly and returns a concise summary.

`processConversationSession(hash, conversationId, sessionNumber, { source })`
is the reset/archive finalizer path. It passes exactly that archived
`session-N.json` file to the processor and records a `session_reset` or
`archive` run.

`WorkspaceContextService.stopWorkspace(hash)` aborts the active run, records the
run as `stopped`, emits a Workspace Context update, and returns whether anything
was stopped. Stop is a run-control action only: it does not disable the feature,
clear markdown, or remove generated instructions.

Maintenance runs also prune operational Workspace Context run logs older than 7
days from `state.json.runs` and `workspace-context/runs/*.md`. The pruning keeps
`runs/latest.md` and scheduler cadence timestamps, because durable learned
context belongs in `workspace-context/context/*.md`, not long-lived run reports.
Maintenance eligibility is based only on `lastMaintenanceCompletedAt`; frequent
scan, reset, or archive runs update their own timestamps but do not postpone
run-log pruning or Memory inbox consumption. If no maintenance run has completed
yet, the next hourly scheduler check treats the workspace as maintenance-due.

`WorkspaceContextScheduler` is created by `createChatRouter()`, started from
`server.ts`, and stopped during chat-router shutdown. It wakes every 60 seconds
for scan scheduling, reads global `Settings.workspaceContext.scanIntervalMinutes`
and `cliConcurrency`, applies any per-workspace
`WorkspaceIndex.workspaceContext.scanIntervalMinutes` override, and starts due
`initial_scan` or `scheduled` scan runs until the global scan concurrency cap is
reached. It also performs an hourly maintenance eligibility check, reads global
`Settings.workspaceContext.maintenanceIntervalHours` and
`maintenanceCliConcurrency`, applies any per-workspace
`WorkspaceIndex.workspaceContext.maintenanceIntervalHours` override, and starts
due `maintenance` runs until the maintenance concurrency cap is reached.
Scan and maintenance concurrency are separate global budgets, but each workspace
still has one active Workspace Context run at a time. When a due scheduled scan
or due maintenance pass finds the same workspace already running another
Workspace Context job, the scheduler records a `skipped` run with
`skippedReason` `maintenance-running`, `scan-running`, or `already-running`.

`createChatRouter()` enqueues `workspace_context_conversation_final_pass`
session-finalizer jobs after resetting or archiving an enabled workspace
conversation. Those jobs call
`WorkspaceContextService.processConversationSession(hash, convId, sessionNumber,
{ source:'session_reset' | 'archive' })` in the background, so reset/archive
responses do not wait on Workspace Context processing.

The route-facing slice exposes enablement, settings, manual scan,
maintenance, stop, instruction repair, read-only synthesized context markdown
listing/preview, editable reference documents, uploadable non-executable
assets, conversation-scoped previews/downloads, and clear:

- `GET /workspaces/:workspaceId/workspace-context/settings`
- `PUT /workspaces/:workspaceId/workspace-context/enabled`
- `PUT /workspaces/:workspaceId/workspace-context/settings`
- `POST /workspaces/:workspaceId/workspace-context/scan`
- `POST /workspaces/:workspaceId/workspace-context/maintenance`
- `POST /workspaces/:workspaceId/workspace-context/scan/stop`
- `POST /workspaces/:workspaceId/workspace-context/repair-instructions`
- `GET /workspaces/:workspaceId/workspace-context/files`
- `GET /workspaces/:workspaceId/workspace-context/files/*`
- `GET /workspaces/:workspaceId/workspace-context/references`
- `GET /workspaces/:workspaceId/workspace-context/references/*`
- `PUT /workspaces/:workspaceId/workspace-context/references/*`
- `DELETE /workspaces/:workspaceId/workspace-context/references/*`
- `GET /workspaces/:workspaceId/workspace-context/assets`
- `POST /workspaces/:workspaceId/workspace-context/assets/*`
- `GET /workspaces/:workspaceId/workspace-context/assets/*`
- `DELETE /workspaces/:workspaceId/workspace-context/assets/*`
- `GET /conversations/:id/workspace-context-file`
- `DELETE /workspaces/:workspaceId/workspace-context`

`ChatService.getWorkspaceContextStatus(hash)` returns the compact
`ConversationWorkspaceContextStatus` used by `GET /conversations/:id` and live
`workspace_context_update` frames. It includes enablement, pending status,
running/failed run counts, context dir, markdown file count, and latest/last run
metadata. Workspace Context routes and processor run transitions call the
router's workspace fan-out helper so every connected conversation in the
workspace patches `conv.workspaceContext`.

### Workspace Routines Service

**Files:** `src/contracts/routines.ts`,
`src/services/routines/service.ts`, `src/routes/chat/routineRoutes.ts`.

Workspace Routines are workspace-owned markdown workflows that Agent Cockpit can
run manually or on a schedule through the selected CLI harness. Agent Cockpit
owns infrastructure only: authoring contracts, proposal validation,
install/enable/disable/delete lifecycle, schedule checks, run folders, run
history, and notification routing. The harness owns the actual task logic in
`routine.md`. This boundary is recorded in
[ADR-0084](adr/0084-represent-workspace-routines-as-markdown-workflows.md).

Workspace Routines are gated by `WorkspaceIndex.routinesEnabled`, which defaults
to false. `RoutinesService.listRoutines(ref)`, detail reads, proposal
validation, run execution, routine explorer scopes, and scheduler discovery all
return empty/null or skip work while the feature is disabled, so opening the
Routines tab does not create routine scaffolding. The route layer is the
explicit enable/disable owner and reconciles the managed instructions with the
flag: enabled routine list reads call `RoutinesService.ensureWorkspace(ref)` via
`listRoutines(ref)` so the authoring files and managed `AGENTS.md` block exist;
disabled list reads and explicit disable calls run
`RoutinesService.uninstallWorkspaceInstructions(ref)`, which removes only the
marked routines block and preserves the rest of `AGENTS.md`.

`RoutinesService.ensureWorkspace(ref)` creates
`workspaces/{storageKey}/routines/ROUTINE_AUTHORING.md`, `index.json`, and
`items/`, then installs a managed Agent Cockpit Routines block in the workspace
root `AGENTS.md`. The authoring file is the prompt contract for harnesses that
create or edit routines. It tells them to write a manifest plus markdown
workflow, leave new routines in `state:"proposed"`, and emit an
`AGENT_COCKPIT_ROUTINE_PROPOSAL` marker in the final assistant message.
`uninstallWorkspaceInstructions(ref)` removes only the managed block and
preserves routine data, runs, settings, and unrelated `AGENTS.md` content.

The manifest validator in `src/contracts/routines.ts` accepts only
`schemaVersion:1`, `kind:"agent-cockpit.routine"`, a normalized id, a relative
markdown `routineFile`, state `proposed | enabled | disabled`, a manual or
interval schedule trigger, optional CLI profile/model/effort selection, and
notification mode `off | workspaceDefault`. Schedule windows require paired
`HH:mm` start/end values and valid IANA time zones when a timezone is supplied.

`RoutinesService.runRoutine(ref, routineId, { source })` creates a per-run
folder under `items/{routineId}/runs/{runId}/`, writes `input.md`, resolves the
routine's configured CLI profile runtime through ChatService, and calls the
adapter's `runOneShot()` with `allowTools:true`, the workspace path as
`workingDir`, and optional manifest model/effort/timeout/profile. The prompt
points the harness at the routine markdown, workspace path, output/tmp folders,
the routine's persistent state folder, previous run folders, `notify.md`, and
enabled Workspace Context / Knowledge Base pointers. The run prompt explicitly
tells the harness to use the persistent state folder for cross-run state and not
to create `.agent-cockpit` or similar hidden Agent Cockpit metadata folders in
the workspace unless the user requested workspace-visible output. The run record
is persisted to `state.json`, including final
output path, status, timestamps, notification success/error, and any runtime
error message. Each routine has one starting/running run at a time.
`RoutinesService.getRoutineRunOutputDir(ref, routineId, runId)` resolves only a
recorded run's computed `runs/{runId}/output` directory and is used by the
workspace file explorer's read-only `routine-output` scope.
`RoutinesService.getRoutineOutputsDir(ref, routineId)` resolves the routine's
`runs/` directory, creating it when the routine exists, for the read-only
`routine-outputs` scope. `RoutinesService.getRoutinePersistentStateExplorerDir(ref, routineId)`
resolves the routine's `persistent-state/` directory, creating it when the
routine exists, for the read-only `routine-state` scope. Explorer write routes
reject all routine scopes.

`RoutinesScheduler` is constructed by `createChatRouter()`, started from
`server.ts`, and stopped during chat-route shutdown. It wakes every 60 seconds,
uses `ChatService.listRoutinesEnabledWorkspaceHashes()` to discover active
enabled workspaces, loads enabled scheduled routines, checks interval, weekday,
timezone, and optional time-window eligibility, then starts due runs in the
background. Already starting/running routines are skipped before the tick's
scheduled-start count is incremented, including runs overdue by a full interval.
That count does not prove completion; the owning run promise retains the lock
through adapter cleanup and terminal persistence. Scheduler failures are logged
and do not block other workspaces.

`TelegramRoutineNotifier` is the first outreach channel. Global Settings stores
the shared Telegram bot token at `settings.integrations.telegram.botToken`,
while workspace routine settings store
`{ telegram: { enabled, chatId, chatTitle?, chatType? } }` for the destination.
Legacy workspace-level `telegram.botToken` values still work and take
precedence for compatibility, but API responses never echo any bot token. They
return `configured`, `botConfigured`, and `destinationConfigured` status flags
instead. `RoutinesService.startTelegramDestinationConnect(ref)` creates a
process-local, short-lived `AC-######` pairing code for a workspace when either
a legacy workspace token or the global bot token exists. The legacy token is
preferred only for compatibility; new UI saves the token globally.
`pollTelegramDestinationConnect(ref)` calls Telegram `getUpdates`, matches a
recent message or channel post containing the active code, extracts the sending
chat id/title/type, writes the destination into workspace settings, enables
Telegram outreach, and returns the redacted settings envelope. Pairing codes are
not written to disk and starting a new pairing for the same workspace replaces
the previous pending code. When a
completed run writes non-empty `notify.md` and the routine notification mode is
`workspaceDefault`, Agent Cockpit posts plain text to Telegram with a
10-second timeout and a 3900-character cap. Notification failure does not fail
the run; it is recorded on the run record.

See [Workspace Routines](spec-routines.md) for the storage layout, proposal
flow, route table, frontend behavior, and focused tests.

### Workspace Knowledge Base

Per-workspace **Knowledge Base** gives each workspace a curated store of documents the CLI can consult on demand. The feature is **opt-in per workspace** via `WorkspaceIndex.kbEnabled` (defaults to `false`) and is independent of the Memory toggle — enabling one does not enable the other. When the toggle is off, every KB code path (pointer injection, pipeline, UI browser) short-circuits and the `knowledge/` directory is never created on disk.

The feature is delivered across five sequential PRs. **PR 1** landed the storage layer, types, settings plumbing, feature toggles, and system-prompt pointer. **PR 2** added the ingestion stage: per-format handlers, background conversion, the upload endpoint, and the KB Browser UI for uploading/listing/deleting raw files. **PR 3** rewrites the metadata layer as SQLite (`knowledge/state.db`), introduces virtual folders with multi-location (Option B) ref-counted deletes, adds the per-raw digestion pipeline with its own CLI, an auto-digest toggle, a pending-delete state, a batch "Digest All Pending" runner, and the Entries tab in the KB Browser. **PR 4** adds the Dreaming pipeline — cross-entry synthesis that builds a knowledge graph of topics and connections, the Synthesis tab in the KB Browser, and the dream banner in the chat input area. **PR 5** (current) adds the Reflection layer — a 5th dreaming phase that identifies clusters of connected topics and generates cross-cluster reflections (patterns, contradictions, gaps, trends, insights) with entry citations, plus the `knowledge_search` MCP tool.

**Pipeline stages:**
1. **Ingestion** — Our code. Accepts a raw upload, stores it under `knowledge/raw/<rawId>.<ext>`, extracts text + media into `knowledge/converted/<rawId>/` via format-specific handlers. LibreOffice is used as an opt-in helper for PPTX slide rasterization when `Settings.knowledgeBase.convertSlidesToImages` is true.
2. **Digestion** (PR 3 active, KB vNext chunked path active) — Per-raw. Builds deterministic chunks from `kb_documents`/`kb_document_nodes` via `planDigestChunks()`, using both the structural unit budget and estimated converted-text size per unit, extracts the matching converted Markdown range from `converted/<rawId>/text.md`, then spawns the Digestion CLI profile (`Settings.knowledgeBase.digestionCliProfileId`, legacy fallback `digestionCliBackend`) once per chunk. Each prompt includes source metadata, chunk ID, chunk index/total, unit range, node titles, and only that chunk's Markdown. The CLI can still follow relative media links under `converted/<rawId>/`. If `Settings.knowledgeBase.kbGleaningEnabled` is true, the chunk runs through `runSessionShot([digestPrompt, gleaningPrompt], ...)` so the second prompt asks for missed entries against the same source range; otherwise digestion uses one `runOneShot()` call per chunk. Backends that implement `runOneShot()` but do not provide a native multi-prompt session still support gleaning through `BaseBackendAdapter`'s transcript replay fallback. Strict mode is used: every chunk must parse successfully before replacement entry files are staged and the old DB rows are replaced. Successful chunk outputs produce one or more entry documents (YAML frontmatter + markdown body) which are parsed, slug-deduped, written to `knowledge/entries/<entryId>/entry.md`, and indexed in the `entries` + `entry_tags` SQLite tables. Workspaces without document structure fall back to the previous whole-document prompt.
3. **Dreaming** (PR 4+5 — active) — Cross-entry synthesis, manual trigger. Spawns the Dreaming CLI profile (`Settings.knowledgeBase.dreamingCliProfileId`, legacy fallback `dreamingCliBackend`) in a five-phase pipeline: Routing → Verification → Synthesis → Discovery → Reflection. Produces a knowledge graph stored in SQLite (`synthesis_topics`, `synthesis_topic_entries`, `synthesis_connections`, `synthesis_reflections`, `synthesis_reflection_citations`) and materialized as markdown files under `knowledge/synthesis/` and `knowledge/synthesis/reflections/`. Entry→topic assignments are many-to-many. Topic→topic connections carry a relationship label and confidence level (`extracted | inferred | speculative`). Reflections are cross-cluster insights citing specific entries. See the **Dreaming pipeline** section below for full details.

**Document structure and chunk planning** (`documentStructure.ts`, `chunkPlanner.ts`, `sourceRange.ts`): After ingestion writes `converted/<rawId>/text.md` and `meta.json`, deterministic structure generation persists one `kb_documents` row plus ordered `kb_document_nodes`. PDF-style `## Page N` blocks become page nodes, PPTX-style `## Slide N` blocks become slide nodes, Markdown headings become hierarchical section nodes, and unknown documents get one fallback root range. Existing converted raws can be repaired without re-uploading: `KbIngestionService.backfillDocumentStructures(hash, { force? })` scans raw rows and builds missing structure from `converted/<rawId>/text.md`, while `rebuildDocumentStructure(hash, rawId)` force-rebuilds one raw for the Trace modal. Missing converted text is skipped, not fatal, so legacy failed raws do not block a workspace-wide backfill. `planDigestChunks(document, nodes, { maxUnitsPerChunk?, maxEstimatedTokensPerChunk?, unitTextLengths? })` preserves natural nodes when they fit, fills uncovered unit gaps with fallback chunks, merges adjacent small structure nodes up to both the unit budget and estimated token budget, splits oversized structure nodes deterministically with reason `split-large-node`, and falls back to complete ordered unit ranges when no nodes exist. Digestion passes `unitTextLengths` derived from `converted/<rawId>/text.md` so text-heavy DOCX/Markdown sections split before one prompt gets too large; callers that omit `unitTextLengths` keep the unit-only behavior. `extractSourceRange()` and `estimateSourceUnitTextLengths()` are shared by trace/source reads and chunked digestion so both paths slice page/slide/section/line units consistently.

**Glossary query expansion** (`glossary.ts`): `expandGlossaryQuery(query, db.listGlossary())` applies workspace terms to MCP `search_entries` and `search_topics` only. Matching is case-insensitive and whole-word (`employee` does not match `OEE`), multi-word terms allow whitespace between words, and each match is expanded inline as `term (expansion)`. Overlapping glossary terms are resolved against the original query by longest non-overlapping span first, so `OEE target` wins over `OEE`, and already-inserted expansion text is never expanded again. MCP responses include `query`, and when expansion occurred also include `expanded_query` plus `glossary_matches` for traceability. ID-based tools (`get_topic`, `find_similar_topics`, `find_unconnected_similar`, `get_document_structure`, `get_source_range`) do not expand because they do not accept free-form query text.

Both active stages run on a **per-workspace bounded-parallelism queue** (`WorkspaceTaskQueue` in `src/services/knowledgeBase/workspaceTaskQueue.ts`). The queue dispatches up to `Settings.knowledgeBase.cliConcurrency` tasks at a time (default 2) and is shared between `KbIngestionService` + `KbDigestionService` via a single `WorkspaceTaskQueueRegistry` constructed in `routes/chat.ts` — so the budget is unified across both pipelines per workspace (e.g. with `cliConcurrency=2`, a workspace can have 2 ingestions, or 1 ingestion + 1 digestion, but never 3 of any combination). Folder ops (`createFolder` / `renameFolder` / `deleteFolder`) dispatch via `runBarrier()`: the queue waits for every in-flight task to settle, runs the barrier alone, then resumes normal dispatch — this prevents an `UPDATE raw_locations` rewrite during a folder rename from racing against an ingestion writing a fresh location row. Each entry point reads the latest `cliConcurrency` from settings and pushes it to the registry on the next dispatch, so settings changes propagate without recreating the queue. Cross-workspace work runs in parallel — the registry is keyed by hash. Dreaming runs against its own session-driven runner that already reads `cliConcurrency` for its synthesis batches and stays independent of this queue.

**SQLite layer** (`src/services/knowledgeBase/db.ts` facade plus `src/services/knowledgeBase/db/*.ts` modules): Each workspace owns one `knowledge/state.db` (better-sqlite3, WAL mode, `foreign_keys = ON`). The `KbDatabase` class remains the only public gateway to the DB and `db.ts` is the sole connection owner: it opens the handle, applies pragmas, exposes transactions/lifecycle, runs legacy JSON migration, and delegates synchronous domain operations to focused modules. The modules are split by concern (`db/schema.ts`, `db/folders.ts`, `db/raw.ts`, `db/documents.ts`, `db/glossary.ts`, `db/entries.ts`, `db/synthesis.ts`, `db/synthesisGraph.ts`, `db/reflections.ts`, `db/digestSession.ts`, `db/stats.ts`, `db/rowMappers.ts`, `db/types.ts`) and do not import the facade. Everything outside the DB layer still goes through `KbDatabase`. Schema:
- **`meta`** — `{ schema_version, created_at }` key/value store. Schema is versioned via `KB_DB_SCHEMA_VERSION` and bumped on destructive migrations.
- **`raw`** — one row per content-addressed raw file: `{ raw_id, sha256, status, byte_length, mime_type, handler, uploaded_at, digested_at, error_class, error_message, metadata_json }`. Indexed on `status` and `sha256` (the dedupe lookup key).
- **`folders`** — virtual folder tree keyed on `folder_path` (root is the empty string `''`, always present after `ensureRootFolder()` in `db/schema.ts`). Folders are purely a metadata construct — no on-disk directories are created.
- **`raw_locations`** — `(raw_id, folder_path, filename)` junction table. Same `raw_id` can live in multiple folders (Option B multi-location) so uploading the same bytes under a different name or in a different folder doesn't duplicate the raw file; it just adds a location row. `ON DELETE CASCADE` from `raw` and `ON DELETE RESTRICT` from `folders` so the orchestrator has to explicitly empty a folder before dropping it.
- **`kb_documents`** — one document-structure root per raw file: `{ raw_id, doc_name, doc_description, unit_type, unit_count, structure_status, structure_error, created_at, updated_at }`. Cascades on raw delete. This is the durable range index root used by the KB vNext chunking/retrieval pipeline.
- **`kb_document_nodes`** — document range nodes keyed by `(raw_id, node_id)`: `{ node_id, raw_id, parent_node_id, title, summary, start_unit, end_unit, sort_order, source, metadata_json }`. `source` is `deterministic | ai | fallback`. Cascades from `kb_documents` and is ordered by `sort_order` for structure display and later chunk planning.
- **`entries`** — digested entry metadata: `{ entry_id, raw_id, title, slug, summary, schema_version, stale_schema, digested_at, needs_synthesis }`. `entry_id` is stable across redigests (format: `<rawId>-<slug>[-<n>]`). Cascades on raw delete. `stale_schema` is set when the current `entrySchemaVersion` is newer than the row's. `needs_synthesis` (INTEGER DEFAULT 1) is set on new digestion, re-digestion, or when a co-topic entry is deleted — tracks which entries the next dream run should process. Entry delete helpers mark surviving co-topic entries stale before SQLite cascades remove `synthesis_topic_entries`, preserving the topic-neighborhood signal needed for incremental Dreaming. Partial index on `(entry_id) WHERE needs_synthesis = 1`.
- **`entry_tags`** — `(entry_id, tag)` many-to-many, cascades on entry delete.
- **`kb_entry_sources`** — one row per source range that contributed to a digested entry: `{ entry_id, raw_id, node_id, chunk_id, start_unit, end_unit }` with primary key `(entry_id, raw_id, chunk_id, start_unit, end_unit)`. `node_id` is a representative node only when the chunk maps to exactly one document node; merged multi-node chunks store `NULL` and rely on the explicit unit range to avoid misleading first-node provenance. Cascades from both `entries` and `raw`, so redigestion and raw deletion clear old lineage automatically. `listEntrySources(entryId)` joins this table to `kb_documents` and `kb_document_nodes` to return `docName`, `unitType`, and `nodeTitle` for entry-detail provenance.
- **`kb_glossary`** — workspace-scoped query expansion table: `{ id, term, expansion, created_at, updated_at }`. `term` is `UNIQUE COLLATE NOCASE` so `OEE` and `oee` cannot coexist. The KB Settings tab owns CRUD, and MCP query tools apply whole-word, case-insensitive expansion before vector/keyword search.
- **`synthesis_meta`** — `(key, value)` key/value store for dream run metadata (`status`, `last_run_at`, `last_run_error`, `god_nodes`).
- **`synthesis_topics`** — `{ topic_id, title, summary, content, updated_at }`. One row per discovered topic.
- **`synthesis_topic_entries`** — `(topic_id, entry_id)` many-to-many junction. Cascades from both `synthesis_topics` and `entries`. Entry→topic membership IS the lineage — no separate manifest needed.
- **`synthesis_connections`** — `{ source_topic, target_topic, relationship, confidence, evidence }`. `UNIQUE(source_topic, target_topic)`. Cascades from `synthesis_topics` on either FK.
- **`synthesis_reflections`** — `{ reflection_id TEXT PRIMARY KEY, title TEXT NOT NULL, type TEXT NOT NULL, summary TEXT, content TEXT NOT NULL, created_at TEXT NOT NULL, original_citation_count INTEGER NOT NULL DEFAULT 0 }`. One row per reflection. `type` is one of `pattern | contradiction | gap | trend | insight`. `original_citation_count` stores the number of cited entries at insertion time — used by `listStaleReflectionIds()` to detect when cascade-deletes silently remove citation rows.
- **`synthesis_reflection_citations`** — `(reflection_id TEXT NOT NULL, entry_id TEXT NOT NULL)` many-to-many junction. `REFERENCES synthesis_reflections(reflection_id) ON DELETE CASCADE`, `REFERENCES entries(entry_id) ON DELETE CASCADE`. `PRIMARY KEY (reflection_id, entry_id)`. Index on `entry_id` for reverse lookups (finding all reflections that cite a given entry).

All writes go through prepared statements owned by the focused DB modules and executed through the `KbDatabase` facade. Folder ops use `transaction()` wrappers so rename/cascade delete roll back atomically. Entry inserts also run in a transaction so the row and its tags land together. `normalizeFolderPath` lives in `db/folders.ts` and is re-exported from `db.ts`; it strips leading/trailing slashes, collapses repeated slashes, rejects `..` / control chars / empty segments / segments longer than 128 chars / total paths longer than 4096 chars, and returns `''` for root — called from every DB method that touches a folder path so the rules live in one place.

**Migration from Phase 1/2 state.json**: `openKbDatabase({ dbPath, legacyJsonPath, rawDir })` handles the one-shot migration:
1. If `state.db` already exists → open and return (idempotent).
2. Else if `state.json` exists → open a fresh DB, read the legacy JSON, **re-hash every raw file from disk** (the legacy format only kept the 16-char `rawId`; the DB needs the full `sha256` to dedupe), insert `raw` + `raw_locations` rows in one transaction, snap any `ingesting`/`digesting` row to `failed` (those states mean the server died mid-run), and rename the old JSON to `state.json.migrated` as a one-release safety copy.
3. Else → open a fresh DB with the empty schema + root folder only.

Files missing on disk during migration are still inserted with `sha256 = rawId` and a warning log — we'd rather surface the broken row in the UI than silently drop it.

**`KbState` shape** surfaced by `GET /kb` (snapshot assembled on every read from the DB, not persisted separately):
```typescript
{
  version: number,              // DB schema version from meta
  entrySchemaVersion: number,   // KB_ENTRY_SCHEMA_VERSION from digest.ts
  autoDigest: boolean,          // mirrors WorkspaceIndex.kbAutoDigest
  autoDream: KbAutoDreamConfig, // mirrors WorkspaceIndex.kbAutoDream, normalized to { mode: 'off' }
  dreamingStatus: string,       // persisted synthesis_meta.status, overlaid to running by the route while the in-memory dream lock is active
  dreamProgress: {              // persisted synthesis_meta.dream_progress while dreaming
    phase: 'routing' | 'verification' | 'synthesis' | 'discovery' | 'reflection',
    done: number,
    total: number,
    startedAt?: number,
    phaseStartedAt?: number,
  } | null,
  needsSynthesisCount: number,  // entries with needs_synthesis = 1; Pipeline uses this as queued Dream work
  counters: {                   // workspace totals for header badges
    rawTotal: number,
    rawByStatus: Record<KbRawStatus, number>,
    failedByStage: {
      conversion: number,  // failed before a kb_documents row exists
      digestion: number,   // failed after conversion produced document structure
      unknown: number,     // defensive remainder
    },
    entryCount: number,
    pendingCount: number,       // ingested + pending-delete
    folderCount: number,
    topicCount: number,
    connectionCount: number,
    reflectionCount: number,
  },
  folders: KbFolder[],          // full flat folder tree sorted by folderPath
  raw: KbRawEntry[],            // ONE PAGE of the focused folder (not workspace-wide)
  digestProgress: KbDigestProgress | null,
  updatedAt: string,
}
```
`KbRawStatus` is `'ingesting' | 'ingested' | 'digesting' | 'digested' | 'failed' | 'pending-delete'`. `pending-delete` is set when the last location of a raw file is removed while auto-digest is off — the raw row survives until "Digest All Pending" runs and decides whether to digest-then-purge or just purge. `KbErrorClass` is `'timeout' | 'cli_error' | 'malformed_output' | 'schema_rejection' | 'unknown'`, stored on the raw row alongside the full `errorMessage` so the UI can surface what actually went wrong.

**Feature gating:** `getOrInitKbDb(hash)` on `ChatService` is the single entry point — it opens `state.db` (and runs migration) on first access for enabled workspaces, and returns `null` for disabled workspaces so nothing touches disk. `getKbStateSnapshot(hash, { folderPath, limit, offset })` delegates DB-to-`KbState` assembly and embedding-counter enrichment to `src/services/chat/kbStateSnapshot.ts` for `GET /kb`, including the normalized per-workspace `kbAutoDream` config and persisted synthesis status/progress; the chat route overlays `dreamingStatus: 'running'` from `KbDreamService.isRunning(hash)` on `GET /kb` and `status: 'running'` on `GET /kb/synthesis` so a just-started Dream/Re-Dream shows as active before the first persisted progress frame and both Pipeline and Synthesis views agree. It returns an in-memory empty scaffold when KB is disabled. `getWorkspaceKbPointer(hash)` returns `null` when disabled, otherwise `mkdir -p`s `knowledge/entries/` so the CLI can read the directory without hitting ENOENT on a brand-new workspace, and returns a bracketed text block naming the absolute path.

**Pointer injection:** On new sessions, the chat route prepends three bracketed blocks to the outgoing user message — discussion history (always), memory (when enabled), knowledge base (when enabled). KB content itself is never serialized into the system prompt; the CLI reads `state.db` / `entries/<entryId>/entry.md` on demand via its own file tools, so resumed sessions keep access and mid-session additions are visible on the next turn. Additionally, when KB is enabled, the system prompt receives a KB Tools addendum that teaches the CLI about the 6 MCP search/ingestion tools and the filesystem layout for direct reads — including `synthesis/reflections/*.md` for cross-cluster reflection files generated by the Dreaming pipeline's Reflection phase. The CLI uses search tools (Layer 1 — hybrid retrieval) to narrow relevant knowledge, then reads files directly (Layer 2 — agentic orchestration) for full content.

**LibreOffice detection** (`src/services/knowledgeBase/libreOffice.ts`): `detectLibreOffice()` caches the last `LibreOfficeStatus` (`{ available, binaryPath, checkedAt }`) at module level, but accepts `{ refresh: true }` for user-facing checks. It uses `which soffice` on POSIX and `where.exe soffice` on Windows — not `soffice --version`, because launching the full binary would spawn a user profile. Windows refresh probes merge the live process `PATH` with current user and machine `Path` values from the registry, then fall back to common install locations such as `C:\Program Files\LibreOffice\program\soffice.exe`; this lets Welcome, Install Doctor, and Settings detect a just-installed LibreOffice without restarting Agent Cockpit. The status is consulted by the ingestion stage when `Settings.knowledgeBase.convertSlidesToImages` is true; rasterization refreshes detection before falling back, so a newly installed LibreOffice can be used immediately. If LibreOffice remains unavailable, ingestion logs a warning and falls back to extracting text + speaker notes + embedded media only. `GET /kb/libreoffice-status` forces a fresh probe so the global Settings modal can validate the checkbox on click: when the user turns the "Convert PPTX slides to images" box on, the frontend fetches the endpoint, and if `available` is `false` the box auto-reverts to unchecked and a warning appears underneath telling the user to install LibreOffice.

**Pandoc detection** (`src/services/knowledgeBase/pandoc.ts`): Mirror of the LibreOffice module, with one key difference — pandoc is **required**, not optional, for DOCX ingestion. `detectPandoc({ refresh: true })` uses `which pandoc` / `where.exe pandoc` to locate the binary, then probes `pandoc --version` (cheap and side-effect-free) to surface the version string in the Settings UI. Windows refresh probes merge the live process `PATH` with current registry `Path` values and fall back to common Pandoc install locations such as `%LOCALAPPDATA%\Pandoc\pandoc.exe` and `C:\Program Files\Pandoc\pandoc.exe`. Result is cached as `PandocStatus` (`{ available, binaryPath, version, checkedAt }`) at module level for runtime calls. The shared `runPandoc(args, { timeoutMs, maxBuffer })` refreshes detection before throwing when the cached status reports unavailable, so a newly installed binary can be used without restarting Agent Cockpit. When pandoc is missing, the route layer rejects `.docx` uploads pre-flight with a `400` containing an install hint (`brew`/`apt`/`choco` one-liners and `https://pandoc.org/installing.html`). The frontend surfaces the same state in two places: the KB Browser Raw tab renders a persistent warning banner (`chat-kb-banner-warn`) above the upload zone when `GET /kb/pandoc-status` returns `available: false`, and the global Settings → Knowledge Base tab shows a "Pandoc (required for DOCX ingestion)" status row — green "Detected vX.Y.Z at /path" or red "Not found on PATH" — refreshed on tab open.

**Global settings:** `Settings.knowledgeBase` configures three CLI profiles separately — **Ingestion** (optional, vision-capable, used for AI-assisted page/slide/image conversion at ingest time), **Digestion**, and **Dreaming** — each with its own `*CliProfileId`, legacy `*CliBackend` fallback, `cliModel`, and `cliEffort`. It also exposes `cliConcurrency` (1–10, default 2) — a per-workspace cap on documents processed in parallel by all three pipelines (within a document, work stays sequential) — `kbGleaningEnabled` (default false) for the second digestion pass, and the `convertSlidesToImages` opt-in. Ingestion is opt-in (empty = skip AI conversion, falls back to image-only references). Digestion + Dreaming require a configured profile/backend before they run. The settings modal exposes cascading profile → model → effort pickers per role, a numeric input for CLI concurrency, a gleaning toggle, and the PPTX slide-image conversion toggle.

**Migration — `dreamingConcurrency` → `cliConcurrency`:** The hybrid-ingestion design (PR 1) renamed the per-pipeline-CLI concurrency setting from `dreamingConcurrency` to `cliConcurrency` so it can govern ingestion + digestion + dreaming uniformly. `SettingsService.getSettings()` performs a read-time copy: when an existing `settings.json` has `dreamingConcurrency` set but no `cliConcurrency`, the value is mirrored into `cliConcurrency` in memory before the settings object is returned. Disk state is **not** rewritten — the new key materializes on disk only when the user saves a setting through the UI. The deprecated `dreamingConcurrency` field stays on the `Settings` type for one release cycle, then is removed.

**Workspace settings:** The workspace Settings modal has a Knowledge Base tab with a single checkbox (`kbEnabled`). Once enabled, the full-screen **KB Browser** (see Section 7) becomes the upload UI and entry list. Saving the toggle hits `PUT /workspaces/:workspaceId/kb/enabled` and does not touch `memoryEnabled`. The KB Browser owns the day-to-day per-workspace operational controls: `kbAutoDigest` is surfaced as a toolbar switch in Raw, and `kbAutoDream` is surfaced in Settings as Off / Every N hours / Time window. Auto-Dream is workspace-scoped because KB state is workspace-scoped; it is deliberately not part of global `Settings.knowledgeBase`.

**Ingestion pipeline:** `KbIngestionService` (`src/services/knowledgeBase/ingestion.ts`) is the single entry point the chat route calls for uploads, folder CRUD, and raw deletion. It is constructed with `{ chatService, emit, digestTrigger? }` where `emit(hash, frame)` is a workspace-scoped WS fan-out callback and `digestTrigger` is a late-bound reference to `KbDigestionService.enqueueDigest` — the circular dependency between the two services is broken via `setDigestTrigger()` after both are constructed.

- **Content addressing** — `sha256 = sha256(buffer)` is the full hash, `rawId = sha256.slice(0, 16)` is the stable URL/filename prefix. Dedupe looks up the **full sha256** in the `raw` table via `getRawBySha`, so renames don't break dedupe and collisions on the short prefix would still be caught (extremely unlikely in practice).
- **Multi-location (Option B)** — `enqueueUpload(hash, { buffer, filename, mimeType, folderPath })`:
  - If the sha256 already exists and the same `(folderPath, filename)` tuple is already a location for that raw → no-op, returns `{ deduped: true, addedLocation: false }`.
  - If the sha256 already exists but `(folderPath, filename)` is new → insert a single `raw_locations` row, re-stage the raw bytes on disk if they're missing (edge case), return `{ deduped: true, addedLocation: true }`. No reconversion.
  - If the sha256 is new but `(folderPath, filename)` is already taken by a different sha256 → throw `KbLocationConflictError`, which the route maps to `409`. The UI surfaces "a different file already exists at this path — rename and retry".
  - If both are new → write `raw/<rawId>.<ext>`, insert `raw` + `raw_locations` rows in a single transaction (status `ingesting`), and schedule background conversion.
- **Per-workspace FIFO queue** — A `Map<hash, Promise<unknown>>` chains every mutation (ingestion, conversion handler, delete, folder rename, digestion) so a single workspace can only have one in-flight operation at a time. Different workspaces run in parallel. The queue is shared with `KbDigestionService` via constructor injection — batch digests and uploads can't interleave. `waitForIdle(hash)` returns when the chain is empty (used by tests and by the delete path to avoid TOCTOU against a still-running handler).
- **Filename + folder validation** — Filenames can't contain path separators or be empty. Folder segments are validated through `normalizeFolderPath` in `db/folders.ts` (re-exported from `db.ts`) — reject `..`, control chars, `>128 chars` per segment, `>4096 chars` total. Validation failures surface as `KbValidationError` → `400`.
- **Handler dispatch** — `pickHandler(filename, mimeType)` matches on extension first (`.pdf`→pdfHandler, `.docx`→docxHandler, `.pptx`→pptxHandler, passthrough-supported text/image extensions→passthroughHandler), then falls back to a MIME-type map. It returns lazy wrapper handlers so importing `src/services/knowledgeBase/handlers/index.ts` does not load native PDF/canvas dependencies into unrelated chat-route code or tests. The selected format module is dynamically imported only when `ingestFile()` executes that handler; text passthrough imports remain lightweight, while image passthrough lazy-loads the shared `pageConversion` helper only when image conversion/downscaling is needed. Unknown files throw `UnsupportedFileTypeError`, caught by the background handler which lands the raw row in `status='failed'` with the error message stored on `raw.error_message` and `errorClass='unknown'`.
- **Conversion output** — Each handler writes into `converted/<rawId>/`:
  - `text.md` — extracted text (or image index) with an `# <filename>` header. PDF is a per-page hybrid (`## Page N` sections with `> source: pdfjs|artificial-intelligence|image-only` annotations and a `![Page N](pages/page-NNNN.png)` link on every page) — see the `pdf.ts` handler entry below for the full classification flow. DOCX is GFM-flavored markdown from pandoc (tables preserved); each embedded image reference is followed by a quoted `> Image description (source: artificial-intelligence): …` block when the Ingestion CLI was able to describe it (skipped for icons under 100 px wide and when no Ingestion CLI is configured). PPTX is a per-slide hybrid (`## Slide N` sections with `> source: xml-extract|artificial-intelligence|image-only` annotations, optional `### Speaker Notes`, and a `![Slide N](slides/slide-NNN.png)` link when the deck was rasterized) — see the `pptx.ts` handler entry below for the full classification flow. A trailing `## Embedded Media` block lists `ppt/media/*` files. Passthrough preserves markdown as-is or wraps other text in a code fence tagged with the file extension; full content is preserved regardless of file size.
  - `meta.json` — `{ rawId, handler, extractedAt, metadata }` where `metadata` is handler-specific (`pageCount`, `wordCount`, `slideCount`, `totalSlideCount`, `hiddenSlideCount`, `slidesToImagesRequested`, `slideImagesWarning`, `renderedSlideCount`, `sourceCounts`, `mediaCount`, …).
  - `media/` — copied embedded media (DOCX `word/media/`, PPTX `ppt/media/`, passthrough images). Text handlers that find no media omit the directory.
- **Progress substeps** — The ingestion pipeline emits `substep: { rawId, text }` frames at each stage so the UI can show live progress beneath the status badge: `"Converting…"` before `ingestFile()` runs, and `"Storing…"` after the handler returns while writing output files. The frontend also starts an elapsed-time ticker when a raw enters the `ingesting` state.
- **Completion** — On success the orchestrator updates the `raw` row to `status='ingested'`, writes the handler tag to `raw.handler`, stores handler metadata on `raw.metadata_json`, and emits a `kb_state_update` frame. If `kbAutoDigest` is true, the orchestrator fires `digestTrigger(hash, rawId)` to chain a digest job onto the same queue before returning. On failure it sets `status='failed'` with the error class and message, emits the frame, and does not trigger digestion.
- **Ref-counted delete** — `deleteLocation(hash, rawId, folder, filename)` removes a single `raw_locations` row. If `countLocations(rawId) > 0` after the delete, the raw row stays (another location still references it). If this was the last location, the raw is fully purged via `_purgeRawInternal` (removes raw bytes, converted dir, `entries/<entryId>/` dirs, DB rows, and stale entry embeddings best-effort) regardless of auto-digest setting. After purge, `_deleteOrphanTopics()` is called inside the transaction to remove any synthesis topics that lost all their entries due to the cascade delete.
- **Full purge** — `purgeRaw(hash, rawId)` (also aliased as the legacy `deleteRaw` for test compatibility) unconditionally drops every `raw_locations` row, the `raw` row, the raw bytes, `converted/<rawId>/`, every entry's `entries/<entryId>/` dir, and the DB rows for the entries + `entry_tags` (cascade). It also deletes those entries from the vector store best-effort when embedding is configured. After purge, orphan topic cleanup runs. Used by the "full purge" mode of `DELETE /kb/raw/:rawId` (no query string).
- **Folder CRUD** — `createFolder`, `renameFolder`, `deleteFolder({ cascade })` all run on the same queue and emit `folders: true` frames. `renameFolder` rewrites every `raw_locations` row under the subtree in a single SQLite transaction — no on-disk renames happen because folders are purely virtual. `deleteFolder` with `cascade: true` walks the subtree and removes every location following the same ref-counted purge rules as `deleteLocation` (always full purge on last location), then drops the folder rows deepest-first; without `cascade` it throws if the subtree still contains any locations.
- **WS fan-out** — The chat router instantiates `KbIngestionService` with an `emit` callback that walks `activeStreams` and, for every conversation whose workspaceId matches the frame, calls the WS module's `send`. The KB Browser is conversation-agnostic though, so it also polls `GET /workspaces/:workspaceId/kb` every 1.5s while open to pick up changes even when no CLI stream is active in the target workspace.

**Digestion pipeline:** `KbDigestionService` (`src/services/knowledgeBase/digest.ts`) handles the `ingested/failed/digested → digesting → digested|failed` transition. It is constructed with `{ chatService, backendRegistry, emit, queueRegistry }` and shares the per-workspace `WorkspaceTaskQueue` with the ingestion service via the same `WorkspaceTaskQueueRegistry`, so a `cliConcurrency=2` budget covers any combination of ingestion + digestion tasks running together for that workspace. Single-file manual triggers accept `failed` raws as retries and `digested` raws as redigests; batch mode remains scoped to pending work (`ingested` + `pending-delete`) so "Digest All Pending" does not unexpectedly redigest the whole KB.

- **Prompt construction** — `buildDigestPrompt` renders a markdown prompt that names the filename + folder context, the handler tag, the MIME type, and the **relative path** to `converted/<rawId>/text.md` (so the CLI can read additional artifacts — slide PNGs, media, etc. — via its own file tools rather than having everything pasted into the prompt). Handler metadata is stringified into the prompt so the CLI knows up front how many pages/slides to expect. The rules section includes a **source-aware image-consultation rule** keyed on the `> source: <label>` blockquote that the hybrid ingestion handlers emit at the top of each `## Page N` / `## Slide N` section: `pdfjs` and `xml-extract` mean the text was deterministically extracted and the image is backup (consult only when the text seems incomplete or references a visual element); `artificial-intelligence` means the markdown was already reconstructed from the image at ingest time and is the primary source (open the image to verify table cells, figure details, or layout when accuracy matters); `image-only` means no text was extractable and the image IS the content (MUST open). Image paths resolve relative to the converted text file's directory. This replaces the blunt PR #207 rule that required the CLI to open every referenced image — now that `source: artificial-intelligence` and `source: pdfjs`/`xml-extract` already carry reliable text, opening every image was both wasteful (cost) and counter-productive (the AI-generated markdown captures more structure than a fresh AI read of the same pixels).
- **CLI invocation** — The Digestion CLI is resolved from `Settings.knowledgeBase.digestionCliProfileId` (falling back to legacy `digestionCliBackend`) through `ChatService.resolveCliProfileRuntime()`, then `BackendRegistry.get(runtime.backendId)`. The default call uses `runOneShot(prompt, { allowTools: true, workingDir: knowledgeDir, timeoutMs: digestTimeoutMs, cliProfile: runtime.profile })` so the CLI can follow relative paths inside `knowledge/` and account profiles use their isolated auth/config directory. When `kbGleaningEnabled` is true, the same options are passed to `runSessionShot([digestPrompt, gleaningPrompt], ...)`; the first output is parsed as the primary extraction and a non-empty second output is parsed as additional entries. **Adaptive timeout:** `digestTimeoutMs = Math.max(30 * 60_000, unitCount * 10 * 60_000)` where `unitCount` is the chunk's page/slide/section/line span. So small chunks and non-paginated formats bail at 30 min, while a 25-page chunk gets ~4 hours — enough that even Opus on a slow vision model can finish. Missing/unregistered CLI lands as `errorClass='unknown'`.
- **Progress substeps** — The digestion pipeline emits `substep: { rawId, text }` frames before each chunk's CLI analysis and again before parsing entries. It also updates `digestProgress.chunks` as the raw moves through `planning`, per-chunk `digesting`, per-chunk `parsing`, and final `committing`, so the Pipeline tab can show live planned/completed chunks instead of waiting for committed `kb_entry_sources` rows. Combined with the frontend's elapsed-time ticker (started when a raw enters `digesting`), this gives the user a sense of progress during long digestion runs.
- **Error classification** — Each failure mode lands a specific `KbErrorClass` on the raw row so the UI can render actionable copy:
  - **`timeout`** — `runOneShot` exceeded its adaptive `max(30 min, chunkUnitCount × 10 min)` timeout, or the backend adapter surfaced timeout wording such as `timeout`, `timed out`, or Kiro/Bedrock `TimedOut`.
  - **`cli_error`** — CLI exited non-zero or threw an adapter error.
  - **`malformed_output`** — stdout couldn't be parsed into entry-delimited frontmatter + body (also used for a missing `text.md`).
  - **`schema_rejection`** — parsed entries exist but failed field validation (missing title/slug/summary/tags).
  - **`unknown`** — catch-all (including "KB disabled mid-run" and config errors).
- **Entry parsing** — Output is split on `---`-separated entry boundaries. Each chunk is parsed as YAML frontmatter + markdown body and validated against `ParsedEntry` (`title`, `slug`, `summary`, `tags[]`, `body`). The body accumulation loop distinguishes entry-boundary `---` lines from markdown horizontal rules within the body by peeking ahead: when `---` is encountered, the parser scans forward past blank lines and checks whether the next non-blank line matches `title:` (the required first frontmatter field). If it does, the `---` is treated as a new entry boundary; otherwise it is included in the current entry's body as a horizontal rule. The parser is lenient about common CLI output quirks: leading/trailing triple-backtick code fences (e.g. `` ```yaml ... ``` ``) are stripped, preamble prose before the first `---` fence is skipped, and frontmatter keys are lowercased before lookup so `Title:` and `TITLE:` both resolve to `title`. Malformed chunks raise `DigestParseError`, schema violations raise `DigestSchemaError` — both are caught internally and classified. On `malformed_output` or `schema_rejection` failures, the raw CLI output is dumped to `knowledge/digest-debug/<rawId>-<iso>.txt` and the debug path is appended to the error message so the user can inspect exactly what the CLI returned.
- **Strict chunk mode** — The service parses every chunk's primary output and optional gleaning output before deleting stale entries. If any chunk fails, the raw is marked `failed` and previous entries/source lineage remain in place. The Raw tab's Retry button re-runs that raw after the underlying issue is fixed.

- **Zero-addition gleaning** — The shared second-turn prompt requires the exact
  standalone `NO_ADDITIONAL_ENTRIES` text if nothing important was missed. The
  service recognizes this literal marker before entry parsing. Legacy blank
  output remains a zero-addition result where the adapter accepts it, but native
  Antigravity rejects empty results. Nonempty nonmarker prose that parses to zero
  entries is malformed output; the whole raw remains failed without replacing
  its earlier entries or lineage. The marker is not an initial-extraction success.
- **Entry lineage + dedupe** — Each parsed entry is paired with the chunk source range that produced it. Before writing, the digest run merges clear duplicates within the same raw: exact slug matches merge first, then normalized title matches. The first entry's title/slug remain canonical; summaries and bodies are appended when the later duplicate carries non-identical content, tags are unioned in first-seen order, and all distinct source ranges are preserved. Non-matching entries remain separate; there is no LLM semantic merge in this pass.
- **Entry serialization** — `stringifyEntry(entry, opts?)` converts a `ParsedEntry` back to YAML frontmatter + markdown body. The frontmatter always includes `title`, `slug`, `summary`, `tags[]`, and `schemaVersion` in a deterministic order. Optional temporal metadata — `uploadedAt` (ISO 8601 from the raw row's `uploaded_at`) and `digestedAt` (ISO 8601 timestamp of the digestion run) — is appended to the frontmatter when provided via `StringifyEntryOptions`. Values containing YAML-special characters (colons, quotes) are auto-quoted.
- **Entry frontmatter format** — Each `entry.md` on disk has the following YAML frontmatter fields:
  ```yaml
  ---
  title: "Entry Title"
  slug: entry-title
  summary: "One-line summary"
  tags: [tag1, tag2]
  schemaVersion: 1
  uploadedAt: "2026-04-10T08:30:00.000Z"
  digestedAt: "2026-04-10T09:15:00.000Z"
  ---
  ```
  `uploadedAt` records when the raw file was first uploaded; `digestedAt` records when this entry was produced by the Digestion CLI. Both are ISO 8601 strings. These timestamps are informational — they help users and downstream tooling understand the freshness of each entry.
- **Slug collision handling** — `entryId = <rawId>-<slug>`. During redigest, existing entry IDs for the same raw are treated as reusable replacement slots, while IDs already reserved by another entry in the same run or present for another raw get `-2`, `-3`, … suffixes until `entryIdTaken` returns false. Reusing same-raw IDs keeps stable links for unchanged slugs; stale entry embeddings are deleted from the vector store best-effort before replacement embeddings are upserted.
- **Entry writing** — Each entry is staged under `entries/.staging/<rawId>-<uuid>/<entryId>/entry.md` before any stale rows are replaced. After all replacement files stage successfully, existing same-raw entry files are moved to `entries/.backup/<rawId>-<uuid>/`, a `manifest.json` records stale IDs, replacement IDs, and the replacement `digestedAt`, staged directories are renamed into `entries/<entryId>/`, and `replaceEntriesForRawId()` deletes old rows plus inserts replacement `entries`, `entry_tags`, and `kb_entry_sources` rows in a single SQLite transaction. On staging or transaction failure the raw row lands in `failed`, old rows/files are preserved or restored, and no partial DB replacement is committed.
- **Completion** — On success the raw row moves to `status='digested'`, `digestedAt` is stamped, `errorClass/errorMessage` are cleared, and a `kb_state_update` frame is emitted with `raw: [rawId]` and `entries: [entryId, …]`.
- **Pending-delete handling** — When `_runDigest` encounters a `pending-delete` raw it skips the entire CLI pipeline and purges the raw immediately (raw bytes, converted dir, leftover entries, DB rows). The user already deleted the last location — there's nothing to digest. The result carries `purged: true`.
- **Top-level safety net** — The digest pipeline is wrapped in a top-level try/catch so unexpected errors land as `status='failed'` with `errorClass='unknown'` instead of leaving the raw stuck in `digesting` forever.
- **Batch mode** — `enqueueBatchDigest(hash)` lists every `ingested` + `pending-delete` raw (`pending-delete` first so purges happen before digestions) and dispatches each one onto the shared `WorkspaceTaskQueue` in parallel — up to `cliConcurrency` digests run at once. Failures inside the batch don't stop the run — they land on their raw row and the rest still complete. Per-task settles update the unified **digestion session counter** (see below) so the toolbar reports `done / total — ~ETA` across all in-flight tasks.
- **Digestion session counter** — The service holds a per-workspace `sessions` map keyed by hash with shape `{ entriesCreated, pending, total, done, totalElapsedMs, startedAt, chunkProgress, activeChunkKeys }`, created lazily when any digest task enqueues (single via `enqueueDigest`, batch via `enqueueBatchDigest`, or an auto-digest chained by the ingestion orchestrator). One session covers all three paths so concurrent single digests interleaving with a batch or auto-digest run share a single count-up.
  - `_trackPending(hash, +n)` opens the session on the first positive delta into an idle workspace, bumps `total` by the delta, and emits a `kb_state_update { digestProgress }` frame so the KB Browser toolbar can show the new totals immediately.
  - As each raw reaches chunk planning, `_recordChunkPlanning()` / `_recordChunksPlanned()` populate `digestProgress.chunks.total`; `_recordChunkStarted()`, `_recordChunkPhase()`, and `_recordChunkDone()` keep `chunks.active`, `chunks.done`, `chunks.phase`, and `chunks.current` live while a document is processed.
  - After each task settles, `_recordTaskDone(hash, elapsedMs)` bumps `done`, accumulates `totalElapsedMs`, persists the session row to `digest_session` in the KB DB (cheap — sqlite, sub-ms), and emits an updated `digestProgress` snapshot.
  - `_recordEntriesCreated(hash, n)` runs in parallel to bump `entriesCreated` and emit the existing `digestion: { active: true, entriesCreated }` frame.
  - When `pending` drops to zero the service emits a final `digestion: { active: false, entriesCreated }` frame **and** a `digestProgress: null` signal (so the frontend can clear the toolbar indicator without a truthy-check ambiguity), then deletes both the in-memory session and the persisted `digest_session` row.
- **Progress snapshot shape** — `computeDigestProgress({ total, done, totalElapsedMs, chunkProgress? })` is the single source of truth for the frame shape. It computes `avgMsPerItem = round(totalElapsedMs / done)` (0 until the first settle) and, once `done >= 2` and the average is non-zero, appends `etaMs = (total - done) * avgMsPerItem`. When chunk progress exists it also includes `chunks: { done, total, active, phase, current? }`, where `phase` is `planning | digesting | parsing | committing`; `total` grows as queued raws reach the planner, and `current` is the most recently updated raw/chunk because a workspace session can process more than one raw concurrently. Withholding ETA until the second sample lands avoids a wildly fluctuating estimate caused by the first task's CLI warm-up + filesystem cache cost. The same helper runs in `chatService.getKbStateSnapshot` so `GET /workspaces/:workspaceId/kb` can return `digestProgress` consistent with the live WS frames (the snapshot path reads the persisted row and runs it through `computeDigestProgress`).
- **Crash recovery** — On `KbDatabase` construction, `recoverFromCrash()` in `db/schema.ts` flips any stuck `status='digesting'` raws back to `ingested` (nothing can actually be digesting in a freshly-opened DB) and `DELETE FROM digest_session`. A server crash mid-session therefore can't leave the toolbar indicator stuck forever; the next enqueue opens a fresh session. Before the first digest enqueue for a workspace in a process, `KbDigestionService` also scans `entries/.backup/` manifests and `entries/.staging/`: if SQLite already contains the manifest's replacement IDs with the recorded replacement `digestedAt`, the replacement committed and the backup is discarded; otherwise replacement dirs are removed and backed-up stale entry files are restored before retrying. This closes the filesystem/SQLite crash window around redigest replacement.

**Dreaming pipeline:** `KbDreamService` (`src/services/knowledgeBase/dream.ts`) handles the cross-entry synthesis phase that turns digested entries into a knowledge graph of topics and connections. It is constructed with `{ chatService, backendRegistry, emit, kbSearchMcp }` and holds a per-workspace lock (`running` Set) to prevent concurrent dream runs. The lock is acquired synchronously before any async pre-flight checks, so manual endpoint calls and scheduler starts cannot both pass the "not running" check during the initial DB/settings awaits.

- **Two modes:** Incremental (`dream(hash)`) processes only entries with `needs_synthesis = 1`. Full Rebuild (`redream(hash)`) wipes current synthesis graph data (`wipeSynthesis()` removes topics, topic-entry assignments, connections, reflections, and reflection citations) and topic vector embeddings, then reprocesses every entry. Re-Dream deliberately preserves entry vector embeddings so retrieval remains available while synthesis is rebuilt; entries processed during the run refresh their entry vectors, which also repairs KBs whose entry vectors were previously removed by an older Re-Dream path. Re-Dream also preserves `synthesis_runs` and `synthesis_topic_history` so historical topic evolution remains auditable. Both modes are fire-and-forget — the endpoint returns 202 immediately.
- **Retrieval-based pipeline (Phase B):** Replaced the flat-file Discovery→Synthesis two-phase approach with a three-phase retrieval pipeline. No more `_dream_tmp/` directory or `all-topics.txt` dumps — topic discovery is now server-side via embeddings + hybrid search.
  1. **Routing** — Embeds all pending entries (`title — summary`) in batches (50/batch) via the embedding service, upserts those entry vectors into the PGLite vector store, then performs `hybridSearchTopics(text, embedding, 10)` for each entry. Classifies each entry by top match score:
     - **Strong match** (score ≥ `dreamingStrongMatchThreshold`, default 0.75): routed directly to synthesis with all topics above the borderline threshold.
     - **Borderline** (score ≥ `dreamingBorderlineThreshold`, default 0.45): queued for LLM verification.
     - **No match** (score < borderline or no results): queued for new topic creation.
  2. **Verification** — Lightweight LLM call (no MCP tools, `baseRunOptions`) for borderline entries. Batched at 10 entries. Prompt asks yes/no per entry-topic pair. `parseVerificationOutput()` extracts `{ verified: [...], rejected: [...] }` from the CLI response. Verified entries join synthesis groups; rejected entries join the unmatched pool.
  3. **Synthesis** — CLI calls with MCP search tools (`runOptionsWithMcp`) for topic updates. `buildRetrievalSynthesisPrompt()` lists pre-matched topic IDs (CLI uses `get_topic` MCP tool to fetch content) and instructs the CLI to use `search_topics`/`find_similar_topics` for connection discovery. All 10 operations are available. Unmatched entries go through `buildNewTopicCreationPrompt()` with MCP tools enabled.
- **Cold start path** — When no topics exist or no embedding config is available, all entries go through `_runColdStart()`: if an embedding config exists, entry vectors are refreshed before synthesis; entries are then sorted by tags and batched at 10. First batch uses `buildNewTopicCreationPrompt()` without MCP tools (nothing to search). Topics from batch 1 are embedded immediately, so subsequent batches get MCP tools and can search existing topics.
- **Per-batch topic embedding** — After each synthesis batch's `applyOperations()`, `_embedBatchTopics()` embeds only the affected topics (extracted by `extractAffectedTopicIds()` from create/update/delete/merge/split operations). Makes new/updated topics immediately searchable by subsequent batches. A final `_embedTopics()` sweep at run end cleans up stale embeddings.
- **KB Search MCP session** — At dream start, `kbSearchMcp.issueKbSearchSession(hash, hash)` mints a bearer token scoped to the dream run (session key = workspaceId). The token is passed to CLI calls via `mcpServers` in `RunOneShotOptions`. Revoked in the `finally` block after the run. For conversation sessions, the session key is the `convId` — see KB Search MCP server section below.
- **File-reference prompts** — All prompts are lightweight instruction sheets that point the CLI to files on disk. Prompts stay small regardless of KB scale; the CLI reads files using its own tools (`allowTools: true`). Each prompt includes an `EXECUTION_STRATEGY` block instructing multi-agent parallelism when supported.
- **Concurrency** — `Settings.knowledgeBase.cliConcurrency` (default 2, max 10) controls parallel CLI calls within each batch. Batches within a phase are sequential; CLI calls within a batch are parallel. The same setting governs ingestion + digestion + dreaming pipelines uniformly (renamed from `dreamingConcurrency`; legacy key auto-migrated on read).
- **Operation types** — The CLI returns `{ "operations": [...] }` JSON with 10 supported ops: `create_topic`, `update_topic`, `merge_topics`, `split_topic`, `delete_topic`, `assign_entries`, `unassign_entries`, `add_connection`, `update_connection`, `remove_connection`. All ops are parsed and validated by `parseDreamOutput()` then applied transactionally by `applyOperations()` (`src/services/knowledgeBase/dreamOps.ts`). Connection operations pre-check that both endpoint topics exist and return explicit `connection skipped` warnings instead of surfacing raw SQLite foreign-key failures. Dream runs pass `{ runId }` into `applyOperations()`, and every mutating topic op writes a `synthesis_topic_history` row: create (`created`), update (`updated` with old/new content and current entry IDs), merge (`merged_into` rows for removed source topics), split (`split_from` on the source topic with JSON-encoded replacement topic summaries), and delete (`deleted`).
- **Run tracking** — `_run()` generates a UUID `run_id` once the workspace DB is available and inserts `synthesis_runs(status='running', mode='incremental'|'redream')` before the MCP session and CLI work. The `finally` block finishes the row as `completed`, `failed`, or `stopped` with `completed_at`; fatal errors and nonfatal warning summaries are recorded in `error_message`. Pre-flight failures before a workspace DB is available do not create run rows.

- **No-op no-retry synthesis** — When `allowAutomaticOneShotRetry` is false,
  cold-start/synthesis/new-topics output with no parsed operations rejects the
  batch even when an empty operations array has no parser warnings. Pending
  entries must not be cleared or counted processed merely because native
  inference ended normally. This does not prohibit legitimate empty verification,
  connection discovery or reflection results, change retry-enabled adapters, or
  roll back earlier/partially valid operations. Invalid-output debug logging
  remains one attempt. Batch failures retain the existing completed-with-errors
  synthesis-run semantics; a re-dream which already passed preflight can wipe the
  old graph before subsequent execution fails, and does not promise rollback.
- **Error handling** — For retry-enabled adapters, each batch is retried once on thrown failure (`_runCliWithRetry`). Every parse call site additionally goes through `_runCliAndParseWithRetry<T>(adapter, prompt, options, parse, hash, phase)`, which also retries once when the parser reports a JSON-extraction or JSON-parse failure (detected by `hasParseFailure(warnings)`, which matches `/json parse error|no json (object )?found/i`). Structural/schema warnings (e.g. "missing X array", unknown op types) are **not** retried — a retry would not meaningfully change them. When a parse retry is malformed or empty after an initial parse failure, the wrapper throws instead of returning the unusable result; the batch cannot apply operations, increment its processed count, or clear pending synthesis flags. The raw failed outputs are written to `<kb-knowledge-dir>/_dream_debug/parse-failure-<phase>-<ISO-timestamp>.txt` (best-effort; never throws). `<phase>` is one of `verification`, `synthesis`, `new-topics`, `cold-start`, `discovery`, `reflection`. If the first CLI attempt returns no output at all, the wrapper returns `null` — callers preserve their existing empty-output skip behavior (entries stay `needs_synthesis = 1`). Failed batches are skipped; their entries keep `needs_synthesis = 1` for the next run. Dream timeout: 1 200 000 ms (20 minutes per CLI call).
- **Pre-flight check** — At run start, `checkOllamaHealth(cfg)` is called. If Ollama is unreachable, a warning is logged and retrieval routing is skipped (falls through to cold start).
- **God-node detection** — After each dream run, `detectGodNodes()` identifies topics with entry count or connection count > 3× the average (minimum 10). Flagged topic IDs are stored in `synthesis_meta.god_nodes` and surfaced in the Synthesis tab UI with a star badge.
- **Stale cascade** — When entries are deleted (re-digestion, raw purge), `deleteEntriesByRawId()` / `deleteRaw()` mark all surviving entries sharing a topic with the deleted ones as `needs_synthesis = 1` before SQLite cascades remove topic assignments. This preserves the co-topic signal and ensures the next dream run updates affected topics.
- **Materialized views** — After each dream run, `regenerateSynthesisMarkdown()` (`src/services/knowledgeBase/dreamMarkdown.ts`) wipes and recreates `knowledge/synthesis/` with `index.md` (topic table), `topics/<id>.md` (per-topic prose + related + entries), and `connections.md` (full connection graph). The `reflections/` subdirectory is **preserved** during the wipe — reflection markdown is generated separately by `regenerateReflectionMarkdown()`, which writes individual files at `synthesis/reflections/<id>.md`.
- **Connection Discovery (Phase C):** A 4th phase that runs after synthesis and topic embedding, before god-node detection. `_runConnectionDiscovery()` sweeps for missing connections using three strategies:
  1. **Embedding-based sweep** — For each topic, `findSimilarTopics(topicId, 10)` returns similar topics; pairs that already have a connection are filtered out.
  2. **Entry-driven propagation** — `db.listTopicPairsBySharedEntries()` finds topic pairs sharing assigned entries but no existing connection. SQL joins `synthesis_topic_entries` on `entry_id`, groups by topic pair, excludes already-connected pairs (both directions).
  3. **Transitive discovery (2-hop)** — `db.listTransitiveCandidates()` finds pairs (A, C) where A→B and B→C exist but A↔C doesn't. Uses a CTE that unions both directions of connections, joins 2 hops, and returns the intermediate topic + both relationship labels. Constrained to `topicA < topicC` to avoid duplicate pairs.
  - **Deduplication:** Candidates from all three strategies are merged into a `Map<normalizedKey, DiscoveryCandidate>` keyed by sorted topic ID pair. Each candidate accumulates: `embeddingSimilarity`, `sharedEntryCount`, `transitiveSignal` (boolean), `transitivePath` (string description).
  - **Ranking:** Candidates are scored: `embeddingSimilarity * 0.5 + (sharedEntryCount / maxEntryCount) * 0.3 + (transitiveSignal ? 0.2 : 0)`. Top 50 candidates are selected (`DISCOVERY_CANDIDATE_CAP = 50`).
  - **LLM verification:** Candidates are batched at 5 (`DISCOVERY_BATCH_SIZE = 5`). Each batch sends a `buildConnectionDiscoveryPrompt()` with rich context per candidate pair: both topic titles + summaries + full content, existing connections for both topics, assigned entry titles + summaries, shared entries, and the discovery signal description. The LLM returns `{ results: [{ topic_a, topic_b, accept, source_topic, target_topic, relationship, confidence, evidence }] }` — the LLM decides directionality. `parseDiscoveryOutput()` extracts accepted connections. Accepted connections are persisted via `db.upsertConnection()`.
  - **Post-discovery:** Markdown is regenerated a second time (connections may have been added). God-node detection runs after discovery.
  - **Constants:** `DISCOVERY_CANDIDATE_CAP = 50`, `DISCOVERY_BATCH_SIZE = 5`, `DISCOVERY_EMBEDDING_TOP_K = 10`.
- **Reflection (Phase E):** A 5th phase that runs after discovery as the final stage before god-node detection. `_runReflection()` generates cross-cluster insights by examining groups of connected topics.
  - **Deterministic checks** — Before LLM calls, three cleanup passes run: (0) **Orphan topic cleanup** — `_deleteOrphanTopics()` removes topics with zero entry assignments (may have been orphaned by cascade-deletes since the last run). (1) **Stale topic detection** — identifies topics whose prose (`content`) is older than the newest assigned entry's `digested_at`, marking them for re-synthesis in a future run. (2) **Delete stale reflections** — any existing reflection whose cited entries have been changed, deleted, or lost via cascade since the reflection was created is removed via `db.deleteReflections(staleIds)` (using `db.listStaleReflectionIds()`, which checks three conditions: orphaned entries via LEFT JOIN, re-digested entries via timestamp comparison, and lost citations via `COUNT(c.entry_id) < r.original_citation_count`).
  - **Cluster identification** — `identifyTopicClusters()` uses BFS on the `synthesis_connections` graph to find connected components containing 2+ topics. Each cluster is a set of topic IDs that are transitively connected. Capped at 20 clusters per run (`REFLECTION_CLUSTER_CAP = 20`) to bound LLM cost.
  - **LLM reflection** — For each cluster, `buildReflectionPrompt()` assembles a prompt containing the cluster's topic summaries, inter-topic connections, and summaries of assigned entries. The CLI returns reflections with inline `[Entry: title](entry-id)` citations. Each reflection has a `type` field: `pattern` (recurring theme), `contradiction` (conflicting information), `gap` (missing coverage), `trend` (directional change), or `insight` (general observation). `parseReflectionOutput()` extracts the structured reflections and their citations from the CLI response.
  - **Storage** — Existing reflections are wiped before regenerating (`db.wipeReflections()`). New reflections are stored in the `synthesis_reflections` table (with `original_citation_count` set to the number of cited entries at insertion time) and their citations in `synthesis_reflection_citations`. Markdown files are written at `synthesis/reflections/<id>.md` via `regenerateReflectionMarkdown()`.
  - **Progress** — Emitted via `_emitDreamProgress('reflection', done, total, hash)` so the frontend dream banner and Synthesis tab can track reflection progress.
  - **Exported functions** — `dream.ts` exports three reflection helpers for testability: `parseReflectionOutput()` (extracts structured reflections + citations from CLI output), `identifyTopicClusters()` (BFS connected-component finder), and `buildReflectionPrompt()` (assembles per-cluster LLM prompt).
  - **KbDatabase methods** — The public facade delegates reflection storage to `db/reflections.ts` and graph cleanup/counting to `db/synthesisGraph.ts`. `insertReflection()` writes a reflection + its citations in a single transaction, storing `citedEntryIds.length` as `original_citation_count`. `listReflections()` returns all reflections with citation counts and stale flags. `getReflection(id)` returns a single reflection with its `citedEntryIds` array. `wipeReflections()` drops all rows from `synthesis_reflections` and `synthesis_reflection_citations`. `listStaleReflectionIds()` returns reflection IDs where: cited entries were deleted (LEFT JOIN NULL), re-digested after the reflection's `created_at`, or lost via cascade (`COUNT < original_citation_count`). `_countStaleReflections()` returns the stale count for the synthesis snapshot. `deleteReflections(ids)` removes specific reflections by ID. `_deleteOrphanTopics()` removes topics with zero entry assignments (called inside `deleteRaw()` and at dream pipeline start).
- **WS events** — `_emitSynthesisChange(hash)` emits `kb_state_update { changed: { synthesis: true } }` on run start/end. `_emitDreamProgress(phase, done, total, hash)` persists `synthesis_meta.dream_progress` and emits progress frames with `dreamProgress: { phase: 'routing' | 'verification' | 'synthesis' | 'discovery' | 'reflection', done, total, startedAt?, phaseStartedAt? }` for the frontend dream banner, Synthesis tab, and Pipeline tab. An initial `done: 0` frame is emitted immediately before the first CLI call so the frontend exits the "Starting…" state within seconds. `requestStop(hash)` emits a frame with `changed: { synthesis: true, stopping: true }` immediately so the UI can render the "Stopping…" state before the in-flight batch finishes.
- **Cooperative stop** — `requestStop(hash)`, `isStopRequested(hash)` public methods. Backed by a private `stopRequested: Set<string>` alongside `running`. `_checkStop(hash, result)` is called between top-level phases in `_run` (after synthesis, after topic embedding, after discovery, before reflection) and between batches in every phase loop: retrieval synthesis batch groups, unmatched new-topic batches, cold-start batches, discovery batches, and reflection clusters. When a stop is honored it sets `result.stopped = true`, writes `synthesis_meta.status = 'idle'` and `synthesis_meta.stopped_at = <now>`, and returns early — the `finally` block then marks the current `synthesis_runs` row `stopped`, clears `running` and `stopRequested`, revokes the MCP session, and emits the final `synthesis: true` frame. **`last_run_at` is deliberately not updated on a stop** (it's not a natural completion). Already-committed per-batch work (`applyOperations` + `clearNeedsSynthesis`) persists, so the next `dream()` call is incremental and picks up any entries still flagged `needs_synthesis = 1`. `DreamResult.stopped: boolean` lets callers distinguish stop from normal completion or error. Stop latency is bounded by `DREAM_TIMEOUT_MS` (20 min) in the worst case — the current CLI call runs to completion before the next boundary check. Not a pause/resume: next Dream/Re-Dream click is the resume mechanism.
- **Auto-Dream scheduler** — `KbDreamScheduler` (`src/services/knowledgeBase/autoDream.ts`) starts from `server.ts` after `chatService.initialize()` and stops during chat-route shutdown. It scans `chatService.listKbEnabledWorkspaceHashes()` every 60 seconds, which returns only KB-enabled active workspaces, reads each workspace's normalized `kbAutoDream` config, and opens the workspace KB DB with `getKbDb(hash)` only for enabled workspaces whose schedule is not off. See [ADR-0029](adr/0029-schedule-knowledge-base-auto-dream-per-workspace.md).
  - **Off** does nothing and cancels scheduler ownership of any window-started run for that workspace.
  - **Interval** starts incremental `dream(hash)` when pending synthesis exists and `last_run_at + intervalHours` is due. If a dream is already running when the next interval arrives, the scheduler skips starting another run and lets the current run continue.
  - **Window** uses local server time and starts incremental dreaming only while the current time is inside `[windowStart, windowEnd)`, including overnight windows such as `22:00` to `02:00`. If the scheduler started the current run and the window closes, it calls `requestStop(hash)`. Manual dream runs are never stopped by the scheduler.
  - **Continuation model** uses the existing cooperative stop semantics instead of persisted checkpoints. Committed batches clear `needs_synthesis`; unprocessed or failed batches keep `needs_synthesis = 1`; the next scheduled incremental run resumes from those pending entries. The important caveat is stop latency: an in-flight CLI/model call is allowed to finish before the stop is observed.
- **Stale status recovery** — On DB construction, any `synthesis_meta.status = 'running'` is reset to `'idle'`. This prevents the UI from showing a stale "Dreaming in progress" state after a server restart that killed a mid-dream process.

**KB Search MCP server** (`src/services/kbSearchMcp/index.ts`, `src/services/kbSearchMcp/stub.cjs`): Exposes knowledge base search and ingestion tools to CLIs during both dreaming and conversation sessions via the MCP stdio protocol. Follows the same two-process pattern as the Memory MCP server.

- **Stub** (`stub.cjs`) — Dependency-free CommonJS process spawned by CLIs as an MCP server. Env vars: `KB_SEARCH_TOKEN`, `KB_SEARCH_ENDPOINT`. Server name: `agent-cockpit-kb-search`. Implements minimal MCP protocol (`initialize`, `tools/list`, `tools/call`). Forwards tool calls as `POST { tool, arguments }` to the HTTP endpoint with `X-KB-Search-Token` header.
- **10 tools:**
  - `search_topics({ query, limit? })` — Hybrid search (semantic + keyword) over all topics. Handler: embed query → `store.hybridSearchTopics()`. Falls back to `store.keywordSearchTopics()` silently when Ollama is unavailable. Returns `{ topics: [{ topic_id, title, summary, score }] }`.
  - `get_topic({ topic_id })` — Full topic content + connections + entries. Handler: `db.getTopic()` + `db.listConnectionsForTopic()` + `db.listTopicEntryIds()`. Returns `{ topic_id, title, summary, content, connections[], entries[] }`.
  - `get_topic_neighborhood({ topic_id, depth?, limit?, min_confidence?, include_entries? })` — Bounded graph traversal over synthesized topic connections. Handler: `db.getTopic()` for the seed, `db.listAllConnections()` filtered by confidence, then undirected BFS capped at `depth <= 2` (default 1). Paths preserve stored edge direction even though discovery treats edges as undirected. Default `min_confidence='inferred'` includes `extracted` + `inferred` and excludes `speculative`; `speculative` is opt-in. `db.detectGodNodes()` supplies a score penalty so broad topics rank lower. Returns `{ seed_topic, topics: [{ topic_id, title, summary, distance, score, path, entries? }] }`.
  - `find_similar_topics({ topic_id, limit? })` — Embedding-based similarity. Handler: `store.findSimilarTopics()`. Returns empty results silently when embeddings are unavailable (pure embedding-based, no keyword fallback). Returns `{ topics: [{ topic_id, title, summary, score }] }`.
  - `find_unconnected_similar({ topic_id, limit? })` — Similar topics that have NO existing connection to the given topic. Handler: `store.findSimilarTopics()` filtered against `db.listConnectionsForTopic()`. Over-fetches by `limit + 20` from the vector store to compensate for filtered-out connected topics. Returns empty results silently when embeddings are unavailable. Returns `{ topics: [{ topic_id, title, summary, score }] }`.
  - `search_entries({ query, limit? })` — Hybrid search over entries. Handler: embed query → `store.hybridSearchEntries()`. Falls back to `store.keywordSearchEntries()` silently when Ollama is unavailable. Returns `{ entries: [{ entry_id, title, summary, score }] }`.
  - `list_documents({ query?, limit? })` — Lists converted source documents from `kb_documents`, optionally filtered by filename/description. `limit` is clamped to `1..100` with default `20`. Returns `{ documents: [{ raw_id, doc_name, doc_description, unit_type, unit_count, structure_status, updated_at }] }`.
  - `get_document_structure({ raw_id, offset?, limit? })` — Returns one document's structure metadata and a bounded page of `kb_document_nodes` rows without full body text. `offset` defaults to `0`; `limit` is clamped to `1..500` with default `200`; the response includes `{ node_count, offset, limit, truncated }` so agents can request later pages for very large PDFs and slide decks.
  - `get_source_range({ raw_id, start_unit, end_unit })` — Reads a bounded range from `converted/<rawId>/text.md`. Page and slide documents are sliced by `## Page N` / `## Slide N` blocks, section documents by heading order, line documents by line number, and fallback documents only allow range `1..1`. Ranges are capped at 25 units and 80,000 returned characters. The response includes referenced relative media paths.
  - `kb_ingest({ file_path })` — Ingest a local file into the workspace knowledge base. Handler: reads the file from disk, copies it to `knowledge/raw/` under a `conversation-documents` folder, and calls `kbIngestion.enqueueUpload()`. Respects the workspace's `kbAutoDigest` toggle (auto-digest triggers if enabled). Returns `{ ok, raw_id, filename, deduped }` on success, `{ error }` on failure. Requires `KbIngestionService` to be passed to the MCP factory.
- **Session registry** — `Map<token, { workspaceHash }>` keyed by bearer token, with a reverse `Map<sessionKey, token>` for revocation. The `workspaceHash` property name is legacy; current callers pass `workspaceId`. `issueKbSearchSession(sessionKey, hash)` accepts a workspace reference, mints a token, and returns `{ token, mcpServers: McpServerConfig[] }`. `revokeKbSearchSession(sessionKey)` removes the token. Reuses existing tokens for the same session key. For dreaming, `sessionKey` = workspaceId. For conversations, `sessionKey` = `convId` — tokens are issued alongside Memory MCP on message send, and revoked on session reset or conversation delete.
- **Ollama fallback** — When `embedText()` throws (Ollama down, model not found, etc.), `search_topics` and `search_entries` silently degrade to keyword-only search via `keywordSearchTopics`/`keywordSearchEntries`. `find_similar_topics` and `find_unconnected_similar` return empty results since they are purely embedding-based. Fallbacks are logged at `console.warn` level.
- **Router** — `POST /kb-search/call` (mounted at `/mcp/kb-search/call` via `router.use('/mcp', ...)`). Auth via `x-kb-search-token` header. Dispatches by `tool` field to handler functions. 401 for invalid/missing token, 400 for unknown tool, 500 for handler errors.

**Embedding infrastructure** (`src/services/knowledgeBase/embeddings.ts`, `src/services/knowledgeBase/vectorStore.ts`): Phase A of the three-layer retrieval architecture (#126). Provides per-workspace vector + full-text search over entries and topics using PGLite (embedded WASM PostgreSQL) with pgvector and Ollama for embeddings.

- **Embedding service** (`embeddings.ts`) — Stateless Ollama client wrapping the `/api/embed` endpoint. `embedText(text, cfg?)` embeds a single string; `embedBatch(texts, cfg?)` embeds multiple in one HTTP call (Ollama accepts `input: string[]`). `checkOllamaHealth(cfg?)` performs a quick connectivity + model probe. `resolveConfig(cfg?)` applies defaults: model `nomic-embed-text`, host `http://localhost:11434`, dimensions `768`.
- **PGLite vector store** (`vectorStore.ts`) — `KbVectorStore` class, one instance per workspace cached by `src/services/chat/workspaceKnowledgeStore.ts`. Database directory: `knowledge/vectors/` (PGLite uses a directory, not a single file). Schema:
  - **`store_meta`** — `(key, value)` key/value table tracking `model` and `dimensions` for mismatch detection.
  - **`entry_embeddings`** — `(entry_id PK, title, summary, embedding vector(N), tsv tsvector GENERATED)`. tsvector is weighted: title=A, summary=B. HNSW index on `embedding vector_cosine_ops`. GIN index on `tsv`.
  - **`topic_embeddings`** — Same schema shape as entries, keyed on `topic_id`.
- **Search operations:**
  - `vectorSearchEntries/Topics(queryEmbedding, topK)` — cosine-distance nearest neighbours via `<=>` operator.
  - `keywordSearchEntries/Topics(query, topK)` — `plainto_tsquery` + `ts_rank` BM25-style full-text search.
  - `hybridSearchEntries/Topics(query, queryEmbedding, topK)` — reciprocal rank fusion (RRF, k=60) of vector + keyword results. Fetches 2×topK from each, merges by RRF score.
  - `hybridSearch(query, queryEmbedding, topK)` — searches both entries and topics, interleaved by score.
  - `findSimilarTopics(topicId, topK)` — topic-to-topic similarity by embedding distance.
- **Lifecycle hooks:**
- **After digestion** — `_embedEntries()` in `KbDigestionService` embeds each new entry's `title — summary` text via `embedBatch()` and upserts into the vector store. Redigestion and raw purge paths call `store.deleteEntry(entryId)` for removed entries before/alongside DB and file cleanup so stale vectors do not outlive deleted entry rows. Best-effort: failures are logged but don't fail the digestion or purge.
  - **During dreaming (per-batch)** — `_embedBatchTopics()` embeds only the topics affected by each synthesis batch's operations, making them immediately searchable by subsequent batches.
  - **After dreaming (final sweep)** — `_embedTopics()` in `KbDreamService` re-embeds all topics (topics may be created/updated/merged/split), removes stale topic embeddings for deleted topics. Best-effort.
  - **Maintenance rebuild** — `rebuildKbVectorIndex()` in `src/services/knowledgeBase/vectorMaintenance.ts` backs `POST /kb/vector-index/rebuild`. It requires an enabled KB and saved embedding config, then embeds all current SQLite entries and topics in 50-item batches, upserts them into the PGLite vector store, and removes stale vector rows whose IDs no longer exist. If the existing PGLite vector store cannot open, the rebuild path uses `WorkspaceKnowledgeStore.resetVectorStore()` through the `ChatService` facade to close/evict the cached handle, remove only `knowledge/vectors/`, create a fresh PGLite store, and continue rebuilding from SQLite. This repairs missing, incomplete, or corrupt derived vector coverage without running Dream/Re-Dream and without mutating synthesis topics, connections, reflections, or `needs_synthesis`.
  - **Dreaming routing** — `_runWithRetrieval()` embeds pending entries, upserts those entry vectors, and uses `hybridSearchTopics()` to classify matches by score threshold (strong/borderline/none) for retrieval-based topic routing. `_runColdStart()` also refreshes entry vectors when embedding is configured, so Re-Dream can repair missing entry vector coverage without re-digesting files. Full Re-Dream clears only `topic_embeddings` via `wipeTopicEmbeddings()`; `wipeAllEmbeddings()` remains reserved for provider/model dimension resets.
- **Dimension change handling** — `KbVectorStore._initSchema()` reads the stored `dimensions` from `store_meta` on construction. If it differs from the requested dimensions, both `entry_embeddings` and `topic_embeddings` tables are dropped and recreated with the new vector size. `ChatService.setWorkspaceKbEmbeddingConfig()` detects model/dimension changes and closes + evicts the cached vector store so the next access rebuilds with the new schema.
- **Per-workspace config** — `WorkspaceIndex.kbEmbedding` stores `{ model?, ollamaHost?, dimensions? }`. Defaults: `nomic-embed-text`, `http://localhost:11434`, `768`. Config is read by the digest and dream services via `chatService.getWorkspaceKbEmbeddingConfig(hash)`. When no config is set, embedding is skipped (entries/topics are still created in SQLite, just not embedded).

**Per-image AI conversion + downscaling helper (`src/services/knowledgeBase/ingestion/pageConversion.ts`):** Shared hybrid AI-assisted ingestion implementation (see `docs/design/knowledge-base/ingestion-hybrid.md`). Two exports:

- `convertImageToMarkdown(imagePath, { adapter, model?, effort?, cliProfile?, timeoutMs? }) → { markdown, retried }` — a policy-aware wrapper with at most one automatic retry over `adapter.runOneShot` that converts one image (PDF page render, slide render, embedded DOCX figure, or standalone uploaded image) into clean Markdown using the **unified image-to-Markdown prompt** (design §8). Behavior:
  - Sets `workingDir` to the image's parent directory and `allowTools: true` so the CLI can use its `Read` tool. The prompt references the image by basename so it works regardless of the absolute path.
  - Retries once if `runOneShot` throws **or** returns empty/whitespace output, unless the adapter's server-only `allowAutomaticOneShotRetry` policy is false (CoCo), which permits only the first attempt. Throws the last error after the permitted attempts; handlers preserve existing image-only fallbacks and record actual `aiRetries` (0 for CoCo failure, 1 after a permitted failed retry). `retried` is true only when a permitted second attempt succeeds.
  - Default per-image timeout is 10 minutes (vs. an adaptive `max(30 min, pageCount × 10 min)` for whole-document digestion).

- `ensureAiReadyImage(srcPath, destPath, format?) → string` — preparation helper handlers run **before** `convertImageToMarkdown`. Under the default format policy, if the source's long edge exceeds **`MAX_LONG_EDGE_PX = 2576`**, the helper decodes via `@napi-rs/canvas`, draws a proportionally-scaled copy, encodes to PNG, writes it to `destPath`, and returns `destPath`. Otherwise (or when `loadImage` throws — SVG, video, unsupported codec, malformed bytes) it returns `srcPath` unchanged with no write. The 2576 cap keeps each image under ~4,800 vision tokens for typical aspect ratios and avoids provider-side rejections on multi-MB inputs. The returned path is what the caller hands to `convertImageToMarkdown` **AND** embeds as the markdown link in `text.md`, so the same downscaled file serves both ingestion-time AI **and** digestion-time CLI reads. Re-encoding to PNG drops EXIF/color-profile/animation metadata on the downscaled copy, but the original at `srcPath` is never modified — KB Browser still serves the full-fidelity file for human viewing. Convention across handlers: the destination path is always `<srcPath>.ai.png` (sibling on disk), so a 5 MB `figure.jpg` becomes `figure.jpg` (preserved) + `figure.jpg.ai.png` (downscaled, ≤2576 px long edge). When a sibling is written, handlers add it to `mediaFiles[]` alongside the original.

- `HandlerInput` exposes `ingestionAdapter?`, `ingestionModel?`, `ingestionEffort?` so handlers (PRs 3–6 of the design sequence) can plumb the configured Ingestion CLI through to `convertImageToMarkdown`. When `ingestionAdapter` is undefined, hybrid handlers will skip the AI conversion path entirely and produce image-only output, but `ensureAiReadyImage` still runs for every image so digestion-time CLI reads stay under the cap regardless of when a CLI gets configured.

`ensureAiReadyImage` also accepts optional `format:'png'`. Each visual handler
passes `adapter.oneShotImageFormat` (CoCo: png; existing adapters: undefined).
When PNG is required, decodable non-PNG inputs get a `.ai.png` sibling even
below the size cap, without upscaling. Originals stay unchanged, both files
remain in mediaFiles, and Markdown links/explicit attachments use the prepared
file. Passthrough metadata uses `aiImagePrepared:true` for CoCo preparation;
legacy `downscaled:true` remains unchanged. The independent native model/version/
PNG byte gates still apply; this does not enable native JPEG/PDF transport.

Dreaming's retry wrappers also honor `allowAutomaticOneShotRetry:false`:
execution errors never resend, and empty output or parser warnings with no
usable parsed items fail the batch before applying operations/clearing pending
entries, with a single debug response on validation failure. Partially valid
output applies once with its per-item warnings recorded as run errors. Base defaults preserve other adapters' existing
retry behavior. Native CoCo KB certification and exact limits are recorded in
[the KB workflow contract](spec-cortex-code.md#knowledge-base-workflows-p6-c37c38).

**Format handlers (`src/services/knowledgeBase/handlers/`):** Retry and image-preparation behavior honors the adapter policies above.
- **`pdf.ts`** — Hybrid per-page pipeline: each page is (1) rasterized to a 196 DPI PNG (always), (2) probed for layout signals via `pdfjs`, then (3) classified as **safe-text** or **needs-ai**. The classifier sits in `src/services/knowledgeBase/ingestion/pdfSignals.ts` and combines two heuristics — `figureCount` from the page's operator list (counts `paintImageXObject` / `paintInlineImageXObject` / `paintInlineImageXObjectGroup` / `paintImageXObjectRepeat` ops, resolved from `unpdf.getResolvedPDFJS().OPS`) and `tableLikely` from the text-item layout (buckets `TextItem`s by Y within `rowTolerance=2.0`, requires ≥`minTableRows=3` rows of ≥`minColumnsPerRow=2` items each, with column X-coordinates aligning across rows within `xTolerance=5.0`). Either probe throwing produces conservative needs-ai signals (`figureCount=1`). A page is **safe-text** when `figureCount === 0 && !tableLikely` — its body in `text.md` is the `pdfjs` extracted text. Otherwise it's **needs-ai** and the handler calls `convertImageToMarkdown(imagePath, { adapter, model, effort })` against the configured Ingestion CLI. When AI conversion fails (after the permitted attempts) or no Ingestion CLI is configured, the page falls back to `image-only` — markdown contains just the image link. Each page section is a `## Page N` block prefixed with a single-line annotation `> source: pdfjs|artificial-intelligence|image-only | figures: N | table-likely: T/F`, followed by the body (when any) and **always** the `![Page N](pages/page-NNNN.png)` image link. After every successful rasterize, the handler also runs `ensureAiReadyImage(absImagePath, absImagePath + '.ai.png', adapter?.oneShotImageFormat)` — typical 8.5×11 pages at 196 DPI render to 1666×2156 px, fit under the 2576 px cap, and need no sibling; oversized formats such as Legal, B-size, or A3 pages get a `.ai.png` sibling capped to 2576 px, the markdown image link is rewritten to point at the sibling, both originals and siblings are tracked in `mediaFiles[]`, and the AI call (when on the needs-ai path) reads from the sibling. Per-page render failures are isolated (a single bad page doesn't kill the whole doc); the section is forced to `image-only` with a `> source: image-only | note: failed to rasterize this page (...)` annotation, and the page numbers are surfaced in `metadata.failedPages`. Metadata: `pageCount`, `renderedPageCount`, `rasterDpi` (always 196), `sourceCounts` (object: `{ pdfjs?: N, "artificial-intelligence"?: N, "image-only"?: N }`), and `pages` (array of `{ pageNumber, source, figureCount, tableLikely, extractedChars, aiCallDurationMs, aiRetries, renderError? }`). Handler tag: `pdf/rasterized-hybrid`. Media files include rendered page images plus any `.ai.png` siblings produced by the downscale step.
- **`docx.ts`** — Hybrid `pandoc + per-image AI description` pipeline. Step 1 shells out to `pandoc` via the shared `runPandoc` helper (`--from=docx --to=gfm --extract-media=<outDir>/media --wrap=none <tempDocx>`); pandoc is the only tool in the stack that preserves semantic tables from OOXML, so the previous `mammoth`-based path's flat-prose tables are gone. The handler buffers the upload to a temp `.docx`, runs pandoc, flattens pandoc's nested `media/media/` output into a single `media/` dir, and prepends `# <filename>`. Pandoc emits image references in **two forms** that both get rewritten by basename: relative-path markdown (`![](./media/media/foo.png)`) for plain images, and absolute-path raw HTML (`<img src="/abs/.../media/media/foo.png" style="…" />`) for images that carry inline width/height styling — the markdown spec can't represent inline sizing, so pandoc falls back to HTML and absolutizes the `src`. The handler matches both by basename via a shared `findFlattenedRel` helper, so a single image referenced multiple ways still resolves to one collision-safe `media/<basename>` path. Step 2 walks each extracted image: it measures the natural width via `@napi-rs/canvas.loadImage` and skips icons/logos/dividers (`width < 100px` → `source: too-small`). Otherwise, when an Ingestion CLI is configured, it calls `convertImageToMarkdown(absolutePath, { adapter, model, effort })` and **appends a quoted `> Image description (source: artificial-intelligence): …` block** right after every reference to that image in the markdown (multi-line descriptions get `> ` on every line so they render as a single blockquote). Both reference forms (`![alt](mediaRel)` and `<img ... src="mediaRel" ...>`) get the description appended. Per-image failures fall back to the bare image link (`source: ai-failed`); when no Ingestion CLI is configured, the bare link stays put with `source: no-adapter`. Width-measurement decode failures fall through to the AI step (vision can sometimes still read a bytes-corrupt image). Each eligible image also goes through `ensureAiReadyImage(abs, abs + '.ai.png', adapter?.oneShotImageFormat)` before the AI call; when a `.ai.png` sibling gets written, a small `rewriteRefsToSibling` helper rewrites **both** reference forms — markdown `![alt](media/foo.png)` and pandoc's HTML fallback `<img src="media/foo.png" style="…">` — by escaping the rel and running two `RegExp.replace` passes against the markdown buffer, so the inline-style attributes are preserved. The sibling rel is also pushed into `mediaFiles[]` alongside the original. Returns `handler: 'docx/pandoc-hybrid'`. Metadata: `wordCount`, `mediaCount`, `sourceCounts` (`{ artificial-intelligence?: N, too-small?: N, no-adapter?: N, ai-failed?: N }`), and `images` (array of `{ mediaPath, width, source, aiCallDurationMs, aiRetries }`). **Pandoc is required** — the route layer rejects `.docx` uploads pre-flight when `detectPandoc()` reports missing. Legacy `.doc` (OLE binary format) is unsupported end-to-end: the route returns a `400` with the message `Legacy .doc format is not supported. Please resave the document as .docx…`.
- **`pptx.ts`** — Hybrid per-slide pipeline: each visible slide is (1) parsed for body + speaker notes from `ppt/slides/slideN.xml` and `ppt/notesSlides/notesSlideN.xml` via `adm-zip` + `fast-xml-parser` (`removeNSPrefix: true`), (2) probed for layout signals on the **raw namespaced XML** (regex-scanned *before* `removeNSPrefix` strips prefixes), then (3) classified as **safe-text** or **needs-ai**. The signal extractor sits in `src/services/knowledgeBase/ingestion/pptxSignals.ts` and combines two heuristics — `figureCount` (count of `<p:pic>` + `<c:chart>` tags; charts are particularly important because XML extraction loses chart data entirely — chart series live in a separate chart part, not in the slide's `<a:t>` runs) and `tableLikely` (`<a:tbl>` present, since tables flatten to a sequence of disconnected text runs without geometry, which the digestion CLI can't reconstruct into a Markdown table). A slide is **safe-text** when `figureCount === 0 && !tableLikely` — its body is the joined `<a:t>` text. Otherwise it's **needs-ai**: when a rasterized slide image exists AND an Ingestion CLI is configured, the handler calls `convertImageToMarkdown(absolutePath, { adapter, model, effort })` and uses the AI markdown as the body (`source: artificial-intelligence`). On AI failure (after the permitted attempts), the slide falls back to `image-only` with an empty body and the image link — **the XML body is intentionally dropped** because it's the same text we already declared insufficient (charts/tables flatten poorly), so keeping it would contradict why we routed to AI. When no Ingestion CLI is configured but the rasterized image exists, the slide is `image-only` directly (empty body, image link). When **no rasterized image is available** (rasterization off or that specific slide failed to render), needs-ai slides fall back to `xml-extract` because there's nothing else to offer; the section carries `note: no slide image available; using XML extraction`. **Speaker notes are preserved on every slide regardless of source** — they're a separate text stream from the slide body, so the chart/table issue that drove `needs-ai` doesn't apply to author-written notes. Each section is a `## Slide N` block prefixed with a single-line annotation `> source: xml-extract|artificial-intelligence|image-only | figures: N | table-likely: T/F` (with an optional `| note: …` for fallback context), followed by the body (when any), the optional `### Speaker Notes` block, and the `![Slide N](slides/slide-NNN.png)` link when the slide was rasterized. **Hidden slides** (those with `show="0"` on the `<p:sld>` root element) are filtered out and the survivors are renumbered 1..N — this is required because LibreOffice's PDF export *also* skips hidden slides when rasterizing, so keeping them in the markdown with their original numbers would drift "Slide N" out of sync with `slides/slide-NNN.png` and attach notes/body to the wrong image. A short `> **Note:** X of Y slides in this deck are marked hidden…` line is injected near the bottom of `text.md` whenever `hiddenSlideCount > 0` so downstream digestion sees the skip. The trailing `## Embedded Media` block continues to list `ppt/media/*` files (the deck's original embedded images, separate from the slide rasterizations). Slide rasterization itself lives in a sibling module `src/services/knowledgeBase/ingestion/pptxSlideRender.ts` so it can be stubbed via `jest.spyOn` for AI-path tests; it shells out to `soffice --headless --convert-to pdf --outdir <tmp>` and then uses `unpdf`'s `renderPageAsImage` backed by a statically-imported `@napi-rs/canvas` (with a pre-built `CanvasFactory` passed to `getDocumentProxy` so pdfjs's internal auxiliary canvases also go through the native backend) to rasterize each slide into `slides/slide-NNN.png` at `PPTX_SLIDE_RASTER_SCALE = 7 / 3` (168 DPI). Common 16:9 slides exported as 960x540 PDF points render to 2240x1260 px, exact 28 px multiples under the 2576 px long-edge cap. When `convertSlidesToImages` is requested at ingestion time, the handler refreshes `LibreOfficeStatus`; if unavailable, it records `slideImagesWarning` in metadata and injects a "Slide rasterization note" into `text.md` explaining LibreOffice is missing. Both image streams — rasterized slides AND the `ppt/media/*` embedded media — flow through a shared `downscaleAll(rels, outDir, format?)` helper that calls `ensureAiReadyImage(abs, abs + '.ai.png', format)` per file in parallel. The result is a `DownscaledImage` record per source image (`{ storeRel, linkRel, absLinkPath }`); when a sibling was written, `linkRel`/`absLinkPath` point at the `.ai.png`, otherwise they alias the original. The handler uses `linkRel` for both the per-slide markdown image link AND the trailing **`## Embedded Media`** block (`![<basename>](linkRel)`), and `absLinkPath` for the AI call when the slide is on the needs-ai path. `mediaFiles[]` aggregates both originals and any siblings. Returns `handler: 'pptx/hybrid'`. Metadata: `slideCount` (visible), `totalSlideCount` (visible + hidden), `hiddenSlideCount`, `embeddedMediaCount`, `slidesToImagesRequested`, `slideImagesWarning?`, `renderedSlideCount`, `sourceCounts` (`{ "xml-extract"?: N, "artificial-intelligence"?: N, "image-only"?: N }`), and `slides` (array of `{ slideNumber, source, figureCount, tableLikely, extractedChars, hasImage, aiCallDurationMs, aiRetries, note? }`).
- **`passthrough.ts`** — Handles text types (`txt, md, json, yaml, csv, tsv, log, xml, html, rst, markdown, htm, yml`) and image types (`png, jpg, jpeg, gif, webp, svg, bmp`). Markdown is inlined verbatim under the filename header; other text gets wrapped in a code fence tagged with the file extension. Full content is preserved regardless of file size — no truncation. **Image uploads run through the same hybrid path as PDF pages / PPTX slides / DOCX figures:** the bytes are written to `media/<filename>` first, then — when an Ingestion CLI is configured AND the extension is in the AI-eligible set (`png/jpg/jpeg/gif/webp/bmp`) — the on-disk image is sent through `convertImageToMarkdown(absolutePath, { adapter, model, effort })` and the AI's Markdown is inlined above the `![filename](media/filename)` reference (`source: artificial-intelligence`). Without an adapter, on AI failure (after the permitted attempts), or for `.svg` (always skipped — text-based, no vision benefit), the body falls back to `source: image-only` with a `> note: …` annotation explaining why and the bare image link. For non-SVG image uploads, the on-disk PNG/JPEG/etc. is also passed through `ensureAiReadyImage(mediaPath, mediaPath + '.ai.png', adapter?.oneShotImageFormat)` — when the long edge exceeds 2576 px or the adapter requires PNG normalization, a `.ai.png` sibling is written, the markdown link is rewritten to point at the sibling, and both originals + siblings end up in `mediaFiles[]`. The same downscaled file feeds both the ingestion-time AI call and digestion-time CLI reads. Output structure: `# <filename>` → `> source: artificial-intelligence|image-only [| note: …]` → AI markdown (when any) → `![<filename>](media/<filename>[.ai.png])`. Metadata: `byteLength` always; for image uploads also `source`, `sourceCounts` (`{ artificial-intelligence?: 1, image-only?: 1 }`), `aiCallDurationMs`, `aiRetries`, optional `note`, and `downscaled: true` for legacy sidecars or `aiImagePrepared: true` for CoCo sidecars. Handler tag: `passthrough/text` for text and `passthrough/image` for images. Exports `passthroughSupports(filename)` for the dispatcher.

**Multer configuration:** The `POST /kb/raw` route uses `multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024 * 1024, files: 1 } }).single('file')`. The 1 GB cap is generous enough for real-world PPTX decks and media-heavy PDFs; the separate conversation-attachment endpoint keeps its smaller limit. Memory storage is required because the orchestrator needs to hash the buffer before touching disk (so dedup works and we never write a file the user already has). Multer errors (file-too-large, etc.) are wrapped in a JSON-returning middleware shim so the KB Browser surfaces a useful message instead of an HTML 500 — `LIMIT_FILE_SIZE` becomes `400 { error: "File exceeds the 1 GB upload limit." }`.

### Migration

On first startup after upgrade, `initialize()` delegates legacy migration to
`src/services/chat/legacyMigrations.ts` before initializing the workspace
identity registry. The helper preserves the existing sequence and backup
semantics:
1. Reads all conversation JSON files, groups by workspace
2. Writes workspace index + session files to `workspaces/{storageKey}/`
3. Renames old dirs to `*_backup/`

The same module performs the CLI-profile backfill after pricing overrides are
loaded and before the convId lookup map is rebuilt: backend-only conversation
entries get deterministic server-configured `cliProfileId` values, and settings
profiles are ensured only for harnesses that were actually backfilled.

### DataMigrationService

**File:** `src/services/dataMigrationService.ts`

`DataMigrationService` owns full-install export/import for the configured
`AGENT_COCKPIT_DATA_DIR`. It deliberately sits outside `ChatService`: migration
packages and replaces the entire data root, not just chat state. Contracts live
in `src/contracts/dataMigration.ts`; routes live in
`src/routes/chat/dataMigrationRoutes.ts`; the architecture decision is recorded
in [ADR-0074](adr/0074-use-data-root-bundles-for-migration.md).

Constructor options are `{ dataRoot, authDataDir?, appVersion }`. `dataRoot` is
the active `AGENT_COCKPIT_DATA_DIR`. `authDataDir` lets manifest warnings explain
when first-party auth is outside the exported root. `appVersion` is embedded in
the export manifest.

Static methods:

| Method | Description |
|--------|-------------|
| `controlDirForDataRoot(dataRoot)` | Returns the sibling migration control directory (`<dataRoot>.migration`). |
| `applyPendingImport(dataRoot)` | Startup-only pending import applier. Reads `<dataRoot>.migration/pending-import.json`, validates recorded paths stay inside the control directory, renames the current data root to the recorded backup path, renames staged `data/` into `dataRoot`, writes `last-import.json` best-effort, and removes the pending marker, staging parent, and original uploaded bundle best-effort. Failures before swap are recorded in `failed-import.json` and the pending marker is moved aside or removed so later startups do not retry forever. |

Instance methods:

| Method | Description |
|--------|-------------|
| `getStatus()` | Returns `dataRoot`, `controlDir`, pending import metadata, and last successful import metadata. Corrupt/missing marker files are treated as absent for status display. |
| `createExportBundle()` | Walks the data root, skips transient/runtime exclusions, streams a `.acexport` ZIP under `exports/`, computes SHA-256 checksums and sizes for every file, writes `manifest.json`, verifies the finished ZIP back against the manifest, and returns the bundle path/filename/manifest. Workspace manifest records include presence/enabled metadata for Memory, Knowledge Base, Workspace Context, and Workspace Routines. Symlinks are excluded rather than followed. Archive creation must stream file contents from disk and must not load the whole data root into memory. Exports are capped at 20 GB of included uncompressed files. |
| `startExportJob()` | Creates one in-memory export job at a time and starts `createExportBundle()` asynchronously with progress callbacks. Running jobs expose phase/progress; ready jobs expose filename and manifest; failed jobs expose an error. Jobs older than one hour are cleaned up on the next start request. |
| `getExportJob(jobId)` | Returns the public `DataExportJobStatusResponse` for an export job. The public response never exposes the temporary server file path. |
| `getExportJobDownload(jobId)` | Returns `{ filePath, filename }` only when the job is ready. Unknown jobs throw `Export job not found`; running or failed jobs throw `Export job is not ready for download`. |
| `deleteExportJob(jobId)` | Removes the in-memory export job and best-effort deletes the temporary bundle. The download route calls this from the `res.download()` callback. |
| `saveImportUpload(sourcePath, originalName)` | Moves a route-uploaded file into `uploads/` with an internal upload id and preserves the display filename. Upload size is capped at 20 GB by the route. |
| `startChunkedImportUpload(originalName, totalBytes)` | Creates an upload id, empty upload file, and JSON metadata record for browser chunked imports. Rejects non-positive, unsafe, or over-20-GB declared sizes. |
| `appendImportUploadChunk(uploadId, offset, chunk)` | Reads chunk metadata, requires the chunk offset to equal the current received byte count, appends the raw bytes, updates `receivedBytes`, and rejects chunks that would exceed the declared total. |
| `finishChunkedImportUpload(uploadId)` | Verifies the received byte count and final file size match the declared total, then removes the chunk metadata. The route immediately calls `previewImportUpload()` after this succeeds. |
| `previewImportUpload(uploadId)` | Opens the uploaded ZIP with lazy/streamed entry reads, validates safe entry paths, rejects duplicate/encrypted entries, reads only `manifest.json` with a 10 MB cap, validates manifest schema version, and returns `{ uploadId, manifest, warnings }` without extracting into the active data root. |
| `deleteUpload(uploadId)` | Removes an uploaded bundle and chunk metadata from `uploads/`; used after preview validation failure, chunked upload cancellation, and explicit cleanup. Successful startup apply removes the original uploaded bundle best-effort using the pending import's `uploadId`. |
| `scheduleImport(uploadId)` | Rejects when another pending import exists, streams `data/...` entries into `staging/<importId>/data`, rejects entries not declared in the manifest before writing them, removes excluded runtime paths from staging, verifies every staged file against manifest size and checksum, rejects unexpected staged files, writes `pending-import.json`, and returns `{ importId, backupPath }`. On scheduling failure, removes the staging directory before rethrowing. |
| `cancelPendingImport(importId?)` | Removes a staged pending import marker and staging directory. If `importId` is supplied, it only cancels the matching import. The confirm route uses this when restart launch fails so a later unrelated restart does not activate a stale destructive import. |
| `runPostImportChecks({ deep? })` | Checks migrated data and destination environment health. Shallow checks verify workspace registry/storage/current paths, Memory directories, KB SQLite `schema_version`, PGLite vector directories including required empty runtime subdirectories, stale `postmaster.pid`, CLI profile auth/config hints, Pandoc, and LibreOffice. Deep checks additionally call each workspace embedding config's Ollama host through `checkOllamaHealth()`. |
| `uploadDir()` | Returns and creates the upload directory so multer can stream/move files there before service methods run. |

Export and import both use the versioned manifest as the integrity boundary.
The archive reader/writer is streaming: export streams source files into the ZIP
and import streams ZIP entries out to staging. Export verifies the finished ZIP
back against the manifest before returning it for download. Import rejects
manifests whose declared included bytes exceed 20 GB, which keeps compressed ZIP
bombs from expanding indefinitely during staging. `scheduleImport()` verifies
each staged file's size and SHA-256 before writing the pending marker. Runtime
data that should not survive migration is removed from staging even if a
hand-built bundle contains it.

The route layer closes Knowledge Base SQLite/vector stores before export so the
bundle does not capture partially-open DB state. Export and confirm both reject
while any chat turn is active or preparing. This guard prevents package/replace
operations from racing with live CLI writes, but it does not freeze every
settings or browser request in the process. The manifest checksum pass is the
final source of truth for what was actually staged.

CoCo-specific passive checks and runtime exclusions belong to
`src/services/cortexMigration.ts`. CoCo profiles add a manifest/preview warning
about external executable/Snowflake homes. Post-import checks use the production
runtime resolver and safe native connection reader, but never execute imported
commands or initiate login/inference. Even present dependencies return an
unchecked-auth warning directing the user to CLI Profiles → Check login.
Disabled profiles are skipped; shared setup and custom home semantics match
runtime execution. Reserved CoCo plugin/login/verification temporary directory
segments are excluded on export and rejected on import, including empty ZIP
directories and checksum-valid manifest files. The full-root schema, integrity
checks, backup and REPLACE guards are unchanged. See
[CoCo C50](spec-cortex-code.md#p8-c50--full-data-root-migration) for exact paths,
ports, portability limits and fixture coverage.

Antigravity-specific passive migration checks and runtime exclusions belong to
`src/services/antigravityMigration.ts`. Antigravity profiles add a manifest/preview
warning (`ANTIGRAVITY_MIGRATION_WARNING`) that standalone `agy` executables,
shared terminal keyring credentials and native session storage outside
`AGENT_COCKPIT_DATA_DIR` are not exported. Post-import checks passively inspect
the profile (`configDir`/auth-env boundaries without disclosing env values),
reviewed standalone 1.5.9 macOS arm64 executable SHA-256 and packaged process
helper manifest without executing `profile.command` or starting ACP/login/inference,
and always return an unchecked-auth warning directing the user to Check login.
Reserved Antigravity `mkdtemp` scratch segments (`agent-cockpit-antigravity-check-*`,
`cockpit-antigravity-*`, `ag-*` probe prefixes and `agy-packaging-*`) are excluded
on export and rejected on import (including empty ZIP directories and manifest-only
entries), while preserving exact `REPLACE` confirmation, SHA-256 checksums,
backup-before-replace and explicit profile/processor/conversation selections.

## 4.2 Backend Adapter System

The CLI backend layer uses a **pluggable adapter pattern**. New CLI tools can be added without modifying routes, chat service, or frontend.

`src/services/cliProfiles.ts` defines helpers that map internal backend ids to physical CLI harnesses, deterministic server-configured CLI profiles, and profile-derived runtime backends. The registry remains backend-keyed, but profile-based message sends, one-shot OCR calls, auto-title generation, session-summary generation, reset cleanup, memory capture, Memory MCP processing, and KB ingestion/digestion/dreaming choose the adapter through the profile resolver when a profile id is present. Message send, goal start, reset, and OCR routes may replace a stored conversation profile with the current composer-selected profile only when the session is empty or the stored profile can no longer be resolved; OCR also records an Agent Cockpit system message when it performs that missing-profile repair before the one-shot call. Claude Code profiles add `protocol: "standard" | "interactive"` so the same physical Claude CLI profile can select either `claude-code` or `claude-code-interactive` without a separate composer/provider picker. OpenCode profiles add optional `opencode.provider` metadata; Cockpit treats OpenCode as the CLI harness and leaves DeepSeek, Groq, xAI/Grok, Gemini, OpenRouter, and similar APIs as OpenCode provider/model choices ([ADR-0076](adr/0076-add-opencode-cli-profiles.md)). Server-configured profiles still use the server user's existing CLI state. Codex and Claude Code profiles apply profile-specific `command`, `configDir`, and `env` at spawn/path-resolution time. OpenCode profiles apply the optional `command` override and provider filter; model choice comes from the per-turn/processor model selector, and provider auth stays in OpenCode's own auth/config files. On macOS/Linux, default CLI commands are resolved through `src/services/cliCommandResolver.ts`: the resolver first honors `PATH`, then probes common user-local install locations such as `~/.local/bin`, `~/.npm-global/bin`, `~/.npm/bin`, `~/.bun/bin`, `~/.yarn/bin`, macOS `/opt/homebrew/bin`, Claude Code's `~/.claude/local/claude`, and OpenCode's `~/.opencode/bin/opencode`, so launchd/PM2 can find CLIs installed by their own installers even when the service PATH lacks those directories. Kiro stays self-configured only: no command/config/env/runtime-protocol isolation is applied because `kiro-cli` has no dedicated profile directory override and isolating via `HOME` was rejected.

CoCo passive version queries in runtime, Install Doctor and CLI Update pass
`--no-auto-update --version`, preserving terminal settings/auth and requesting
native update suppression. Runtime launches pin the captured executable realpath
for version/ACP/login consistency; the flag alone is not installation containment.
Profile command storage and updater activation discovery remain unchanged. Aborted
CoCo turns drain/close their runtime before terminal done; subsequent explicit
turns load the saved session in a fresh process without replay. A new explicit
send behind an aborted owner waits for its reset/drain even if HTTP Stop has
already finalized and the old iterator is suspended. Repeated Stop retains
earlier drain promises; cancelled waiting prompts and failed cleanup never
start work. Healthy overlapping owners still reject. Stale abort
handles cannot affect newer owners. ACP keeps its native `acp serve` prefix;
1.2.35 does not accept that root option in ACP dispatch. Explicit updates remain
`update <target>`. See [C51 macOS acceptance](spec-cortex-code.md#p8-c51--macos-native-acceptance-and-passive-version-checks).

### BaseBackendAdapter (`src/services/backends/base.ts`)

Abstract base class. Every backend must implement:
- **`get metadata`** — returns `{ id, label, icon, capabilities, resumeCapabilities, models? }` where capabilities includes booleans for `{ thinking, planMode, agents, toolActivity, userQuestions, stdinInput }` plus optional `goals` and optional `oneShotMediaInput`. `oneShotMediaInput` is a per-modality transport map such as `{ image: ['explicit-attachment'] }` or `{ image: ['native-file-tool'] }`; it describes whether a backend can actually deliver media to one-shot calls. `goals` may be absent/false, legacy `true`, or a structured `{ set, clear, pause, resume, status }` capability where `status` is `'native'`, `'transcript'`, or `'none'`. Route and frontend code normalize legacy `true` as full native Codex-style support. `resumeCapabilities` is `{ activeTurnResume, activeTurnResumeReason, sessionResume, sessionResumeReason }`: `activeTurnResume` answers whether the cockpit can safely reattach to the exact in-flight backend turn after a cockpit server restart without resending the prompt, while `sessionResume` answers the weaker next-turn context-continuity question. `models` is an optional array of `{ id, label, family, description?, costTier?, default?, supportedEffortLevels?, capabilities? }` for backends that support model selection. `model.capabilities.input` can declare `text`, `image`, `audio`, `pdf`, or `video` support; media tasks fail closed unless both the backend transport and selected model input modality are present. `supportedEffortLevels` is an optional `('none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra')[]`; omit it when the model does not support adaptive reasoning effort. Values are backend/model-specific: Codex may expose `none` / `minimal` / `ultra`, while Claude Code exposes `max` on supported Claude models.
- **`getMetadata(options?)`** — async metadata resolver. Base class returns `this.metadata`; profile-aware adapters can use `options.cliProfile` to return profile-specific model catalogs without changing the static registry list. `GET /api/chat/cli-profiles/:profileId/metadata` calls this method.
- **`sendMessage(message, options)`** — returns `{ stream, abort, sendInput }` where `stream` is an async generator yielding events matching the stream event contract in Section 3. For generated files/images that do not appear in assistant text, adapters yield `{ type: 'artifact', sourcePath | dataBase64, filename?, mimeType?, title?, sourceToolId? }`; `processStream` persists the bytes and forwards a normalized `{ type: 'artifact', artifact }` frame. `options` includes `{ sessionId, conversationId, cliProfileId?, cliProfile?, isNewSession, workingDir, systemPrompt, externalSessionId, model?, effort?, serviceTier? }`. `conversationId` is the stable conversation ID (does not change on session reset) — used by backends like Kiro that key long-lived processes by conversation. `cliProfileId` identifies the selected profile for persistence and diagnostics; `cliProfile` is the resolved profile object passed to profile-aware adapters. Codex consumes `cliProfile.command`, `cliProfile.configDir`, and `cliProfile.env`; Claude Code consumes `cliProfile.command`, `cliProfile.configDir → CLAUDE_CONFIG_DIR`, and `cliProfile.env`; OpenCode consumes `cliProfile.command` plus `cliProfile.opencode.provider` for model discovery and uses `options.model` for the selected `provider/model`; Kiro still spawns from server-configured state until its phase lands. `model` is the full model ID to use for this invocation (e.g. `claude-fable-5`, `claude-opus-4-8`, `global.anthropic.claude-fable-5`, a Bedrock inference-profile ARN, or `deepseek/deepseek-v4-pro`); backends that don't support model selection ignore it. For Claude Code Bedrock profiles, the adapter validates that `model` matches a configured inference profile, passes that exact ID/ARN to `claude --model`, and resolves the matching row's `baseModelId` back to the static Claude catalog for effort and Ultracode gating. `effort` is the adaptive reasoning level for this turn; backends ignore it when the selected model doesn't declare the requested level in `supportedEffortLevels`. `serviceTier` is currently Codex-only; `fast` forces Codex Fast mode for the turn/thread, while absence leaves the selected Codex profile/config in control.
- **`generateSummary(messages, fallback, options?)`** — returns a one-line summary string. `options.cliProfile` carries the resolved profile for adapters that execute a one-shot CLI call.
- **`generateTitle(userMessage, fallback, options?)`** — returns a short conversation title. Base class provides a default that truncates the user message to 80 chars. `options.cliProfile` carries the resolved profile for adapters that execute a one-shot CLI call. `chatService.generateAndUpdateTitle()` applies an additional 8-word hard-cut on the adapter's return value before persisting, so adapters don't need to enforce a word count themselves.
- **`shutdown()`** — called during server shutdown. Override to kill long-lived processes. No-op by default.
- **`onSessionReset(conversationId)`** — called when user resets a session. Override to clean up per-conversation state. No-op by default.
- **`extractMemory(workspacePath, options?)`** — returns a `MemorySnapshot` for the backend's native memory system, or `null` if unsupported / no memory exists. Called by `ChatService.captureWorkspaceMemory` from the reset memory finalizer and real-time memory watcher paths. `options.cliProfile` carries the resolved profile for adapters whose native memory lives under a profile-specific config directory. Base class returns `null`.
- **`getMemoryDir(workspacePath, options?)`** — resolves the absolute path to the backend's native memory directory for a workspace, without reading contents. Returns `null` when the backend has no memory system or no memory directory exists yet. Used by the real-time `MemoryWatcher` to know which directory to watch. `options.cliProfile` carries the resolved profile for profile-aware memory dirs. Subclasses that implement `extractMemory` should also implement this. Base class returns `null`.
- **`runOneShot(prompt, options?)`** — executes a one-shot LLM call without streaming. Used by the Memory MCP handler, post-session extraction, OCR, auto-title/session-summary generation, the default Digestion CLI path, and Workspace Context scan and maintenance runs. Options: `{ model?, effort?, serviceTier?, timeoutMs?, allowTools?, workingDir?, mcpServers?, cliProfile?, abortSignal?, attachments? }`. `attachments` is additive and contains explicit `{ path, kind, mimeType?, name? }` files for backends with structured one-shot media transport. Claude Code and Codex can ignore it because their current image path uses native file tools; Kiro maps image attachments into ACP image content blocks; OpenCode maps image/PDF attachments to repeated `opencode run --file` flags. Adapters should honor `abortSignal` by terminating their child process and rejecting when possible; callers such as Workspace Context also check the signal between run stages. Returns the trimmed final assistant output, using the provider's clean-output channel when stdout also contains status or transcript text. Default base class throws `Error('<Adapter>.runOneShot is not implemented')`.
- **`runSessionShot(prompts, options?)`** — executes multiple prompts in one backend session and returns one output per prompt. KB digestion uses it only when `Settings.knowledgeBase.kbGleaningEnabled` is true so the second prompt can ask for missed entries after the primary extraction. The default base class provides a functional fallback by replaying prior prompt/response pairs into subsequent `runOneShot()` calls; adapters can override it with a native session implementation when the backend supports one.

### Shared Tool Utilities (`src/services/backends/toolUtils.ts`)

Shared helpers used by all backend adapters. Extracted for cross-adapter reuse — adapters import from here, never from each other.

- `sanitizeSystemPrompt(prompt)` — strips control characters, truncates to 50K max
- `isApiError(text)` — detects `API Error: NNN` patterns
- `shortenPath(filePath)` — truncates long paths to `.../{last}/{two}`
- `extractToolOutcome(toolName, content)` — classifies tool results as success/error/warning
- `extractToolDetails(block)` — converts Claude Code tool_use blocks into ToolDetail objects
- `extractUsage(event)` — normalizes usage/cost data into UsageEvent

### BackendRegistry (`src/services/backends/registry.ts`)

- `register(adapter)` — stores by `metadata.id`. First registered becomes default. Validates `instanceof BaseBackendAdapter`.
- `get(id)` — returns adapter or `null`
- `list()` — returns metadata array
- `getDefault()` — returns first registered or `null`
- `shutdownAll(): Promise<void>` — calls `shutdown()` on all registered adapters and awaits any returned cleanup Promise with `Promise.allSettled`, so one adapter's failure (including a synchronous throw) does not stop the others. Used by graceful server shutdown and after CLI updates. `BaseBackendAdapter.shutdown()` returns `void | Promise<void>`; adapters must stay reusable afterwards.

The backend registry is keyed by internal backend id. Profile resolution sits above it: `CliProfile.harness` chooses the physical CLI identity, and Claude Code's optional `protocol` chooses either the standard `claude-code` adapter or the `claude-code-interactive` adapter. Codex and Claude Code receive resolved profile command/config/env today; OpenCode receives its command override and provider metadata while models remain per-turn/processor selections; Kiro always uses server-configured spawning.

Claude Code `getMetadata({ cliProfile })` is provider-aware. Profiles with `claudeCode.provider !== "bedrock"` return the static Anthropic Claude catalog. Profiles with `claudeCode.provider: "bedrock"` project each complete `claudeCode.bedrock.inferenceProfiles[]` row into a model option: `id` is the executable Bedrock inference profile ID/ARN, `label` is the friendly row name, `default` follows the row default or the first row, and known `baseModelId` rows inherit family, cost tier, capabilities, and supported effort levels from the static Claude model. Unknown or missing base models remain text-only (`family: "bedrock"`) and do not expose effort levels. Streaming and one-shot paths reject Bedrock profiles with no selected/configured inference profile instead of sending a stale Anthropic alias.

### Backend Resume Capability Matrix

Backend metadata distinguishes **active-turn resume** from **session resume**:

| Backend | Active-turn resume after cockpit restart | Session resume for later turns |
|---|---|---|
| Claude Code | `unsupported` — `--resume` starts a new CLI invocation from session history and does not reattach to a lost process/stdout stream. | `supported` — follow-up turns pass the cockpit session id through `--resume`. |
| Kiro | `unsupported` — ACP `session/load` restores session history for a later prompt, but the adapter cannot reattach to the exact in-flight `session/prompt` response stream. | `supported` — `external_session` persists the Kiro session id and `session/load` rehydrates it after process respawn. |
| Codex | `unsupported` — `thread/resume` restores the thread for a later turn, but the adapter cannot safely reattach to an already-running turn after the cockpit process loses its notification iterator. | `supported` — `external_session` persists the Codex thread id and `thread/resume` rehydrates it after process respawn. |
| Grok Build | `unsupported` — interrupted tool work cannot safely be reattached or retried. | `supported` — persisted native session IDs load/resume for later turns; missing-session recovery uses Cockpit snapshots. |
| OpenCode | `unsupported` — `opencode run --session` restores context for a later prompt, but the adapter cannot reattach to an already-running process stream. | `supported` — `external_session` persists the OpenCode session id and later turns pass it back with `opencode run --session`. |
| GitHub Copilot | `unsupported` — an owned SDK runtime does not reattach a lost active turn or replay interrupted work; JSONL also cannot reattach stdout. | `supported` — `external_session` persists the native ID; later SDK turns cold-resume it with pending-work continuation disabled, while JSONL uses `copilot --resume <sessionId>`. |

Because every current backend advertises `activeTurnResume: 'unsupported'`, startup reconciliation continues to persist an interrupted assistant `streamError` and remove the durable job. The server never re-sends an accepted prompt automatically. Current adapters still emit diagnostic runtime identifiers where available: Claude Code, Claude Code Interactive, Kiro, Codex, OpenCode, and Grok Build emit their local child `processId`; Codex records the app-server turn id from the `turn/start` response path, emits it as `backend_runtime.activeTurnId` from that path, and dedupes `turn/started` if the notification is also emitted. Future backend-specific work must update the matrix, persist any additional required runtime identifiers, and add tests proving reattach does not duplicate tool execution before changing reconciliation behavior.

### GrokBuildAdapter (`src/services/backends/grok.ts`)

`server.ts` registers the `grok-build` harness. Its ACP transport and native
extensions implement streaming, plans/questions, grouped children, native goals,
session recovery, profile-aware one-shots/MCP, usage, media, and billing. Full
module ownership, wire shapes, restrictions, process cleanup, and client behavior
are specified in [Grok Build integration](spec-grok-build.md), with the decision
in [ADR-0092](adr/0092-integrate-grok-build-through-acp-and-native-extensions.md).

### OpenCodeAdapter (`src/services/backends/opencode.ts`)

**Metadata:** `id: 'opencode'`, label `OpenCode`, no icon yet, capabilities `{ thinking:true, planMode:false, agents:false, toolActivity:true, userQuestions:false, stdinInput:false, goals:false, oneShotMediaInput:{ image:['explicit-attachment'], pdf:['explicit-attachment'] } }`, and session resume supported through persisted OpenCode session ids. `getMetadata({ cliProfile })` resolves the selected OpenCode runtime, tries `opencode models [provider] --verbose`, falls back to plain `opencode models [provider]` for older CLIs, parses `provider/model` lines into `ModelOption[]`, maps verbose model `variants` keys into `supportedEffortLevels`, and maps verbose `capabilities.input.image` / `capabilities.input.audio` / `capabilities.input.pdf` / `capabilities.input.video` plus `capabilities.attachment`, `capabilities.toolcall`, and `capabilities.reasoning` into `model.capabilities` (the parser also accepts the older top-level shape defensively). Text input/output is assumed for discovered models; media input is not assumed. Model ids remain the raw OpenCode ids used for execution; labels hide only the leading `openrouter/` prefix for OpenRouter models so visible selectors show `provider/model` without duplicating the OpenRouter transport prefix. It marks the first discovered model as the default unless a legacy `cliProfile.opencode.model` is present. If model discovery fails, metadata falls back to any legacy configured model as text-only so older saved OpenCode profiles can still render a useful picker without being treated as image-capable.

**Runtime resolution:** `resolveOpenCodeCliRuntime(profile?)` rejects non-OpenCode profiles, defaults the command to `opencode`, merges `cliProfile.env` when present, and resolves the executable through `src/services/cliCommandResolver.ts`. On macOS/Linux that resolver checks PATH and common user-local locations, including `~/.opencode/bin/opencode`, so PM2/launchd environments can find OpenCode even when the user's interactive shell PATH differs.

**Streaming:** `sendMessage()` validates the effective working directory before spawning, then runs `opencode run --format json --thinking --dir <cwd> --model <model> [--variant <effort>] [--session <externalSessionId>] --dangerously-skip-permissions <prompt>` with the same directory as the child process `cwd`. The `--variant` flag is included only when the selected model advertises the requested effort level through verbose OpenCode model metadata. Missing or non-directory workspaces produce a terminal stream error that names the workspace path instead of the generic missing-CLI/PATH error. `model` comes from the per-turn request; a legacy `cliProfile.opencode.model` can still act as a fallback for older profiles but the Settings UI no longer writes it. On a new session the adapter prepends the Cockpit system prompt to the first user message; follow-up turns rely on OpenCode's persisted session context. If a resumed `opencode run --session <id>` exits nonzero with a missing-session style error, the adapter writes a session-recovery snapshot, yields the friendly `session_recovery` event, retries once without `--session`, and prefixes the prompt with the mandatory snapshot-read instructions before sending the current user request. The adapter parses newline-delimited JSON events: `text` parts become streaming `text` frames, `reasoning` parts become Cockpit `thinking` frames, `sessionID` becomes a server-side `external_session` event plus `backend_runtime.externalSessionId`, `step_finish.tokens`/`cost` becomes a `usage` event with provider-reported cost, and `tool_use` parts become Cockpit `tool_activity` / `tool_outcomes` events for built-in and MCP tools. Repeated activity frames for the same tool call id are deduped, and non-terminal tool statuses do not emit outcomes. If `opencode run` exits successfully with a session id but the latest assistant message lacks emitted stdout text or the live stream emitted no `usage` frame, the adapter runs `opencode export <sessionId>`, targets the assistant message id seen in the step events when available, and emits exported assistant text and/or provider-reported usage for the selected assistant message without duplicating live usage. Abort sends `SIGTERM` to the child.

**One-shot calls:** `runOneShot()` validates the effective working directory, uses the same `opencode run --format json` path, includes `--variant <effort>` only for models that advertise the requested effort, maps explicit image/PDF `RunOneShotOptions.attachments` to repeated `--file <path>` flags, and returns the concatenated final text parts. When the latest assistant message has no stdout text or the collected JSON lacks usage but OpenCode persisted assistant data, the one-shot path uses the same `opencode export <sessionId>` recovery before returning, replacing pre-tool narration with the exported final assistant response and preserving recovered provider-reported usage in the internal run result. `generateSummary()` and `generateTitle()` call `runOneShot()` and fall back to the supplied summary/title fallback when OpenCode is missing, unauthenticated, the workspace path is unavailable, or returns an empty result.

**MCP injection:** When Cockpit passes `mcpServers`, the adapter converts the ACP-shaped `{ name, command, args, env[] }` entries into OpenCode local MCP config under `mcp` and injects it via `OPENCODE_CONFIG_CONTENT` for that spawned process only. It does not write Memory or KB tokens into `~/.config/opencode/opencode.json` or any project config file.

**Memory:** OpenCode has no confirmed native durable-memory directory that maps to Cockpit's `extractMemory(workspacePath)` / `getMemoryDir(workspacePath)` adapter API. The OpenCode adapter therefore inherits the base `null` native-memory behavior, so reset-time native memory capture and the real-time native memory watcher do not import OpenCode-owned memory files. Memory-enabled OpenCode conversations use Cockpit's Memory MCP tools (`memory_search` / `memory_note`) for durable workspace memory.

### CopilotAdapter (`src/services/backends/copilot.ts`)

**Metadata:** `id: 'copilot'`, label `GitHub Copilot`, inline SVG icon, conservative synchronous capabilities `{ thinking:true, planMode:false, agents:false, toolActivity:true, userQuestions:false, stdinInput:false, goals:false, oneShotMediaInput:{ image:['explicit-attachment'], pdf:['explicit-attachment'] } }`, and later-session resume. Synchronous registry metadata uses a curated fallback with `modelCatalog:{source:'fallback',reason}`. Async profile metadata discovers account models and enables `userQuestions`/`stdinInput`/`agents` for the SDK transport; opaque JSONL profiles retain false. SDK profile metadata also advertises native set/status/pause/resume with clear:false. Actual steering requires that turn's `input_ready` token, emitted only after queue control succeeds. SDK delegation uses grouped cards and summaries as specified below; native goals use the control contract below. See [ADR-0098](adr/0098-connect-copilot-interactive-sessions-through-an-owned-sdk-runtime.md) and the contracts below.

**Profile-scoped model catalog (`copilotCatalog.ts`, `copilotModels.ts`):**

- `getMetadata({cliProfile})` returns `models` plus optional browser-safe `modelCatalog:{source:'runtime'|'fallback',reason?:string,fetchedAt?:string}`. Runtime results have an ISO timestamp. Fallbacks carry a user-facing reason and do not claim account access. `/backends` remains synchronous and returns the static fallback; `/cli-profiles/:profileId/metadata` performs discovery.
- Discovery starts an owned, token-authenticated headless connection in the server working directory, calls `client.listModels()` without creating a session or sending a prompt, and awaits cleanup before returning. The discovery budget is ten seconds, including startup; abort also drains late startup before returning. SDK chat can use the already-owned turn connection for discovery before native session create/resume, avoiding another process when no metadata probe is pending. A pending metadata probe is shared with that turn and simultaneous metadata reads.
- Project unique nonempty model IDs, using native `name` as the label (ID if empty). Entries with an explicit policy must be `enabled`; `disabled` and `unconfigured` are excluded. Missing policy remains eligible. A nonempty eligible catalog prepends conservative text-only `auto` as default. An authoritative empty catalog remains empty and cannot silently expand to the fallback list.
- Copy reasoning efforts only when `capabilities.supports.reasoningEffort===true`, intersecting `supportedReasoningEfforts` with SDK 1.0.28's `low|medium|high|xhigh|max` in that order. Missing lists never inherit guessed effort from model names. Native `max` can therefore appear for discovered models, while the curated fallback keeps its earlier four levels. Known IDs retain curated family/cost-tier display hints; unknown IDs use the first hyphen-delimited ID segment as family. Billing multipliers do not become USD estimates.
- Native vision alone does not establish Cockpit media transport support. Image/PDF input stays true only for the previously verified explicit `gpt-6.1-sol` AND native `supports.vision===true`. Other discovered models remain text-only pending selection/transport qualification. `auto` fails media gates closed. The hosted fallback retains that earlier CLI evidence. Provider-specific media narrowing and independently verified SDK PDF transport are described under Copilot media input and tool artifacts below.
- Opaque custom-command JSONL profiles return a fallback reason without probing SDK. Explicit `COPILOT_PROVIDER_BASE_URL` runtimes use a marked custom-provider fallback because GitHub account discovery does not describe their endpoint. A non-curated explicit `COPILOT_MODEL` is appended to fallback catalogs as text-only, including self-configured wrappers, without effort/media claims. Authoritative runtime catalogs never append an unavailable environment model. Existing curated entries are suggestions rather than endpoint availability certification.
- Discovery errors return the curated fallback. Native HTTP failures expose only the numeric status and a generic access instruction, never native error bodies, headers or environment values. Startup/transport/time-budget failures use a generic unavailable reason. Failed discovery does not assert failed credentials. Successful empty results remain authoritative as above.
- Cache entries expire after 60 seconds and are capped at 32 insertion-ordered entries. Identity is a SHA-256 digest of the profile runtime key, sorted effective server/profile environment, resolved executable/argument-prefix file stats, Copilot auth-home `config.json` stats, and GitHub CLI `hosts.yml` stats. File stats include inode, size, mtime and ctime; bare commands resolve through effective PATH for their signature. Credential values are hashed, not exposed. Returned cache copies cannot mutate later callers. CLI changes at a stable managed path also invoke reusable adapter shutdown. Keychain-only/remote policy changes are observed on expiry, an explicit profile test, or guided auth cache invalidation; these are not push subscriptions.
- `getMetadata({refreshModels:true,cliProfile})` is an internal adapter option used after an explicit profile test. It cancels and drains pending catalog probes and clears cached entries before warming the selected catalog. This option adds no public request parameter. Reusable/permanent adapter shutdown likewise drains probes and invalidates results; a revision guard prevents late old reads from repopulating the cache. Failed discovery-process cleanup remains a rejected admission barrier and is reported by shutdown. One-shot cancellation is reserved before discovery so a late metadata result cannot launch work after reusable shutdown.
- `assertCopilotSelection` resolves an explicit ID, otherwise `COPILOT_MODEL` for omitted/`auto` selection, otherwise `auto`. Missing IDs and unsupported efforts produce actionable errors before native session creation or prompt submission. `/message` returns HTTP 400 before saving a user message or starting tools; selection updates already requested by that POST remain stored for correction. Copilot effort persistence preserves the requested value rather than normalizing a discovered model against the global fallback. The message contract accepts explicit `effort:null` to clear a previous selection; both clients send that clear when Copilot has no selected effort, including queued desktop sends. Both SDK and JSONL direct adapter callers also validate; JSONL compatibility validation stays synchronous before its existing baseline/launch boundary. Direct one-shots additionally enforce backend transport and selected-model image/PDF support before launching JSONL. One-shot argument construction receives the actual catalog, allowing new discovered IDs and efforts while preserving restricted `--available-tools none`.
- Desktop/mobile show fallback status and only model-specific effort choices. A missing saved Copilot model remains selected and is labeled unavailable; it is never automatically substituted with another model. Details are in the client specs.


**Runtime resolution:** `resolveCopilotCliRuntime(profile?)` rejects non-Copilot profiles, defaults the command to `copilot`, merges `cliProfile.env` when present, and resolves the executable through `src/services/cliCommandResolver.ts` (PATH plus common user-local locations such as `/opt/homebrew/bin`). Windows prefers `node.exe <prefix>\node_modules\@github\copilot\npm-loader.js` over npm `.cmd` shims, using the same shared resolver for backend, auth checks, and updates. Copilot profiles are self-configured/server-configured: Settings strips profile-local `configDir`/`env`, preserves the command override, and reuses the host login under `COPILOT_HOME` or `~/.copilot`.

**Streaming:** The facade selects owned SDK chat for the default CLI and server-visible custom providers; the dispatch, admission and native metrics contracts are specified below. Opaque custom command overrides retain the JSONL compatibility path. On that path, `sendMessage()` validates the effective working directory, then spawns `copilot -p <prompt> --output-format json --stream on --no-auto-update --no-ask-user --no-color --log-level none --allow-all [--model <model>] [--reasoning-effort <effort>] [--additional-mcp-config <json>] [--resume <externalSessionId>]` with that directory as `cwd`. Explicit streaming avoids persisted CLI streaming preferences; disabling automatic updates keeps CLI updates in the managed update flow. The first turn prepends the Cockpit system prompt; later turns resume the persisted session. UTF-8 stream decoding preserves characters split across chunks. `assistant.message_delta` maps to streaming text, `assistant.reasoning_delta` to thinking, `tool.execution_start` to deduplicated tool activity, and `tool.execution_complete` to outcomes. Tool names are remembered by call ID because native completion events omit them; built-in `rg`/`apply_patch` map to Grep/Edit, and Memory/KB MCP tool names accept hyphen and underscore separators. The terminal `result.sessionId` emits `external_session` and `backend_runtime.externalSessionId`. Structured `session.error` and nonzero `result.exitCode` are errors even when the process closes with code zero. Missing-session diagnostics from JSON or stderr trigger one recovery-snapshot retry without `--resume`. Pre-start cancellation does not spawn; in-flight abort sends `SIGTERM` and emits an abort error. Closing the stream iterator also terminates an unfinished child.

**Usage (`copilotUsage.ts`):** SDK chat reads reconciled native metrics before/after the turn as specified below. The JSONL compatibility parser accepts the older `session.usage_checkpoint.data.accountingSnapshot.tokenDetails` provides disjoint `input`, `output`, `cache_read`, and `cache_write` buckets, each containing `tokenCount`; `data.totalPremiumRequests` provides credits. These values and terminal `result.usage.premiumRequests` are cumulative across resumed sessions, not per-turn charges. Before resuming, the adapter reads the last usable checkpoint from the final 4 MiB of `<COPILOT_HOME>/session-state/<nativeSessionId>/events.jsonl` (default home: `~/.copilot`). It subtracts those saved counters from the final checkpoint, clamps negative differences to zero, and emits only the current turn's usage. This also works after adapter/server restarts without a new Cockpit persistence format. Session IDs must contain only letters, digits, underscores, or hyphens before constructing the transcript path. Unreadable, absent, malformed, or oversized-tail checkpoints produce a backend warning and suppress cumulative charges instead of billing the whole native session again. Older JSONL shapes may still report per-message `assistant.message.data.outputTokens`; those remain a fallback when checkpoint counters are unavailable. Copilot usage retains `costUsd:0` and `costSource:'none'`; token reporting does not imply a USD pricing estimate.

**Process containment (`copilotProcess.ts`):** `spawnCopilotProcess(command, args, options)` is the shared chat/one-shot spawn boundary. It copies the selected environment, adds a fresh UUID under `AGENT_COCKPIT_COPILOT_SCOPE`, creates a dedicated POSIX process group, and hides Windows launches. The server/profile environment is never mutated. The scope polls PID/parent/group/start identities every 100 ms without inspecting environments (500 ms deadline, 8 MiB bound). At stop, it waits for a pending ancestry poll, then runs `ps eww -U <current-uid> -o pid=,ppid=,pgid=,lstart=,command=` with `LC_ALL=C`, a 500 ms deadline, and a 32 MiB output bound. The untruncated current-user snapshot recovers exact marker matches even when their detached shell leader exited before any poll. Command/environment text is discarded after matching and never logged or persisted. Start identities are normalized for whitespace across both snapshot formats. A failed/empty environment snapshot falls back to numeric ancestry/group enumeration.

Stop signals matching owned identities and verified groups with TERM, waits 750 ms, repeats ownership discovery, then sends KILL. PID reuse invalidates the old identity; separate run tokens cannot adopt each other. If enumeration fails, the still-running owned spawn group remains the containment fallback. A descendant that removes the inherited marker, or whose environment the OS hides, still requires an observable ancestry/group link: this mechanism is not an OS security sandbox. Windows launches through `copilotWindowsProcess.ts`: a fixed hidden PowerShell script compiles a small kernel32 binding, creates an unnamed Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` and no breakaway permissions, and assigns itself before starting the selected executable. The sole job handle is non-inheritable and lives until wrapper exit. Normal exit, startup failure, and forced termination therefore reap normal descendants even after their native/npm/shell parents exit; no orphan PID lookup is needed. Job setup failure launches no Copilot work. Executable/native-quoted argv travel as UTF-8 JSON through stdin rather than shell source, argv interpolation, temporary prompt files, or bounded environment values; cwd/env and raw stdout/stderr are inherited through `CreateProcessW` with `STARTF_USESTDHANDLES`, and the target exit code is propagated. PowerShell uses text input/output format with progress disabled so wrapper startup cannot add CLIXML headers to the protocol pipes. Windows retains `taskkill /pid <wrapper-pid> /t /f` with a 2-second deadline and direct KILL fallback. Cleanup then awaits the wrapper close event for up to 2 seconds before releasing admission or destroying pipes. A missing close rejects cleanup rather than permitting replacement work; a closed wrapper has already closed its job. External process brokers (WMI/services) are outside this ownership boundary. See [ADR-0097](adr/0097-contain-windows-copilot-descendants-in-a-per-run-job.md). Pipe destruction bounds stream finalization. Stop is idempotent and awaited before one-shot completion/rejection and stream cleanup; abort, iterator closure, one-shot timeout/signal, reset, and reusable shutdown all use it. Interrupted work is never replayed. Native Windows/Linux certification remains separate from macOS native evidence and command-path unit tests. See [ADR-0096](adr/0096-track-copilot-orphan-ownership-and-drain-before-session-changes.md).

Tracked children whose start identity still matches remain ancestry-discovery roots after launcher exit, so later detached grandchildren are captured before escalation. Adapter `shutdown()`/`onSessionReset()` may return cleanup promises; `BackendRegistry.shutdownAll()` awaits every registered adapter with `Promise.allSettled`, logs individual failures, and waits for remaining cleanup. Server shutdown awaits the registry before final exit (listener closure begins earlier); CLI-update callbacks also receive that promise. Conversation reset reserves admission before asynchronous preparation, drains the stored and replacement backend when they differ, and only then calls `ChatService.resetSession()` to replace the session and Git branch. A worktree-mode change reserves the workspace, drains every affected backend before changing any checkout, then commits the mode/session changes and queues finalizers. Cleanup rejection returns `500` without changing sessions/checkouts; reservations release in `finally` on success, validation errors, and failures. Synchronous legacy adapters remain supported.
An original owned process group remains a containment root after its leader exits, including children created between scans; a different live leader at that PID invalidates the group identity. Copilot rejects new starts while reusable shutdown drains and stays permanently closed for `shutdown({ permanent:true })`. Server shutdown blocks HTTP admission and starts listener closure before cleanup, then awaits permanent backend shutdown and HTTP closure before exit. Pending earlier HTTP requests cannot start late Copilot work after the cleanup snapshot.
Every observed owned child-led group is retained by its leader's start identity as well, so orphan jobs in those groups remain contained after the child leader exits between scans. Shutdown aborts all active one-shot controllers before terminating scopes; a launcher returning code zero cannot turn cancelled partial output into a successful summary/processor result.

An immediately resumed chat turn waits for every aborted scope still tracked
under the same conversation before usage-baseline loading or native spawn;
other conversations remain independent. This prevents the fast user-visible
Stop response from overlapping old workers with the next native turn.
Archive/delete share the reset admission reservation, capture the attached and
stored backend IDs before aborting, and await their cleanup hooks before changing
archive state or removing the conversation/checkout. Conflicts return `409`,
new turns return temporary `503`, and failure releases the reservation without
archiving/deleting. This drain also applies after Stop has detached the runtime.

**One-shot calls:** `runOneShot()` validates the working directory and uses JSONL regardless of the chat transport. Without `allowTools:true` or injected MCP servers, it adds `--allow-all-tools --available-tools none`: the first flag enables non-interactive execution, while the second exposes zero tools to the model. An empty `--available-tools` value is not equivalent and must not replace the literal `none`. Tool-enabled and MCP calls use `--allow-all` instead. Image/PDF attachments map to repeated `--attachment <path>`. Complete final assistant messages take precedence over partial delta text, each message ID is included once, and output is trimmed. JSON failures reject with their diagnostics even on nonzero exits; timeout/abort reject even when termination causes a clean child close. Already-aborted signals never spawn. `generateSummary()` and `generateTitle()` use this restricted path and preserve their supplied fallbacks.

**MCP injection:** When Cockpit passes `mcpServers`, the adapter converts the ACP-shaped `{ name, command, args, env[] }` entries into Copilot local MCP entries (`{ type: 'local', command, args, tools: ['*'], env }`) and supplies them in SDK session configuration or via `--additional-mcp-config <json>` for JSONL execution only, augmenting the user's `~/.copilot/mcp-config.json` without writing Memory or KB tokens to disk.

**Response/retry boundaries:** Envelope `agentId` or `data.parentToolCallId` marks delegated output. Child/grandchild text deltas, reasoning and session errors never enter the root answer. SDK chat projects owned child tools/lifecycle into grouped cards and stores final child summaries there. Opaque JSONL chat and all one-shot collection continue suppressing child presentation. Only root tools clear pre-tool narration in one-shot collection; late child work cannot erase an already-collected root answer. Session-wide native usage aggregates are processed independently of presentation and include delegated work once. Any root or child tool start blocks missing-session replay, even when the child activity is hidden.

**Scope and evidence:** SDK chat integrates native questions and explicit active-turn steering as specified below. SDK delegated cards, summaries and cancellation are integrated; native set/status/pause/resume goals are integrated; plan mode and native goal Clear remain unsupported. ACP probes do not establish equivalent controls. Multiple named profiles share host auth and do not provide account isolation; `--version` checks only availability, not credentials, entitlement, model permissions, or account identity. Guided device login reuses shared terminal auth as specified below. Independent accounts, native memory import and native sequential `runSessionShot()` are documented limits of the current integration, not promised additions in this PR. Hosted authentication/quota/billing remains unqualified. Sequential gleaning uses base transcript replay and is functional and natively tested. The consolidated [known capability gaps](reference/backend-capabilities.md#copilot-known-capability-gaps) distinguish unavailable features from missing account/platform evidence; this integration does not claim full Codex parity.

The authenticated native suite verifies direct image/PDF transport, fixture MCP calls, text/stream/later-session resume, and usage. The separate `npm run e2e:copilot-workflows` suite exercises the production chat router, Memory stdio shim/HTTP routes, Copilot governance processor, durable Memory search, workspace update frames, Workspace Context maintenance, and a fresh chat reading managed Context instructions/files. Six native cases cover successful note/search and recall, Memory-to-Context consumption plus reference ingestion, rejected Memory governance without fallback files, invalid Context output preserving the inbox until a successful retry, automatic scheduled maintenance, and reset finalization over the ended session. It runs the real CLI with an isolated temporary auth home and fixed local OpenAI-compatible model responses, without hosted accounts, live model reasoning, or CLI updates. The evidence is Copilot 1.0.105 on macOS arm64; the runner retains CLI/SDK/OS/architecture/Node/revision/dirty evidence, Jest results and per-case cleanup records under a temporary `copilot-workflows-compat-*` report directory. Set `COPILOT_WORKFLOW_CLI` to select a real CLI executable. Normal CI runs `test/copilotMemoryContext.test.ts` against the real adapter, MCP shim, routes and stores with an executable JSONL fixture instead of requiring Copilot. It additionally checks duplicate governance, persisted metadata/reload, workspace isolation, disabled writes, reset token revocation, restricted governance versus tool-enabled Context arguments, unaccepted-note retention, processor failures, and cancellation/retry. These checks validate integration and persistence, not model quality or account/entitlement behavior.

The same native command also runs the six KB/Routine cases in `test/copilotKbRoutines.test.ts`; ordinary CI uses their executable JSONL fixture. Native tool calls read the actual converted digestion source and dreaming entries from the knowledge directory. Gleaning verifies that the base `runSessionShot()` transcript replay includes the first structured response. Malformed digestion preserves raw input without partial entries; malformed dreaming exhausts its documented parse retry and retains synthesis work until corrected. A fresh SDK chat retrieves the persisted topic and assigned entries through the production KB `get_topic` MCP tool. Enabled Routines validate proposal containment, read their markdown with native tools, write an artifact to the authorized output folder, and persist final output/history without sending notifications. Disabled Routines stay passive. Digestion and Routine cancellation both drain a native tool worker and its detached child before retry; overlap is rejected. These twelve application workflows require no hosted account or embedding server. They do not certify semantic search, embedding quality, hosted model judgment, or separate-account auth. Context scheduling/session finalizers are covered by both fixture and native suites. Current qualification includes 34 real-CLI SDK cases on macOS and Ubuntu plus 40 desktop/PWA browser cases on each, with fixed local replies; the testing spec records the local and published CI revisions separately. Windows process fixtures and 33 applicable real Windows SDK cases pass on CLI 1.0.105 / SDK 1.0.28 / Node 22.23.4 at clean PR merge revision `a722ecc7` (PR head `f5dbe5e`); the POSIX command-wrapper case is skipped on Windows. This qualifies the tested local-provider SDK paths, while platform authentication and full application workflows remain separate. Full platform auth/application qualification remains separate; active-turn reattachment after a server restart is unsupported. Later-session recovery and file/artifact downloads have focused native/browser coverage. See the [current qualification record](spec-testing.md#copilot-published-ci-evidence) rather than extending earlier JSONL evidence to SDK. Native installs expose a runnable updater without background latest-version discovery; npm installs support discovery with full prerelease semver precedence. Compatibility evidence must record CLI version, OS/architecture, and revision, without extending macOS evidence to native Windows/Linux.

**Memory:** GitHub Copilot has no confirmed native durable-memory directory that maps to Cockpit's `extractMemory(workspacePath)` / `getMemoryDir(workspacePath)` adapter API. The Copilot adapter therefore inherits the base `null` native-memory behavior. Memory-enabled Copilot conversations use Cockpit's Memory MCP tools (`memory_search` / `memory_note`) for durable workspace memory.

### Copilot native goals (`copilotGoals.ts`)

Copilot SDK 1.0.28 / CLI 1.0.105 exposes canonical objectives through the public
`session.rpc.autopilotObjective.getState()` API. `BaseBackendAdapter.getGoalCapability({cliProfile})`
defaults to synchronous metadata. Copilot overrides it with a pure transport check:
SDK profiles return `{set:true,status:'native',pause:true,resume:true,clear:false}`;
opaque JSONL profiles return false. Goal routes use this accessor for every action,
without starting model-discovery runtimes on each poll. The desktop uses the selected
profile metadata already fetched by ComposerPicks; mobile uses its profile metadata.
Synchronous registry metadata remains conservative.

- Set runs `commands.invoke({name:'autopilot',input:'[--max-ai-credits N ]-- <objective>'})`.
  The `--` delimiter preserves objectives such as `off` and literal credit flags.
  Optional `SendMessageOptions.goalAiCreditLimit` supplies the native window; omission
  keeps native no-limit behavior. Only an `agent-prompt` result admits execution.
  Its returned prompt, optional displayPrompt and first-session Cockpit instructions
  are sent once through the public SDK send API. Do not call private command-effect
  finalizers, execute CLI slash commands as ordinary user messages, or replay work.
  Recheck terminal state after goal command/state RPCs and before send: a late
  setup error cannot admit a prompt.
  If a new goal needs normal missing-chat-history recovery, wrap the native goal
  prompt in the saved recovery block and fresh workspace instructions; do not
  overwrite or lose the mandatory snapshot-read instruction.
- Resume requires existing native history, canonical paused state, and an explicit
  finite positive `aiCreditLimit`. Invoke autopilot with `--max-ai-credits N`, then
  send the returned continuation prompt. Preserve objective text/id and turn count;
  the native credit window starts fresh. `autopilot on` alone does not resume it.
  Missing-history resume fails without creating a replacement session or recovery.
- Pause reads canonical state, invokes `autopilot off` for an active objective,
  reads the paused snapshot, then cancels and awaits the active conversation owner.
  This stops attached tools/delegates and preserves the native objective. The stream
  drains cleanup, emits canonical paused state and done, and does not report
  intentional Pause as a failed/aborted turn. Ordinary Stop keeps its abort path. An already
  completed/paused objective is read without starting work. Stop/reset use normal
  owner cleanup; a subsequent cold attach with `continuePendingWork:false` pauses
  a formerly active objective with the native `resumed_session` reason.
- Controls reuse the active owned session, including bounded waiting for startup.
  Idle reads/pause reserve the same conversation map, cold-resume only the saved ID,
  and close the owned process in finally. Attach supplies only provider, working
  directory, permission handler, enableConfigDiscovery:false and
  continuePendingWork:false; it does not apply current model/effort selections or
  replace MCP/tool configuration. Concurrent idle reads coalesce. No-history
  status returns null without allocating. Idle controls never create sessions, run
  recovery, refresh MCP configuration, discover models or send model requests. A
  new turn cancels an idle control and waits for cleanup. Reset/shutdown also drain
  late control startups; failed process cleanup remains an admission barrier.
- Project native `completed` to `ThreadGoal.status:'complete'`; copy active/paused,
  objective, session/thread ID, session-local `objectiveId`, turnCount as turns,
  pauseReason/completionSummary as lastReason, and `source:'native'`. A supplied
  native creditLimit supplies `aiCreditLimit` and `aiCreditsUsed`; never map these
  to tokenBudget, tokensUsed, USD or elapsed time. Native state has no timestamps.
  Emit canonical `goal_updated` after command admission and after root idle (also
  for normal chat). Idle alone is never goal achievement. Native errors retain
  their stream error; failure/Stop cannot fabricate achievement. Background work
  must drain before the owned stream closes, even after objective completion.
- Lifecycle cards use the existing route/stream persistence. Copilot terminal-card
  dedupe includes native session identity and objectiveId, so replacing the same text is still a distinct goal.
  Clear is unsupported: CLI 1.0.105 reports its removal; deleting the objective
  workspace file does not clear canonical runtime state and is forbidden as a
  substitute. Desktop/mobile hide Clear, expose a labeled **Fresh AI credit limit**
  on paused goals, validate before resume, label native **AI credits** separately,
  and omit an unreported elapsed timer. No arbitrary resume budget is selected. `goalEventPersistence.ts` serializes Copilot terminal
  check/append across polling and stream completion, so exactly one caller emits
  a newly saved card. Normal-idle close races drain before a read-only cold retry;
  cancellation/reset failures do not retry model work. Other backends retain
  per-stream goal-card persistence and unconditional accepted pause cards, so
  repeated Codex objectives still receive one achievement per run.

The browser-safe resume request and limit validator live in `src/contracts/goals.ts`.
Native fixture evidence uses fixed local responses, not hosted model judgment or
billing certification. See the [versioned evaluation](research/copilot-sdk-parity-evaluation.md)
and [ADR-0098](adr/0098-connect-copilot-interactive-sessions-through-an-owned-sdk-runtime.md).

### Copilot SDK runtime foundation

`copilotRuntime.ts` owns the shared CLI command/environment and directory resolver;
`copilot.ts` preserves its existing resolver/type re-exports. Runtime identity
continues to hash profile ID, requested command and profile environment, with
the existing server-configured/shared-auth behavior unchanged.

`copilotSdkRuntime.ts` introduces `startCopilotSdkRuntime(runtime, workingDir,
{ abortSignal?, startupTimeoutMs? })`. It returns the official SDK client, owned
ChildProcess, a `closed: Promise<Error>`, and an idempotent awaited `stop()`.
The pinned SDK is 1.0.28, with CLI 1.0.105/protocol 3 native evidence; the app's
Node minimum is 22.12.0 to satisfy that dependency. Dynamic import preserves the
server's CommonJS build while loading the SDK's ESM declarations/runtime.

Launch the resolved CLI through `spawnCopilotProcess` with `--headless
--no-auto-update --log-level none`, ignored stdin and piped stdout/stderr. Set a
fresh random `COPILOT_CONNECTION_TOKEN`, overriding an inherited value. Read the
announced port from a bounded 8192-character stdout tail; connect only to
`127.0.0.1:<port>` through SDK `RuntimeConnection.forUri`, supplying the same
token. SDK default/bundled and in-process runtime selection are never used.
The SDK does not spawn a second CLI. Existing POSIX ownership and Windows Job
Object launch/argument/stdio behavior remain unchanged.

Port discovery and protocol handshake have separate 15-second default deadlines.
Already-aborted calls do not spawn. Exit/error/cancellation resolves `closed`
immediately, even when descendants retain output pipes, and initiates awaited
cleanup. Startup failures always drain the scope. An unproved process termination throws `CopilotRuntimeCleanupError`, including during failed startup, so auth ownership can retain its admission barrier. Stop removes its abort
listener, permits at most one second for SDK disconnect, awaits process-tree
termination, and bounds SDK force-close to one second. On process error/exit or an aborted owner signal, force-close the connection
before cleanup instead of sending graceful session-detach RPCs. This prevents
ended-socket writes and question-error responses that could release another
native iteration during Stop. Explicit runtime stop without an aborted signal
retains graceful disconnect. CLI stderr and inspected environments are not
retained in this layer.

`copilotProfileStatus.ts` uses this connection for profile checks. After the
existing installation/version probe succeeds, query `getAuthStatus()`. A native
`isAuthenticated:false` returns `authenticated:false`, `modelsAvailable:false`,
and `modelCount:0` without querying models. For authenticated credentials, call
`listModels()` and count entries with no policy or policy state `enabled`. A
nonempty list verifies catalog access; an empty list reports no enabled models.
Catalog errors retain `authenticated:true` and report unavailable models rather
than relabeling the user logged out. Native HTTP errors are reduced to their
status/body (without response headers), then redacted by the auth service.
Every outcome awaits runtime cleanup.

`CliProfileAuthService` bounds the complete native check with a 15-second abort
timer and tracks its completion separately from login jobs. `shutdown()` closes
admission synchronously, aborts checks, cancels login jobs, and returns a promise
that the chat router awaits before completing shutdown. A version probe that
finishes after shutdown cannot start a headless process. SDK/transport failure
preserves the successful installation result with unknown authentication and an
error; it must not imply missing credentials. `/cli-profiles/:id/test` refreshes the profile catalog through
`getMetadata({cliProfile,refreshModels:true})` after the native check, while
preserving the check's credential/catalog result. Curated fallback metadata
cannot overwrite denied or failed native access. The existing auth response
fields and persistence formats are unchanged; subsequent picker reads use the
refreshed cache.

### Copilot guided shared-terminal authentication

`POST /cli-profiles/:id/auth/start` also accepts an enabled Copilot
`server-configured` profile. `profileWithAuthDefaults()` returns it unchanged:
no account directory, token copy, or profile environment is created. Direct
service callers supplying account mode, `configDir`, or `env` are rejected;
Settings continues stripping those unsupported Copilot fields on save.
`copilotDeviceAuth.ts` owns the native login job and output parsing while
`CliProfileAuthService` retains the existing in-memory job snapshots/endpoints.

Run the resolved shared CLI with `--no-auto-update login --device-code`, inherited
server auth/environment, `NO_COLOR=1`, and `COPILOT_AUTO_UPDATE=false` through
`spawnCopilotProcess`. Stdin is ignored and stdout/stderr are piped. Surface the
native verification URL and one-time code in the existing event log. Decode
UTF-8 across chunks and buffer complete lines before redaction so split tokens
cannot leak. Discard lines exceeding 8,192 characters; the shared event store
still caps each redacted event at 4,000 characters and retains 120 events.
GitHub OAuth/PAT prefixes are redacted in addition to bearer/access/refresh/API
tokens. Cockpit never answers credential-storage prompts; if a native platform
requires interactive keychain/plaintext-store consent, finish login in a terminal.
Custom-provider runtimes reject this action because a GitHub login cannot
verify provider credentials. Environment tokens retain native precedence.

One shared login reservation covers every Copilot profile, including startup,
fresh verification and cleanup. Another running login is rejected. After
Cancel or timeout, a replacement start waits for the previous completion before
spawning. A shutdown while waiting rejects the replacement. Cancel immediately
returns the existing `cancelled` snapshot and aborts its controller; the
15-minute default deadline records `failed` with a timeout message. Exit/error
or abort always awaits process-tree cleanup, including detached descendants and
pipes retained after launcher exit. Late output/results cannot turn a cancelled
or timed-out job into success. Unproved login/probe/cache cleanup reports failure
and retains the admission barrier until server restart. The auth service awaits
and rejects with that cleanup failure on shutdown. The chat router logs that
rejection and continues updater/backend shutdown so an auth failure cannot
short-circuit cleanup of independent owners.

Exit zero is insufficient. After the login tree is gone, create a fresh owned
SDK connection and query credentials plus enabled-model access through
`probeCopilotProfile`, with a separate 15-second abort deadline. Missing/expired
credentials fail verification; valid credentials with denied/empty catalogs
also fail with the native redacted access error. No inference/session is created
to verify login. Before releasing the job reservation, the router's callback
awaits `CopilotAdapter.refreshAccountState()` to clear/drain model and quota
caches after success, failure or cancellation, since credentials may have changed
before an error. This does not stop active conversation turns. Only a verified
credential/catalog result and completed cache cleanup marks the job succeeded.

Native credential storage remains the CLI's system-keychain/config behavior.
All named profiles use the same terminal account selection; this implements
guided shared auth, not independent accounts. The owner's manual report on
`9cb25d6` verifies an existing shared login, 20 enabled models, hosted replies and
fresh-process access on one macOS account. Full browser/device OAuth challenge
completion was not confirmed. Genuine two-account isolation, expired/denied
real credentials and native Windows/Linux keychain behavior remain unqualified.
See the [hosted evidence and open steering finding](reference/backend-capabilities.md#copilot-qualification-scope)
for the report's environment and limits; the separate local probe's HTTP 403 is not
the status of that successful hosted run.

User chat now uses the owned SDK conversation path described below. Custom
command compatibility and processor one-shots retain JSONL. Settings distinguishes authenticated
credentials with unavailable catalog access. Mobile has no account-management
surface or new static assets in this step. Twenty native SDK cases
exercise local-provider sessions and production ownership directly, including resuming a JSONL-created
session with the same native ID and prior history; these do not certify browser
controls or hosted-account access. See [ADR-0098](adr/0098-connect-copilot-interactive-sessions-through-an-owned-sdk-runtime.md)
and the [versioned evaluation](research/copilot-sdk-parity-evaluation.md).

#### Copilot JSON-RPC partial-frame cleanup

`copilotJsonRpc.ts` is a compatibility boundary for the pinned direct dependency
`vscode-jsonrpc@8.2.1`, also used by SDK 1.0.28. Its reader rearms a 10-second
partial-message diagnostic timer even after disposal if a connection ends
mid-frame. `CopilotClient` does not expose its reader or consume these diagnostics.
Large/fragmented output and cancellation must not retain that timer.

Wrap the public StreamMessageReader.listen method once and use an
AsyncLocalStorage scope around `client.start()`. Only readers listening within
that owned connection scope receive public `partialMessageTimeout=0`; all other
readers preserve normal diagnostics and defaults. The wrapper invokes the
original listen implementation without changing framing, callbacks, or data.
The SDK runtime calls `connectCopilotClient`, preserving its existing handshake
deadline/race and process cleanup. Request/startup deadlines, native process
exit handling and transport errors remain active. No private SDK fields, global
timer monkeypatch, dependency fork, forced process exit or unrefed leak is used.
Reevaluate the public compatibility wrapper when the SDK/dependency changes.
Focused tests cover incomplete/disposed frames, other-reader defaults and valid
fragmented JSON, plus an actual SDK subprocess that must exit naturally within
a bounded deadline after a truncated frame. See ADR-0098.

The same boundary recognizes JSON-RPC read/write errors, rejected pending
responses and inactive connections by their reserved error codes, plus explicit
closed/disposed `ConnectionError` values. Conversation send rejection and outer
stream failure preserve `source: transport` even when socket disposal precedes
the owned process exit notification. Application RPC errors and already-listening
state errors keep their existing classification; abort remains authoritative.
Cleanup still drains the owned runtime and descendants without replaying work.

#### SDK conversation ownership and dispatch

`copilotConversations.ts` implements production SDK chat behind `CopilotAdapter`.
The class exposes `sendMessage`,
`onSessionReset` and reusable/permanent `shutdown` with the existing backend
shapes. Correlated input extends the existing `/input` endpoint and stream
frames without changing stored conversation fields. Restricted processor/summary/title one-shots remain
on their existing JSONL execution path.

`copilotChatTransport(profile?)` selects SDK for the normal `copilot` command,
including resolver-discovered npm/native entrypoints, and for explicit custom
commands whose merged runtime environment has `COPILOT_PROVIDER_BASE_URL`.
Other explicit command overrides retain JSONL because wrappers can privately
set provider configuration which SDK sessions do not inherit. This decision is
made before starting work; an SDK failure never falls back to JSONL or resends
the prompt. Settings continues to strip Copilot profile-local env/config homes;
server environment is the supported persisted-configuration path. Direct
internal runtime callers can still supply profile env. A custom wrapper using
SDK must preserve `COPILOT_CONNECTION_TOKEN` when it launches the real CLI.

The facade reserves the conversation across both transports, rejects overlapping
turns, and waits for aborted owners before allocating a replacement, including
when the profile switches transport. Reset, iterator closure, and shutdown use
one idempotent cleanup promise per facade turn. Cleanup rejection remains a
barrier to replacement. Shutdown awaits every scope/owner with `allSettled`,
including one-shots, before reporting errors or reopening reusable admission.

Admission is keyed by `conversation:<conversationId>`, falling back to
`session:<sessionId>` for callers without a conversation ID. Reserve a slot when
`sendMessage` returns, but allocate the runtime lazily when the iterator starts.
Reject overlapping active turns for the same key and new admission during reset
or shutdown. Other conversations remain independent. Aborting a turn starts
cleanup immediately; a replacement awaits that cleanup, including a runtime
factory that completes after cancellation. Returning or throwing into an
unstarted iterator also releases admission, because a generator's own `finally`
does not execute before its first `next`. Reset drains the selected owner only.
Shutdown cancels all owners, awaits every result with `allSettled`, and rejects
after all drains if any failed. A failed cleanup remains a barrier to replacement.
Reusable shutdown reopens global admission after drains; permanent shutdown does
not. Iterator closure and every terminal path await idempotent process cleanup.

Each active turn owns one headless process through `copilotSdkRuntime.ts` and
closes it at completion. The next turn cold-resumes the saved native session ID;
there is no retained idle process. `copilotSessionConfig.ts` maps working
directory, streaming, selected model and verified effort gates, local MCP server
names/argv/environment/all-tools selection, and the existing explicit BYOK
`COPILOT_PROVIDER_BASE_URL`, `COPILOT_PROVIDER_TYPE` and
`COPILOT_PROVIDER_API_KEY` environment into SDK configuration. `COPILOT_MODEL`
provides a fallback when no explicit model is supplied, including `auto`, which
omits a literal model override as on the JSONL path. With an explicit provider
base URL, provider types are limited to the SDK's `openai`, `anthropic`, and
`azure`; only local OpenAI-compatible inference has native qualification here.
Unknown types in that explicit mapping fail instead of using hosted inference. Do not infer a wrapper's private
environment overrides from the parent process. Enable native config discovery
so managed `AGENTS.md` instructions remain available, and set `coauthorEnabled:false`
to avoid adding a runtime commit trailer. Chat grants native permission
requests as `approve-once`, matching existing broad tool access. Chat supplies
`onUserInputRequest` and includes `ask_user`; configuration callers without a
handler continue excluding that tool. The legacy void `sendInput` remains inert
for Copilot; the optional awaited `deliverInput` owns its correlated inputs.
New sessions grant directory trust for that session; resumes explicitly pass
`continuePendingWork:false` so interrupted native work is not replayed.

The shared model catalog/effort constants live in `copilotModels.ts`, while
canonical tool names/descriptions/outcomes live in `copilotTools.ts`. The facade
keeps its test compatibility exports. Both transports use the same MCP config
and first-turn `System instructions`/`User message` prompt composition; later
turns do not prepend the system prompt again. The SDK owner does not alter the
existing session-ID or usage storage formats.

`copilotSdkEvents.ts` is a pure reducer with explicit per-turn state. It forwards
root text/thinking, falls back to complete messages when no deltas were sent,
suppresses repeated finals, and delegates scoped tool/lifecycle projection to
`copilotAgents.ts`. Child `agentId` and legacy `parentToolCallId` output remain
isolated from root prose. Child activity still records observable work for the
recovery guard. Adjacent duplicate event IDs are ignored; the SDK connection is
ordered and has no active-turn reattachment/replay support. An initial idle
before request activity does not finish the turn. Only root `session.idle`
finishes normal execution, after attached shells and agents drain; assistant
messages, `assistant.turn_end` and child idle are intermediate. Root native
errors and aborted idle are terminal, and a terminal projection ignores late
output. SDK callbacks also stop forwarding once the owner is cancelled/closed.

#### SDK delegated ownership and presentation

`copilotAgents.ts` owns pure per-turn maps of tool calls, native agents and
finished IDs. `CopilotConversations` supplies a fresh UUID namespace each turn;
`copilotToolId` encodes `copilot:<namespace>:<JSON tuple [ownerAgentId|null,rawId]>`.
Tuple encoding prevents delimiter collisions; root, siblings and nested agents
can reuse raw tool IDs without sharing rows or outcomes. Native transcript IDs
and external session IDs remain unchanged. Previous reducer state is immutable.

On `subagent.started`, the envelope `agentId` identifies the new child,
`data.parentId` identifies its native parent (absent for root), and
`data.toolCallId` identifies the spawning `task` call in that parent's scope.
Use remembered task ownership only when unambiguous. Explicit native agent IDs
are authoritative; completion can use legacy raw-ID lookup only when no
envelope agent ID exists. An unknown ID cannot claim another card. Suppress unknown parents
and ambiguous legacy `parentToolCallId` lookup rather than promoting work to
root. Emit one `tool_activity` with `tool:'Agent'`, `isAgent:true`, scoped spawn
ID, native type/name and description; prefix background descriptions with
`Background: `. Suppress the raw task row. Descendant Agent cards and normal
child tools carry `parentAgentId` equal to the top ancestor's scoped card ID.
Clients flatten them into that card's tool rows, maintaining the existing
one-level nesting contract. Sibling cards remain independent.

Normal child tools use shared tool-name/description/outcome translation, scoped
IDs, and top-card ancestry. Duplicate starts/completions are ignored. Child
text/reasoning never becomes parent text/thinking or structured one-shot output.
The most recent nonempty final child `assistant.message` without `toolRequests`
becomes its summary, trimmed and capped at 4,000 characters plus an ellipsis.
It stays in reducer state until `subagent.completed`/`subagent.failed` emits one
`tool_outcomes` item with optional `summary`. Completion maps to done/success,
`cancelled:true` to cancelled/warning, failure to failed/error with bounded
native error summary. Child failure alone does not terminate the root turn.
A task that fails before a child starts emits a failed Agent card and diagnostic
summary. A background task's early `tool.execution_complete` is acknowledgement,
not card completion; its lifecycle owns the eventual summary/outcome.

Only root `session.idle` closes the stream after native background workers and
completion notifications drain. An early parent reply, task acknowledgement or
child completion cannot finish it. Late terminal events cannot reopen it.
Abort marks unfinished cards/tools cancelled/warning; root error, unexpected
closure or incomplete idle marks them interrupted/warning, exactly once.
`processStream` also settles unfinished Copilot Agent/child rows during terminal
persistence, since HTTP Stop can finalize before consuming generator cleanup.
Completed outcomes/summaries survive either path. Session-wide usage is read
only after drain and counts children once; agent/model/provider aggregates must
not be added together. Cold resume cannot replay cancelled child tools.

`ToolActivity` and `ToolOutcome` add optional plain-text `summary` in server
types and browser-safe response/stream contracts. The route patches both
`contentBlocks[].activity` and legacy `toolActivity[]`, preserving summaries
through normal saves, terminal partial saves and session reload. Desktop's pure
frame reducer and mobile's focused live-tool reducer update summaries/outcomes
immutably. Desktop and mobile render summary disclosure controls as escaped
text; neither executes HTML or imports backend modules. No storage migration or
new endpoint is required. Opaque JSONL profiles retain `agents:false` and prior
root-output isolation. See ADR-0098 and the versioned native evaluation.

#### SDK questions and steering

`copilotInputs.ts` owns one UUID turn token, a FIFO of native question callback
promises, and at most one pending steering request per active turn. Public SDK
callback types are extracted from `SessionConfigBase.onUserInputRequest`; the
package does not export those constituent types from its root. The owner and
facade forward `deliverInput(BackendInputRequest): Promise<BackendInputResult>`.
`src/types/streams.ts` declares that server-only boundary; the existing void
`sendInput` API and legacy backends retain their behavior.

Each native question receives a fresh UUID even when its prompt/options match
a preceding question. Present only the FIFO head as a `tool_activity` frame
with `isQuestion:true`, `tool:'AskUserQuestion'`, identical `id` and
`inputRequestId`, and one question containing `question`, optional
`options:[{label}]`, and `allowFreeform` (default true). Native callback promises
retain their own SDK/session ownership. An answer requires that exact head's
`requestId`, trims whitespace, resolves once as `{answer,wasFreeform}`, emits
`tool_outcomes` for the same ID, and presents the next head. A choice match sets
`wasFreeform:false`; other text is accepted only when freeform is allowed.
Reject blank/forbidden answers with 400 and stale/duplicate IDs with 409. A
correlated answer never becomes steering or a new user message. Question and
outcome frames replay on active-stream reconnect, so reload/another browser
reconstructs only the unanswered request. Stop/reset/iterator closure/shutdown
reject every pending callback and refuse later answers; runtime abort
force-closes SDK transport before callback rejection to prevent native error
responses from releasing another model request during Stop.

Steering is an explicit secondary composer action; Enter/send while running
still uses Cockpit's existing persisted message queue. Initial `session.send`
acknowledgement alone is insufficient to acquire the native queue pause: wait
for both acknowledgement and root `assistant.turn_start`, then probe
`queue.pendingItems()` and `queue.setDrainPaused` true/false. Pausing before root
start can block the initial prompt itself. Release the probe pause so native
background-completion notifications can drain. On success, emit
`{type:'input_ready',turnId:<UUID>}`. Unsupported/failed queue control leaves
questions/chat usable without steering readiness. Child starts do not qualify.

`deliverInput` steering requires the current `turnId`, a client-generated unique
`inputId`, nonblank text, no pending question, and no other pending steering.
Remember submitted IDs for that turn to reject duplicate requests. Acquire
`queue.setDrainPaused({paused:true})` before submitting once with
`session.send({prompt:text,mode:'immediate'})`; its returned native
message ID is an admission acknowledgement. Accept the HTTP input only after a
root `user.message` with that ID and `delivery:'steering'`. Handle notification
before acknowledgement as well. Child/unrelated delivery events cannot accept
the pending input. The delivery request has no consumption timeout; Stop and
native completion release it. Native RPC admission retains the 30-second bound.

Copilot promotes an unconsumed immediate message into its follow-up queue.
While its transaction holds that lane paused, poll `queue.pendingItems()` every
100 ms after admission. Finding that exact `messageId` proves promotion, even
before session idle when native background notifications wait behind it. Call
`queue.withdrawMessage({messageId,expectedPrompt})`; only
`{removed:true,interrupted:false}` proves safe withdrawal. Release the pause
only after confirmed consumption or exact removal, and return 200 or 409
respectively. The 409 explains that work finished before consumption and retains
the draft/files. Idle finalization awaits admission and shares the same
single-flight cleanup with polling/consumption. Clear polling on settlement,
completion or cancellation. Never append to Cockpit's queue, resend, or launch
a second user execution automatically. Native background completion may resume
after safe release. The owned runtime closes at session-wide idle; cold resume
uses `continuePendingWork:false` and a fresh turn token. Failed admission,
inspection, uncertain withdrawal or failed release returns 503 and stops
without retry. Stop force-closes the runtime and never unpauses cancelled work.
Readiness clears with `input_ready`/null on completion/cancellation. Inputs are
recorded by native session history, not added as new Cockpit user messages.

On CLI 1.0.105 an immediate correction can move a running foreground shell
command into the background before its original wait expires. Its automatic
read/completion notification may then produce another root response. Keep that
completion lane available after confirmed consumption; do not count those
notifications as duplicate correction deliveries or start another command.
Native and desktop/PWA regression cases warm a session with a real tool, resume
it, steer while a second tool is running, release that worker, and cold-resume
again. The native cases cover both a short completion delay and 61 seconds of
tool work after steering. They assert one steering delivery, no additional shell
execution or queued replay, and a working follow-up. This uses fixed local responses and
does not resolve the owner's hosted no-response finding.

Both clients retain composer text/files while delivery is pending, disable
duplicate queue/send/steer actions, and leave Stop available. Clear only the
submitted draft/files after confirmed consumption, preserving edits/new files
made during the wait. Refusal/transport failure keeps the draft/files and
shows an input error, without a prompt replay or queue retry. Freeform-disabled
questions render immediate choice buttons; other questions allow typed answers.

Startup/session initialization and send-admission waits are cancellation-aware;
session requests have a 30-second default bound. The running tool loop has no
fixed response deadline. If native idle arrives before the send acknowledgement,
wait for admission to settle before completion. Never submit a second native
request to repair an ambiguous acknowledgement. Process exit closes the stream
even when no final/idle notification arrives, and owned descendants are reaped.

Missing-session recovery is limited to `resumeSession` failures before any
observable root/child work and before sending the prompt. Invoke the existing
snapshot hook, emit the normal recovery frame, create one fresh native session,
and read a fresh native usage baseline. Failed snapshot creation logs the failure
and uses the existing explicit incomplete-context recovery prompt; it does not
write any fallback Memory files. Authorization failures and errors after
submission never trigger replay or a fresh-session retry.

SDK usage is read through `session.rpc.usage.getMetrics()` after create/resume
but before prompt submission, and again after terminal root idle. The native
runtime reconciles saved usage records and shutdown snapshots itself; do not
guess a transcript path or depend on receiving a live checkpoint. Copilot
1.0.105 fixed-provider evidence includes durable `session.usage_record` and
`session.shutdown` records without live `session.usage_checkpoint` events.
Use the pre-turn aggregate as the initial charged checkpoint. `copilotLiveUsage.ts` coalesces `assistant.usage` notifications into native metric reads, emits only the difference from the last charged checkpoint, advances that checkpoint, and reconciles once more after session-wide idle. Final metrics therefore do not charge live updates or resumed history again.

`copilotUsageMetrics(unknown)` lives in `copilotUsage.ts`. Prefer the native
disjoint `tokenDetails` map when present, requiring all four nonnegative finite
`input`, `output`, `cache_read`, and `cache_write` token counts. Otherwise sum
`providerModelMetrics[].metrics.usage` when provided, or `modelMetrics.*.usage`
as the compatibility fallback. Do not add both maps or `agentMetrics`: native
aggregates already include child calls. Provider entries with identical model
IDs remain separate contributions. Each usage entry requires finite nonnegative
input/output/cache-read/cache-write counters; native model input includes both
cache buckets, so subtract both to obtain Cockpit's disjoint fresh-input count.
Reject inconsistent entries whose caches exceed input and reject invalid sums.
An empty aggregate is usable only with explicit `totalUserRequests:0`.

Only a finite nonnegative native `totalPremiumRequestCost` maps to existing
`Usage.credits` and the separate `Usage.copilot.premiumRequests` counter. Preserve
`credits` for existing storage/readers; both clients display only the Copilot
counter, so a mixed-harness session cannot relabel Kiro credits as premium
requests. Subtract premium-request counters only when both checkpoints report
them. Historical JSONL checkpoints carry complete token provenance; output-only
JSONL fallback usage is partial.

`Usage.copilot` also holds `tokensStatus` and `aiCreditsStatus`, each
`complete|partial|unavailable`, plus optional `aiCredits`. A finite nonnegative
`totalNanoAiu` becomes AI credits by dividing by 1e9 only when native
`aiCreditsStatus` is complete or partial. Partial values are reported subtotals;
unavailable numeric zero is not a zero-cost claim and its amount is omitted.
A nonempty baseline with unknown AI credits cannot establish a new credit delta.
An internal empty-baseline marker requires explicit zero user requests, zero premium requests/nano-AIU, empty model/provider maps and zero token buckets. Only that marker establishes an initial zero boundary; unreported tokens alone do not prove an empty session. This marker is never emitted or persisted. Partial
baseline coverage remains partial even when later cumulative coverage is complete.
Never convert these values to premium requests, Codex token budgets, model API
prices or USD. Keep `costUsd:0` / `costSource:'none'` and no USD estimate.

Missing, malformed, failed or timed-out metrics suppress uncertain charges while
allowing chat to finish. Emit explicit unavailable provenance with zero additive
token counters instead of silently implying a free turn. A later usable live
snapshot reconciles against the last usable checkpoint, never the failed read.
Aggregation sums amounts separately and preserves incomplete coverage: different
availability states merge to partial. Context-only updates do not change billing
availability. `initializeCopilotCoverage` seeds pre-existing Copilot totals with
unknown AI-credit coverage and retains their measured premium requests before
adding newer fields. The conversation/session aggregates use the prior Copilot
backend bucket, excluding other harness credits; daily Copilot ledger rows use
the same progressive initialization. Legacy unknown coverage stays partial after
new complete observations, preserving storage formats and all existing counters. Metric waits retain the 30-second request deadline and abort signal
of session admission. Warn on RPC failure without retaining native diagnostics
or credentials. Unchanged snapshots are not charged; historical startup checkpoint
notifications are never charged. Root errors and failed send admission do not
trigger a final usage query.

#### Copilot context snapshots and account quota

`session.usage_info` from the root/session projects to a zero-additive `usage`
frame with `contextWindow:{status:'available',observedAt,usedTokens,tokenLimit}`
and `contextUsagePercentage=min(100,usedTokens/tokenLimit*100)`. Counts must be
finite/nonnegative and the limit positive; invalid values produce unavailable
context without a percentage. Ignore child context. Session setup, model changes,
compaction start and context clears invalidate the previous snapshot. Context
snapshots replace rather than accumulate; backend/profile switches and reset
clear both context fields. Conversation and active-session usage persist the
snapshot for reload, while context-only frames skip the daily ledger.

`CopilotQuotaCache` in `copilotQuota.ts` belongs to `CopilotAdapter`. Its account
read starts an owned SDK runtime, calls `account.getQuota({})` and reads only the
`token_based_billing` flag from `account.getCurrentAuth`, then awaits owned cleanup.
It creates no native session, prompt, tools or inference. No auth object, native
error or environment is returned or cached. The profile route calls the adapter's
`getQuota({cliProfile})`; adapter shutdown and explicit profile/catalog refresh
abort and drain pending quota work. Failed cleanup retains its admission barrier.

Cache by the catalog's digest of effective profile/runtime/environment and CLI/
auth-file signatures. Coalesce reads per digest, refresh at most once per minute,
and bound entries to 32. The read deadline is 10 seconds; cleanup includes late
startup. Mark readings stale after five minutes or after failed refresh. Only a
failed refresh of the exact same digest may retain a last-good reading, with its
original timestamp, stale flag and failure explanation. New identity failures
return no previous account data. Custom providers and opaque JSONL wrappers
return explicit unavailable states without spawning an account probe.

Normalize only finite nonnegative used/entitlement measurements. Explicit
unlimited entitlement retains its flag and omits a negative unlimited sentinel.
Missing amounts do not become zero, missing percentages do not become 100%, and
numeric balances never infer an exhausted access/capacity verdict. Preserve valid
native remaining percentages and reset dates. The compatibility quota RPC lacks
units on token-based/unknown accounts: show `quota units (unit not reported)`;
only explicit non-token billing establishes request units (premium requests for
`premium_interactions`, requests for other categories). AI-credit consumption
and account quota remain separate measurements. Both clients label measurement
times, stale/unavailable readings and possible service aggregation delay.
Browser-safe shapes live in `src/contracts/copilotUsage.ts`. Hosted billing and
actual two-account/platform certification remain separate qualification work.

Native fixed-model checks prove cold resume/history, cache-disjoint per-turn
accounting, aggregate delegated usage exactly once, managed instruction discovery,
opaque-wrapper JSONL compatibility, and real tool-worker cancellation/replacement.
They do not prove hosted billing, account entitlement or browser SDK controls.

#### Copilot media input and tool artifacts

`copilotMedia.ts` interprets the existing terminal `[Uploaded files: <absolute
path>, ...]` tag through `parseUploadedFilesTag`. Only the final strict tag is
parsed; ordinary prose containing that phrase is preserved. The comma-delimited
wire format and persisted user content are unchanged. Ordinary SDK sends remove the tag
from the model prompt and pass unique file paths as `{type:'file', path,
displayName:<basename>}` attachments, including text/code files. An attachment-only
message may have an empty SDK prompt. First turns and cold resume retain current
attachments. Missing-session recovery preserves the original current-request text
inside its recovery wrapper, including path references, and supplies the same
current attachments explicitly; prior uploads are not resubmitted.
Unreadable or rejected native attachments fail the turn without replay.

Before HTTP user-message persistence, validate model/effort and media against the
selected profile's current metadata. The SDK owner repeats validation against
its runtime catalog before creating/resuming a session or submitting a prompt.
Resolve the explicit trimmed model, or `COPILOT_MODEL` when the requested model
is omitted/`auto`, otherwise keep `auto` unverified. Every image/PDF path requires
that exact model's input modality. SDK PDF additionally requires separately
verified provider transport: custom Anthropic `claude-sonnet-4.6` is currently
qualified on 1.0.105/SDK 1.0.28. Hosted SDK PDF remains refused until separately
qualified. Native vision alone never certifies PDF bytes. A refusal returns an
actionable `400` at HTTP admission, or an error/done stream for a direct call;
desktop/mobile retain the submitted draft and attachments.

For configured providers, fallback metadata is narrowed to verified selections:
OpenAI-compatible `gpt-6.1-sol` permits images and refuses PDFs; Anthropic
`claude-sonnet-4.6` permits images and PDFs. Azure and other unverified
provider/model combinations expose neither media modality. OpenAI-compatible
1.0.105 PDF attachments can become `<tagged_files>` path references even when
tools are disabled; a successful text reply is not transport evidence. Existing
hosted CLI one-shot media evidence is separate: restricted one-shots retain
literal `--available-tools none`, model modality checks, and explicit
`--attachment` flags. One-shot checks resolve the effective configured model as
well. JSONL compatibility chat validates uploads and adds explicit image/PDF
attachments while retaining its existing prompt/file-tool references.

`copilotArtifacts.ts` projects successful native `tool.execution_complete`
output bytes. It reads image `result.contents`, embedded resource blobs, and
inline `result.binaryResultsForLlm` bytes. Canonical base64 is required; empty or
malformed bytes, omitted/asset-only references and resource links produce no
artifact. It does not inspect prose/structured JSON for paths, read private
native storage or fetch URIs. A usable resource URI supplies only its decoded
basename. Otherwise the name is `copilot-<first 16 SHA256 hex digits><MIME
extension>`. The existing artifact store sanitizes names and handles collisions.
Titles are the resource basename or `Tool output`, without claiming image
generation. Deduplicate by decoded-byte SHA256 within a tool, including overlap
between native timeline and model-facing output views.

Artifact projection runs inside the existing owned-tool completion reducer in
`copilotAgents.ts`. Root/child tools retain the namespaced
`copilot:<turn UUID>:<owner/raw ID pair>` as `sourceToolId`. Duplicate completions,
unknown/ended children and events after root idle/error cannot produce new
outputs. Even a completion without a prior start marks received artifacts as
observable output; a subsequent missing-session error cannot create/replay a
replacement session. Successful child bytes may be delivered without leaking child prose
into the root answer. Task acknowledgements themselves are not artifacts.

Each output uses the unchanged backend-neutral artifact event. `processStream`
awaits the shared store's byte copy into the conversation artifact directory,
emits only the stored descriptor to browsers, and persists ordered artifact
content blocks, including artifact-only or subsequently aborted turns. Stop
preserves already-delivered bytes; it never retries unfinished tool work. Both
clients render the same saved descriptors after reload and use the existing
authenticated files/download routes. `FILE_DELIVERY` workspace-file markers
remain supported. No native image-generation capability is advertised.

### ClaudeCodeAdapter (`src/services/backends/claudeCode.ts`)

**Metadata:** `id: 'claude-code'`, capabilities: `thinking: true, planMode: true, agents: true, toolActivity: true, userQuestions: true, stdinInput: true, oneShotMediaInput: { image: ['native-file-tool'] }, goals: { set: true, clear: true, pause: false, resume: false, status: 'transcript' }`. `resumeCapabilities` reports active-turn resume as unsupported and later-session resume as supported via `--resume`. The goal capability means Claude Code can start and clear goals through the CLI's `/goal` slash command and can expose transcript-derived status when `goal_status` attachments exist, but Agent Cockpit does not emulate pause or resume. Exposes `models` array with full model IDs (no aliases — IDs pin a specific version so the dropdown is stable across CLI updates). Claude Code models declare `capabilities.input.text=true` and `capabilities.input.image=true`; the adapter relies on Claude Code's native file/image tool path for one-shot image tasks.

| `id` | `label` | `family` | `costTier` | `default` |
|---|---|---|---|---|
| `claude-opus-5-5[1m]` | Opus 5.5 (1M context) | opus | high | — |
| `claude-opus-5[1m]` | Opus 5 (1M context) | opus | high | — |
| `claude-fable-5-1` | Fable 5.1 | fable | high | — |
| `claude-fable-5` | Fable 5 | fable | high | — |
| `claude-opus-4-8` | Opus 4.8 | opus | high | — |
| `claude-opus-4-7` | Opus 4.7 | opus | high | — |
| `claude-opus-4-6` | Opus 4.6 | opus | high | — |
| `claude-sonnet-5-5` | Sonnet 5.5 | sonnet | medium | ✓ |
| `claude-sonnet-5` | Sonnet 5 | sonnet | medium | — |
| `claude-sonnet-4-6` | Sonnet 4.6 | sonnet | medium | — |
| `claude-haiku-4-5` | Haiku 4.5 | haiku | low | — |

Adaptive reasoning effort support (`supportedEffortLevels`):
- `claude-opus-5-5[1m]`: `['low', 'medium', 'high', 'xhigh', 'max']`
- `claude-opus-5[1m]`: `['low', 'medium', 'high', 'xhigh', 'max']`
- `claude-fable-5-1`: `['low', 'medium', 'high', 'xhigh', 'max']`
- `claude-fable-5`: `['low', 'medium', 'high', 'xhigh', 'max']`
- `claude-opus-4-8`: `['low', 'medium', 'high', 'xhigh', 'max']`
- `claude-opus-4-7`: `['low', 'medium', 'high', 'xhigh', 'max']`
- `claude-opus-4-6`: `['low', 'medium', 'high', 'max']`
- `claude-sonnet-5-5`: `['low', 'medium', 'high', 'xhigh', 'max']`
- `claude-sonnet-5`: `['low', 'medium', 'high', 'xhigh', 'max']`
- `claude-sonnet-4-6`: `['low', 'medium', 'high']`
- `claude-haiku-4-5`: field omitted (no effort support)

**`sendMessage(message, options)`:**
- `options`: `{ sessionId, isNewSession, workingDir, systemPrompt, model?, effort?, claudeCodeMode?, cliProfile? }`
- Returns `{ stream, abort, sendInput }`
- `abort()` sends SIGTERM to CLI process
- `sendInput(text)` writes to stdin (safe after abort)
- Per-request state: each call creates its own `state` object (no shared mutable state)
- Guards the `--effort` flag: only forwards it when the model declares the requested level in `supportedEffortLevels`. This protects against stale conversation state after a model swap.
- Guards the Claude Code-only Ultracode setting: when `options.claudeCodeMode === "ultracode"` and the selected model declares `xhigh`, the adapter adds `--settings '{"ultracode":true}'`. Unsupported/missing models omit the setting. Ultracode remains provider-specific and is not part of the shared `EffortLevel` union ([ADR-0085](adr/0085-represent-claude-code-ultracode-as-a-provider-session-mode.md)).
- Resolves `cliProfile` through `resolveClaudeCliRuntime(profile?)`: `command` defaults to `claude`, `env` is merged into `process.env`, and `configDir` maps to `CLAUDE_CONFIG_DIR` (taking precedence over any `env.CLAUDE_CONFIG_DIR`). On Windows, the runtime resolver prefers installer-managed package entrypoints under `<installDir>\cli-tools` or `%APPDATA%\npm`, then package entrypoints discoverable beside PATH-visible npm shims, before falling back to `.cmd` shims through `cmd.exe`; macOS/Linux keep direct command execution. Non-Claude profiles are rejected before spawning.

**CLI invocation:**
```bash
<profile.command || claude> --print \
  --permission-mode bypassPermissions \
  --output-format stream-json \
  --verbose \
  [--model <id>]                     # if model specified (e.g. claude-opus-5-5[1m], claude-fable-5-1, claude-sonnet-5-5)
  [--effort <level>]                # if effort specified AND model supports that level
  [--settings '{"ultracode":true}']  # if claudeCodeMode is ultracode AND model supports xhigh
  [--session-id <uuid>]              # if isNewSession
  [--append-system-prompt <prompt>]  # if isNewSession and systemPrompt
  [--resume <uuid>]                  # if not isNewSession
  -p "<user message>"
```
The child process env is the resolved profile env. Server-configured profiles leave `CLAUDE_CONFIG_DIR` unset, so Claude Code uses the server user's default `~/.claude`. Account profiles set `CLAUDE_CONFIG_DIR=<configDir>`, isolating credentials, settings, sessions, plugins, and native memory under that directory.

If a resumed standard Claude Code invocation exits nonzero with Claude's `No conversation found with session ID` stderr, the adapter writes a session-recovery snapshot, yields the friendly `session_recovery` event, and retries the same prompt once as a new Claude session using the persisted cockpit `sessionId`. The retry prompt is prefixed with the mandatory snapshot-read instructions before the current user request, so the fresh Claude session must reconstruct prior context from Agent Cockpit's saved transcript. The retry avoids poisoning a conversation after an initial failed `--session-id` launch; it does not change startup reconciliation, and no automatic retry is attempted for ordinary nonzero exits. Streaming stdin remains open because this adapter advertises `stdinInput: true`; only one-shot helpers close stdin immediately.

**Goals:** `setGoalObjective(objective, options)` delegates to the existing streaming path by sending `/goal <objective>` as the prompt text. The chat route uses the same durable stream supervision as normal messages but does not save a user message for the slash command; instead it persists a system `goalEvent` message so the objective is visible in the transcript without becoming ordinary backend input. `clearGoal(options)` runs `/goal clear` through `_createStream()` and drains it to completion; the route only permits this while the conversation is idle so a second Claude CLI invocation does not race the active turn. `pauseGoal()` and `resumeGoal()` intentionally throw because Claude Code does not expose reliable pause/resume controls for goals.

`getGoal(options)` is best-effort. It resolves the Claude project directory candidates for the selected workspace/profile, reads the active session JSONL from the first candidate that contains that session transcript, and parses the newest `goal_status` attachment. A status with `met: true` becomes `complete`; otherwise it is `active`. The returned backend-neutral goal includes `backend: 'claude-code'`, `source: 'transcript'`, `sessionId`, `objective` derived from the attachment condition, `lastReason`, `iterations`, `turns`, duration/token counters, timestamps when present, and `supportedActions: { clear: true, stopTurn: true, pause: false, resume: false }`. If a later `/goal clear` command or "Goal cleared" transcript text appears, parsing returns `null`.

**`extractToolDetails(block)`** — parses `tool_use` content blocks into enriched detail objects:

| Tool | Description format | Extra fields |
|------|-------------------|--------------|
| `Read` | `Reading \`{path}\`` or `Reading file` | — |
| `Write` | `Writing \`{path}\`` | `isPlanFile` if path contains `.claude/plans/`; plan writes also expose `planContent` and `planFilePath` |
| `Edit` | `Editing \`{path}\`` or `Editing file` | — |
| `Bash` | `input.description`, or `Running: \`{cmd}\`` (truncated 60 chars), or `Running command` | — |
| `Grep` | `Searching for \`{pattern}\` in {glob}` or `Searching files` | — |
| `Glob` | `Finding files matching \`{pattern}\`` or `Finding files` | — |
| `Agent` | Uses `input.description` | `isAgent: true`, `subagentType` (default `'general-purpose'`) |
| `TodoWrite` | `Updating task list` | — |
| `WebSearch` | `Searching: \`{query}\`` or `Searching the web` | — |
| `WebFetch` | `Fetching: {url}` or `Fetching web content` | — |
| `EnterPlanMode` | `Entering plan mode` | `isPlanMode: true`, `planAction: 'enter'` |
| `ExitPlanMode` | `Plan ready for approval` | `isPlanMode: true`, `planAction: 'exit'`, `planContent` from `input.plan`/`input.content`, and `planFilePath` from `input.planFilePath`/`input.plan_file_path`/`input.filePath`/`input.file_path` when present |
| `AskUserQuestion` | `Asking a question` | `isQuestion: true`, `questions` array |
| (unknown) | `Using {name}` | — |

All detail objects include `tool`, `id` (block id or null), and `description`. Long file paths are shortened to `.../{last}/{two}` when >3 segments.

**`extractUsage(event)`** — parses `result` events for usage data. Returns `{ type: 'usage', usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, costUsd } }` or `null` if no usage data is present. Field mapping: `input_tokens` → `inputTokens`, `output_tokens` → `outputTokens`, `cache_read_input_tokens` → `cacheReadTokens`, `cache_creation_input_tokens` → `cacheWriteTokens`, `cost_usd` → `costUsd`.

**`generateSummary(messages, fallback, options?)`** — calls `runOneShot(prompt, { timeoutMs: 30000, cliProfile: options.cliProfile })`. Falls back gracefully.

**`generateTitle(userMessage, fallback, options?)`** — calls `runOneShot(prompt, { timeoutMs: 30000, cliProfile: options.cliProfile })` to generate a short title (prompt asks for max 8 words) from the user's first message. Falls back to truncated user message. The returned title is further bounded to 8 words by `chatService.generateAndUpdateTitle()`.

**`runOneShot(prompt, options?)`** — spawns `<profile.command || 'claude'> --print` with the given prompt and options. Builds args: `['--print', '-p', prompt, '--model', model]`, plus `--permission-mode bypassPermissions` when `allowTools` is set, `--mcp-config <json>` when `mcpServers` are set, and `--effort <level>` only when the selected model supports the requested effort. Uses `execFile` with `{ timeout: timeoutMs, maxBuffer: 4MB, cwd, env }`, where `env` is the resolved profile env and includes `CLAUDE_CONFIG_DIR=<configDir>` for account profiles. Closes stdin immediately via `child.stdin?.end()` to prevent the CLI's "no stdin data received" warning. Error handling filters the stdin warning from stderr and classifies errors: killed processes report timeout, non-empty stderr is preferred over generic exit codes. Default timeout: 60 seconds unless callers raise it for digestion/dreaming.

**Text / thinking event emission:** The adapter parses the CLI's `stream-json` output and yields `{ type: 'text', content }` / `{ type: 'thinking', content }` events for each `text` / `thinking` content block inside an `assistant` event. These whole-block events are emitted **without** a `streaming: true` flag. Delta-level events (`content_block_delta`) are only produced when the CLI is invoked with `--include-partial-messages`, which this adapter does not pass, so in practice the delta branch is dead code and every live text segment arrives as a whole block. The chat router (`processStream` in `src/routes/chat.ts`) treats both shapes identically: every text/thinking event is forwarded to the client and accumulated into the in-flight assistant message, and the accumulator is persisted at `turn_boundary` or `done` whenever it is non-empty — the `streaming` flag is not consulted. This matters because turns frequently interleave pre-tool-call text → tool use → post-tool-call text, and gating the save on delta-style streaming would silently drop the pre-tool-call text (the original intermediate-save bug).

### ClaudeCodeInteractiveAdapter (`src/services/backends/claudeCodeInteractive.ts`)

**Metadata:** `id: 'claude-code-interactive'`, label `Claude Code Interactive`, icon shared with Claude Code, same model catalog as `ClaudeCodeAdapter`, capabilities `thinking: true, planMode: true, agents: true, toolActivity: true, userQuestions: true, stdinInput: true, goals: { set: true, clear: true, pause: false, resume: false, status: 'transcript' }`. `resumeCapabilities` reports active-turn resume as unsupported because Agent Cockpit cannot reattach to a hidden terminal UI after process loss, and later-session resume as supported through Claude Code's session history. See [ADR-0058](adr/0058-support-claude-code-interactive-through-transcript-watched-pty.md).

The adapter is a separate internal backend, not a separate physical CLI profile harness. `cliProfiles.ts` maps a Claude Code profile with `protocol: "interactive"` to `claude-code-interactive`, while `protocol: "standard"` maps to `claude-code`; both protocols share the physical `claude-code` harness, `command`, `env`, `CLAUDE_CONFIG_DIR`, auth state, native memory paths, plan usage, and CLI update target. Conversations still store `backend: 'claude-code-interactive'` for compatibility and transcript rendering, but the user-facing selection is the CLI profile's Protocol field. Background one-shot jobs (`runOneShot`, title generation, summaries, Memory extraction, KB processors, Workspace Context scan and maintenance runs, and OCR helpers) delegate to the existing Claude Code headless path rather than driving a hidden PTY.

Before the first PTY spawn, `claudeInteractivePty.ts` verifies the bundled `node-pty` `spawn-helper` executable on Unix-like platforms. Some npm installs unpack the prebuilt helper without executable bits, which causes every `node-pty.spawn()` call to fail with `posix_spawnp failed` before Claude starts. The adapter repairs the helper mode in place when possible and otherwise surfaces a Claude Code Interactive startup error that names the PTY startup failure.

**Transport:** `sendMessage(message, options)` starts a hidden local PTY through `node-pty`, launches `<profile.command || 'claude'>` without `-p`, sends the prompt into the terminal via bracketed paste followed by a delayed Enter so multi-line workspace-context prefixes remain one prompt submission, and never renders or parses terminal escape output as chat content. After Claude readiness is detected, the adapter waits a short prompt-ready delay before bracketed paste because resumed Claude Code interactive screens can fire `SessionStart` before the input box is accepting paste. If hooks are unavailable or `SessionStart` times out, the fallback path waits a longer readiness delay before pasting so startup prompts and bypass-permissions warnings can settle first. Terminal output is control-only: `claudeInteractiveTerminal.ts` answers Claude/Ink DEC/XTerm startup queries for DA1, DA2, DSR cursor position, XTVERSION, and `18t` window size; the PTY controller keeps a rolling stripped-terminal buffer so split workspace trust prompts can be auto-confirmed once, the Claude Code bypass-permissions warning can be accepted by selecting `Yes, I accept`, queued user answers can be sent, Escape can abort, and `/exit` can be requested during cleanup before killing the PTY if needed. Public `done` is emitted only after the PTY cleanup path has requested exit and waited for a short post-exit settle, so the browser composer cannot start a fast `--resume` follow-up against a session whose previous interactive process is still closing. A process-local `ClaudeInteractiveSessionManager` tracks active controllers by conversation id so shutdown and route cleanup can stop them.

**Hook lifecycle:** `claudeInteractiveHooks.ts` creates a per-turn temp hook sink and passes inline `--settings` JSON that registers Claude Code `SessionStart`, `PreToolUse`, and `Stop` command hooks. When `options.claudeCodeMode === "ultracode"` and the selected model declares `xhigh`, `ClaudeCodeInteractiveAdapter` merges `ultracode: true` into that same settings object before passing it to Claude, so hooks and Ultracode share one `--settings` payload. Hook setup is best-effort and optional: if the platform or temp-file setup cannot support hooks, the adapter logs a warning and falls back to transcript polling. When hooks are available, the adapter waits for `SessionStart` before submitting the prompt; if the hook does not arrive before the readiness timeout, the prompt is submitted through the old fallback path. Production `PreToolUse` is registered narrowly for `AskUserQuestion` so the browser can surface a clarifying-question card from the hook payload when Claude's transcript line has not flushed yet; the transcript remains authoritative and later duplicate question tool events are suppressed by tool id/question signature. The hook harness also supports a diagnostic mode used only by the real-Claude compatibility suite; that mode records broader current-CLI hook events such as `PostToolUse`, `SessionEnd`, `SubagentStart`, `SubagentStop`, `PermissionRequest`, and `PermissionDenied` into test artifacts without changing production stream semantics. `Stop` is the preferred turn-completion signal. Its payload can provide the exact `transcript_path` and `last_assistant_message`; the former pins the transcript tailer to the current turn's file, and the latter is used only as a non-duplicating fallback when no assistant text was emitted from the transcript.

**Transcript source:** Structured events come from Claude Code's JSONL transcripts under the selected Claude config project directory, resolved through the same sanitized-workspace candidates used by `ClaudeCodeAdapter.getGoal()` or pinned from a `Stop` hook `transcript_path`. Candidate resolution checks both the lexical workspace path and its filesystem realpath so symlinked paths such as macOS `/var/...` temp workspaces can still find transcripts that Claude stores under `/private/var/...`. `ClaudeTranscriptTailer` tails the active `{sessionId}.jsonl`, tracks byte offsets and seen UUIDs, and handles the common race where the file does not exist until after the PTY starts without skipping the first transcript entries. After `Stop`, the adapter flushes any buffered partial line and retries final transcript reads briefly so Stop-before-flush races still emit the final assistant/tool/usage events before a single `done`. The tailer filters by `sessionId` when the transcript provides one.

**Event mapping (`src/services/backends/claudeTranscriptEvents.ts`):**
- assistant text blocks → `text`
- assistant thinking blocks → `thinking`
- assistant `tool_use` blocks → enriched `tool_activity` using the same Claude Code tool-detail extraction, including `Agent`, `AskUserQuestion`, plan-mode tools, MCP-style names, and `.claude/plans/` writes
- user `tool_result` blocks → `tool_outcomes` plus `turn_boundary`
- system progress/notification entries → `task_progress` / `task_notification`
- duration/result entries → `turn_duration`, `usage`, and terminal `done` behavior
- `goal_status` attachments → backend-neutral `goal_updated` snapshots with `backend: 'claude-code-interactive'`
- `/goal clear` local-command stdout containing `Goal cleared` → `goal_cleared`

Transcript entries whose message model is Claude's local `<synthetic>` marker
are not allowed to emit `usage` events, and usage entries with all token/cache
and dollar fields at zero are dropped. Synthetic text can still stream when it
represents partial local output, but it must not create `<synthetic>` rows in
the daily usage ledger.

When a `.claude/plans/` write completes in plan mode, the streaming route may emit a synthetic `ExitPlanMode` approval before Claude's transcript flushes the real `ExitPlanMode` tool event. If the real transcript event arrives later, the route uses it to flush any deferred approval input and then suppresses the duplicate plan card so an already-approved plan cannot reopen after the final response.

`sendInput(text)` maps live responses back into the PTY. For `AskUserQuestion`, the controller chooses the numbered option when the user's text matches an option label/value, including object-shaped options with `label` fields, otherwise it sends the raw text. Option selection waits briefly before sending arrow/Enter keystrokes so the interactive question menu is ready even when the question card came from `PreToolUse` before the transcript flushed. Current real Claude Code question menus are option-driven, so browser typed-input coverage verifies option-label-to-menu-index mapping rather than relying on arbitrary free-text `AskUserQuestion` payloads. `abort()` sends Escape to stop the active turn. Because transcript parsing is private-API dependent, the adapter is version-gated by compatibility warnings rather than assumed stable across arbitrary Claude CLI releases.

**Goals:** `setGoalObjective()` sends `/goal <objective>` through the interactive PTY stream. `getGoal()` reads the transcript JSONL and parses the latest goal attachment with `backend: 'claude-code-interactive'`. `clearGoal()` sends `/goal clear` through an idle interactive stream, treats Claude's local-command stdout `Goal cleared` transcript marker as the completion signal, and fails if that marker is not observed before timeout or stream completion because current Claude Code clears can finish without a normal assistant `Stop`/`turn_duration` completion. The route rejects clear while a Claude Code or Claude Code Interactive stream is active. Pause/resume intentionally throw unsupported errors, matching Claude Code.

### KiroAdapter (`src/services/backends/kiro.ts`)

**Metadata:** `id: 'kiro'`, capabilities: `thinking: true, planMode: false, agents: true, toolActivity: true, userQuestions: false, stdinInput: false, oneShotMediaInput: { image: ['explicit-attachment'] }`. `resumeCapabilities` reports active-turn resume as unsupported and later-session resume as supported via `external_session` + `session/load`. Exposes a hardcoded `models` array so the selector renders immediately on page load (Kiro's ACP `session/new` response also carries a model list, but that's only available after the first message — reading it lazily caused the dropdown to appear empty and then pop in "after the fact"). The hardcoded list mirrors the customer-usable catalog advertised by Kiro CLI 2.14.2 plus the explicitly requested internal `claude-fable-5` preview. `auto` and Claude-family Kiro models declare image input support; GPT and open-weight Kiro models with unconfirmed media behavior declare text-only capabilities so KB image conversion fails closed instead of assuming vision:

| ID | Family | Cost Tier | Default |
|---|---|---|---|
| `auto` | router | medium | ✓ |
| `claude-opus-5` | opus | high | — |
| `claude-sonnet-5` | sonnet | medium | — |
| `claude-opus-4.8` | opus | high | — |
| `gpt-5.6-sol` | gpt | high | — |
| `gpt-5.6-terra` | gpt | medium | — |
| `gpt-5.6-luna` | gpt | low | — |
| `claude-opus-4.7` | opus | high | — |
| `claude-opus-4.6` | opus | high | — |
| `claude-opus-4.5` | opus | high | — |
| `claude-sonnet-4.6` | sonnet | medium | — |
| `claude-sonnet-4.5` | sonnet | medium | — |
| `claude-sonnet-4` | sonnet | medium | — |
| `claude-fable-5` | fable | high | — |
| `claude-haiku-4.5` | haiku | low | — |
| `deepseek-3.2` | other | low | — |
| `minimax-m2.5` | other | low | — |
| `minimax-m2.1` | other | low | — |
| `glm-5` | other | low | — |
| `qwen3-coder-next` | other | low | — |

No `supportedEffortLevels` — Kiro does not expose effort tuning. `claude-fable-5` is visibly labeled as an internal development preview that must not be used with customer data, ITAR, or PII. When Kiro adds or removes models upstream, update this list manually.

**Integration protocol:** ACP (Agent Client Protocol) — JSON-RPC 2.0 over stdin/stdout via `kiro-cli acp`.

**Model selection:** After session setup (`session/new` or `session/load`), calls `session/set_model({ sessionId, modelId })` if `options.model` is set. Non-fatal — continues with default model on failure. Model can be changed mid-session without process restart (unlike Claude Code).

**ACP process lifecycle:** Lazy spawn + idle timeout + transparent recovery.
- First message → spawn `kiro-cli acp` → `initialize` handshake → `session/new(cwd)` → **yield `external_session` stream event** → `[session/set_model]` → `session/prompt`
- Subsequent messages → reuse process → `[session/set_model]` → `session/prompt`
- Idle timeout (configurable via `KIRO_ACP_IDLE_TIMEOUT_MS` env var, default 1 hour) → kill process. The timer resets on every ACP notification received during a turn, so long-running multi-agent runs don't get killed mid-flight; "idle" means literally no activity from the app-server, not "time since last user message".
- Next message after timeout → respawn → `initialize` → `session/load(sessionId, cwd)` → **drain replayed notifications** → `session/prompt`

**Stream termination:** Empirically, Kiro holds the `session/prompt` JSON-RPC response until the turn is fully done — after all subagents, tool calls, permission requests, and streaming chunks complete. The response body's `stopReason` (`end_turn` | `cancelled` | `refusal` | `max_tokens`) IS the end-of-turn signal; Kiro does **not** emit a `session/update` with `sessionUpdate: 'turn_end'` on the ACP channel. The adapter calls `AcpClient.stopNotifications()` immediately when the `session/prompt` response resolves (same on `.catch()`), which ends the notification iterator and the stream loop exits with a `done` event. The `turn_end` branch in the notification handler is kept as defensive handling in case Kiro ever starts emitting it.

**Abort handling:** Kiro active-turn resume is unsupported, so a user abort is treated as a hard boundary for the per-conversation ACP process. The adapter best-effort sends `session/cancel`, then stops notification iteration, kills the active `kiro-cli acp` process, and removes it from the process map. This prevents the next user message from reusing a client that still has the aborted `session/prompt` response or notification iterator attached. The next send respawns ACP, rehydrates the persisted `externalSessionId` via `session/load`, drains replayed notifications, and sends a fresh `session/prompt`.

**`session/load` replay handling:** Per the ACP spec, `session/load` streams the full prior session history as `session/update` notifications before returning. The adapter's `AcpClient.notificationQueue` buffers these alongside any future notifications, and the notification consumer loop doesn't start until after `session/prompt` is sent. To prevent the replayed `agent_message_chunk` frames from being consumed as text for the current turn (which would concatenate every prior assistant response into the new reply), `AcpClient.drainNotifications()` is called immediately after the `session/load` promise resolves. The drain count is logged.

If `session/load` rejects with a missing-session style error, the adapter writes a session-recovery snapshot, creates a fresh Kiro ACP session, yields the friendly `session_recovery` event plus the new `external_session`, and prefixes the first `session/prompt` sent to that new ACP session with the mandatory snapshot-read instructions before the current user request. Other `session/load` failures still surface as stream errors.

**Session mapping:** Agent Cockpit session IDs map to Kiro ACP session IDs via in-memory `sessionMap`. Immediately after `session/new` returns, the adapter also yields an `external_session` `StreamEvent` carrying the Kiro session ID. `processStream` consumes that event and calls `chatService.setExternalSessionId(convId, id)`, which writes it to the active `SessionEntry.externalSessionId` on disk. On the next turn after a cockpit server restart, `SendMessageOptions.externalSessionId` carries the persisted ID back into the adapter; the rehydrate branch puts it into the fresh in-memory `sessionMap` and uses it for `session/load`. Without this, the in-memory map would be empty on restart and the adapter would reject the next turn with `"No Kiro session ID available for this conversation"`.

**Tool name normalization:** Kiro uses lowercase tool names (`read`, `shell`, `delegate`, etc.). The adapter normalizes to Agent Cockpit display names (Read, Bash, Agent, etc.) via `extractKiroToolDetails()`.

**Thinking tool:** Kiro's `thinking` tool is special-cased — output is emitted as `ThinkingEvent` (displayed in thinking UI) rather than `ToolActivityEvent`.

**Permission handling:** All `session/request_permission` messages are auto-approved with `allow_always`.

**Usage tracking:** Kiro's `_kiro.dev/metadata` notifications are parsed for `credits` (accumulated) and `contextUsagePercentage` (snapshot, overwritten each update). These are persisted on the conversation and session `Usage` objects. Kiro metadata events that include `credits` are also recorded in the daily usage ledger under the `kiro` backend so the pricing estimator can apply the catalog's credit overage value; metadata events without credits still skip the ledger to avoid creating context-only rows. The frontend header's per-CLI chip surfaces the context percentage for `kiro` (see `chip-renderers.jsx` in spec-frontend). Because the shared `addToUsage` helper only overwrites `contextUsagePercentage` when the incoming source includes it, both `updateConversationBackend` and `resetSession` explicitly clear the field on the conversation entry (and `updateConversationBackend` also clears it on the active session) so a stale Kiro value cannot leak into a subsequent Claude Code / generic-backend chip.

**ACP error diagnostics:** `AcpClient` rejects pending requests with an `Error` enriched with the JSON-RPC `error.code` (as a numeric `code` property) and `error.data` (preserved as-is). Both `_acpOneShot` and the streaming `sendMessage` path format a `[code=N] | data: <json>` suffix into the rejection / terminal stream error / log message (data is JSON-stringified and clamped to 500 chars). A streaming `session/prompt` rejection yields a backend `error` event before `done` so the frontend shows a durable stream error instead of an empty assistant turn. This is critical for diagnosing upstream-model rejections like `-32603 Internal error`, where the JSON-RPC `data` field carries the actual reason ("Prompt is too long", token counts, etc.) that the bare `message` discards.

**One-shot LLM calls (`runOneShot`, `generateTitle`, `generateSummary`):** All three callers funnel through one private helper, `_acpOneShot(prompt, { model?, timeoutMs? })`, which speaks ACP via an **ephemeral** `kiro-cli acp` process — separate from any per-conversation ACP process — so one-shot calls never pollute streaming session state. The flow: spawn `kiro-cli acp` → `initialize` → `session/new({ cwd, mcpServers })` → optional `session/set_model({ modelId })` → `session/prompt`. Permission requests are auto-approved with `{ outcome: 'selected', optionId: 'allow_always' }`. The buffer rule for collecting the assistant's final answer is: append `agent_message_chunk` text only when no tool is currently active, **clear** the buffer on each `tool_call`, and remove the tool from the active set on `tool_call_update`. This discards any pre-tool reasoning ("Let me read the image first.") and retains only the post-tool final answer, exactly as `agent_message_chunk` text. The process is killed on `session/prompt` resolution, on timeout (`timeoutMs`, default 60s; `generateTitle`/`generateSummary` use 30s), or on spawn error. `generateTitle` and `generateSummary` truncate the result (80 chars / 200 chars) and fall back gracefully if kiro-cli is not installed or not authenticated. ACP is used uniformly because the legacy `kiro-cli chat --no-interactive` path interleaves tool-call narration (`Reading images: …`, ` (using tool: …)`, ` ✓ Successfully …`, ` - Completed in Xs`) inline with the answer text whenever the agent decides to call a tool — and parsing that back out is fragile and CLI-version-dependent. ACP gives us structurally distinct frame types so no string parsing is required.

**Image content-block attach (`collectExplicitImageContentBlocks` / `collectImageContentBlocks`):** Before sending `session/prompt`, `_acpOneShot` prefers explicit `RunOneShotOptions.attachments` and converts image attachments into ACP `{ type: 'image', mimeType, data: <base64> }` content blocks alongside the existing `{ type: 'text' }` block (capped at 5 attachments). For compatibility with existing callers, when no explicit `attachments` array is present it falls back to scanning `workingDir` for image files (`.png`/`.jpg`/`.jpeg`/`.gif`/`.webp`) whose basename appears in the prompt text. This sidesteps Kiro's `fs_read` Image-mode path, which base64-inlines image bytes into the conversation transcript and overflows the upstream model's prompt budget — observed as JSON-RPC `-32603 Internal error: Prompt is too long` even after KB ingestion downscaled the image to fit Kiro's documented 10 MB attachment cap. The basename fallback uses **token-boundary** matching (`basenameAppearsAsToken`), not loose `String.includes`: a candidate matches only when the surrounding characters are not filename characters (`[A-Za-z0-9._-]`). This is required because filename chars flow into each other — e.g. `foo.png` is a substring of `foo.png.ai.png`, so naive `includes` would attach both files when only the `.ai.png` sibling is the intended target, blowing past Kiro's 10 MB attachment cap and re-triggering the same `-32603` error. KB image conversion and chat OCR now pass explicit image attachments; the basename scan remains only as a compatibility fallback. If `workingDir` is undefined or unreadable and no explicit attachment is present, the helper returns no blocks — the original text-only `session/prompt` shape is preserved.

**Bedrock-safe re-encode on Kiro attach (`pngHasAlpha` / `reencodeForKiro` / `KIRO_MAX_LONG_EDGE_PX = 1568`):** Before base64-encoding any image attachment, `collectImageContentBlocks` calls `reencodeForKiro(buf)` which loads the image through `@napi-rs/canvas` and re-encodes to JPEG@92 over a white background when **either** of two Bedrock-parity gates triggers: (1) **alpha channel present** — `pngHasAlpha` inspects the IHDR color-type byte at offset 25 and returns true for color types 4 (grayscale + alpha) or 6 (RGBA), since Bedrock's Opus 4.7 deployment rejects RGBA inputs upstream; (2) **long edge exceeds `KIRO_MAX_LONG_EDGE_PX = 1568`** — KB ingestion's `MAX_LONG_EDGE_PX = 2576` is sized for Opus 4.7 on the Anthropic API, but Bedrock's Opus 4.7 has a documented parity gap and rejects images at that resolution with `ValidationException` (wrapped as JSON-RPC `-32603 Internal error`); 1568 px is the prior-Opus limit which Bedrock has had longer to support. When triggered, the helper proportionally downscales while preserving aspect ratio, flattens alpha onto white, and emits JPEG (which has no alpha channel) — the resulting content block's `mimeType` flips to `image/jpeg`. When neither gate fires (in-range RGB image, or any non-image format), `reencodeForKiro` returns `null` and the caller sends the original bytes unchanged. A cheap pre-flight `buf.length < 64` short-circuit skips the canvas decoder for synthetic test buffers and obviously-malformed files. If `napiCanvas.loadImage` throws (corrupt or unsupported source), the helper also returns `null` and the original bytes are sent as-is. This is a Kiro-only concession: KB ingestion's `MAX_LONG_EDGE_PX = 2576` is preserved unchanged for the Anthropic-API path used by Claude Code.

### CodexAdapter (`src/services/backends/codex.ts`)

**Module ownership:** `codex.ts` is the stable public facade and owns `CodexAdapter` orchestration: metadata, stream setup, thread start/resume/recovery, stale server-request handling, goal polling, and compatibility re-exports. Focused sibling modules own the implementation details: `codexRuntime.ts` (CLI runtime/profile resolution, execution policy, MCP/service-tier config args, config directory helpers, shared spawn constants), `codexProtocol.ts` (hand-typed JSON-RPC subset, `CodexAppServerClient`, stale request responses), `codexEvents.ts` (ThreadItem/tool mapping and turn/subagent ownership helpers), `codexStreamDispatch.ts` (shared chat/goal notification dispatch; see [ADR-0089](adr/0089-keep-codex-stream-dispatch-in-a-focused-module.md)), `codexArtifacts.ts` (image artifact discovery), `codexAttachments.ts` (conversation audio upload resolution), `codexUsage.ts` (usage derivation and pricing-tier tagging), `codexModels.ts` (fallback/discovered model normalization and turn-start params), `codexExec.ts` (one-shot `codex exec`), and `codexProcess.ts` (per-conversation app-server process manager). Existing callers should continue importing `CodexAdapter`, `resolveCodexCliRuntime`, and the unit-tested compatibility helpers from `src/services/backends/codex`.

**Metadata:** `id: 'codex'`, capabilities: `thinking: true, planMode: false, agents: true, toolActivity: true, userQuestions: true, stdinInput: true, oneShotMediaInput: { image: ['native-file-tool'] }, goals: { set: true, clear: true, pause: true, resume: true, status: 'native' }`. `resumeCapabilities` reports active-turn resume as unsupported and later-session resume as supported via `external_session` + `thread/resume`. The `agents` capability covers Codex's `collabAgentToolCall` ThreadItem (an opaque single-card MVP — see "Subagents" below); `userQuestions` covers the EXPERIMENTAL `item/tool/requestUserInput` request (see "User questions" below); `goals` covers the Codex thread-goal RPCs surfaced through the desktop composer (see "Thread goals" below and [ADR-0032](adr/0032-use-codex-thread-goals-for-goal-mode.md)). Models are discovered dynamically through `model/list` with hidden entries excluded. The fallback catalog covers the visible Codex 0.177.3 models `gpt-6.3-astra` (default), `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-6.1-terra`, `gpt-6.1-sol`, `gpt-6-astra`, `gpt-6-sol`, `gpt-6-luna`, and `gpt-5.6-luna`. It also retains older fallback entries for existing profiles and conversations. Fallback GPT-6 models advertise efforts from `low` through `ultra`, except GPT-6 Luna, which tops out at `max`. GPT-5.6 Sol/Terra also advertise through `ultra`, GPT-5.6 Luna through `max`, and the older fallback entries through `xhigh`. The fallback remains available when the CLI is missing or discovery fails. The constructor kicks off `_refreshModels()` once at construction using the server-configured Codex runtime; under Jest (`process.env.JEST_WORKER_ID` is set) the refresh is skipped so unit tests don't spawn real processes. `getMetadata({ cliProfile })` refreshes and returns a profile-specific model catalog, cached by the resolved Codex runtime key; server-configured models continue to use the existing `metadata.models` cache. Streaming and one-shot effort filtering use the cached catalog for the selected profile when available, otherwise the fallback list. Dynamic model discovery maps Codex's `supportedReasoningEfforts[].reasoningEffort` (or debug-style `supported_reasoning_levels[].effort`) into the shared `supportedEffortLevels` field, including Codex protocol-only `none`, `minimal`, and `ultra` when a model advertises them.

**Chat attachments:** Codex uses its native file/image tool path for image input. The Spark fallback is text-only. Live discovery maps advertised audio input from `Model.inputModalities`. For a model that advertises audio, the adapter sends WAV, MP3, M4A, WebM, and Ogg uploads as `localAudio` inputs on `turn/start`. It resolves them against the conversation upload directory. Prose paths and models without discovered audio support keep the existing text file-reference behavior. The thread-start and resume responses supply the effective model for audio selection and usage pricing when the conversation inherits the CLI's default. CLI 0.177.3 was checked with `codex app-server --enable goals generate-ts` for `Model.inputModalities`, `UserInput.localAudio`, and the thread responses' `model` field.

**Integration protocol:** Codex App Server (JSON-RPC 2.0) over stdin/stdout via `codex app-server --enable goals`. The protocol is documented inline in the OpenAI codex repo and ships TypeScript types via `codex app-server generate-ts --out <DIR>`. The adapter hand-types only the request/response/notification shapes it actually uses to avoid vendoring 400+ generated files; drift is checked manually by re-running the generator and diffing. Wire-shaped ownership is intentionally split by concern: `codexProtocol.ts` owns the JSON-RPC client, thread/turn/goal/user-input request-result interfaces, and stale request responses; `codexEvents.ts` owns `CodexThreadItem` plus item/tool and ownership extraction; `codexModels.ts` owns model-list response entries; `codexStreamDispatch.ts` consumes notification methods and params for behavior but does not define a broad generated protocol surface. App-server goal RPCs require `initialize({ capabilities: { experimentalApi: true } })`, so every app-server process uses that capability even when the current turn is a normal message.

**Auth model:** A server-configured Codex profile leaves `CODEX_HOME` unset, so Codex authenticates via the server user's default `~/.codex/auth.json` — written by `codex login` (ChatGPT OAuth) or `codex login --api-key` (API-key billing). A Codex profile with `configDir` maps that directory to `CODEX_HOME` for every spawned Codex process, isolating auth, config, sessions, rollout storage, plugins, skills, and MCP collision reads under that directory. `cliProfile.env` is merged into the spawned process environment, then `configDir` wins by setting `CODEX_HOME` after the merge; `cliProfile.command` overrides the executable (`codex` by default). The adapter never imports `@openai/codex-sdk` because that path requires API-key billing and would break ChatGPT subscription users. Both `codex app-server` (streaming and plan usage) and `codex exec` (one-shot) read the same profile-selected `auth.json`, so subscription and API-key users work identically.

**App-server process lifecycle:** Lazy spawn + idle timeout + transparent recovery, mirroring Kiro. `CodexAppServerProcessManager` in `codexProcess.ts` owns spawn/reuse/respawn, app-server initialization, idle timers, per-conversation process entries, and `lastTotalTokens` usage-dedupe state; `CodexAdapter` owns thread start/resume/recovery on top of that process.
- First message or first goal → spawn `codex app-server --enable goals` → `initialize({clientInfo, capabilities: { experimentalApi: true }})` → `thread/start({cwd, approvalPolicy, sandbox, experimentalRawEvents: false, persistExtendedHistory: false, model?, developerInstructions?})` → **yield `external_session` stream event** → `turn/start({threadId, input, model?, effort?})` for messages or `thread/goal/set({threadId, objective, status: 'active'})` followed by a goal-owned `turn/start({threadId, input: [{ type:'text', text:'Work on this active goal...' }], model?, effort?})` for goals.
- Subsequent messages → reuse process → drain queued stale notifications, inspect `thread/read({ includeTurns: true })` for an orphaned `inProgress` turn, interrupt that orphan with `turn/interrupt` when one is found, then `turn/start`.
- Idle timeout (configurable via `CODEX_IDLE_TIMEOUT_MS`, default 10 min) → SIGTERM → cleanup. The timer resets on every JSON-RPC notification received during a turn so long-running multi-agent runs don't get killed mid-flight; "idle" means literally no activity from the app-server, not "time since last user message".
- Next message or goal action after timeout → respawn → `initialize` → `thread/resume({threadId, cwd, approvalPolicy, sandbox, excludeTurns: true, persistExtendedHistory: false, model?})` → drain replayed notifications, rejecting any queued server-to-client requests instead of approving them → `turn/start` or goal RPC. If `thread/resume` fails (for example Codex reports no rollout/session for the persisted thread id), the adapter writes a session-recovery snapshot, yields the friendly `session_recovery` event, falls back to a fresh `thread/start`, and prefixes the next `turn/start` input with the mandatory snapshot-read instructions so the new native thread reconstructs prior context from Agent Cockpit's transcript.
- Process reuse is keyed by conversation id, MCP-server hash, and Codex profile runtime key. Changing the selected profile before an empty session starts forces a new `app-server` process; mid-session profile switching is blocked at the route layer.

**Execution policy:** `approvalPolicy` and `sandbox` default to `never` and `danger-full-access` so Codex runs as a trusted local agent inside Agent Cockpit. `server.ts` passes `config.CODEX_APPROVAL_POLICY` and `config.CODEX_SANDBOX_MODE` into `CodexAdapter`; `src/config/index.ts` reads them from the matching environment variables and validates them against Codex's CLI values (`untrusted`, `on-failure`, `on-request`, `never` for approval policy; `read-only`, `workspace-write`, `danger-full-access` for sandbox). `codexRuntime.ts` owns the shared security-param and invocation-arg helpers used by both app-server threads and one-shot exec. The default starts interactive Codex threads with full elevated permissions and makes `codex exec` one-shots use `--dangerously-bypass-approvals-and-sandbox`. Restricted deployments can set stricter env values such as `CODEX_APPROVAL_POLICY=on-request` and `CODEX_SANDBOX_MODE=workspace-write`; non-default restricted one-shots pass explicit `--ask-for-approval` / `--sandbox` flags. See [ADR-0062](adr/0062-default-codex-to-full-local-access.md) for the deployment-level policy decision.

**Turn input:** Codex's `turn/start` expects an array of typed input items: `[{ type: 'text', text: <message>, text_elements: [] }]`. The cockpit currently sends a single text element; image attachments and other element types are not surfaced through the cockpit UI. When the selected Codex model declares the requested `effort` in `supportedEffortLevels`, the adapter passes it as `turn/start.effort`. Unsupported or missing efforts are omitted so existing conversations without a stored effort continue to use Codex's model default.

**Turn ownership:** Codex app-server notifications and server-to-client requests are turn-owned. For normal chat streams, the `turn/start` response is the authoritative source of the active parent `turnId`; `turn/started` is accepted only as a duplicate runtime notification for that same id. Current-thread `thread/goal/updated` and `thread/goal/cleared` notifications in normal chat streams are forwarded as side-channel goal state and never alter active turn ownership. For goal streams, `thread/goal/updated.turnId` may also duplicate the goal-owned runtime turn id. The adapter extracts turn ownership from `params.turnId` or `params.turn.id` and drops any text, thinking, tool activity, tool outcomes, artifacts, token usage, errors, request-user-input, or completion event whose `threadId` and `turnId` do not match the active parent turn. Stale command/file approvals are answered with `{ decision: 'cancel' }`, stale permissions and user-input requests receive JSON-RPC errors, and legacy v1 approvals are aborted when drained before a new run. Child-thread tool events are allowed only after a current parent-turn `spawnAgent` item records the child `threadId`; stale child events cannot populate that map because stale parent items are dropped before `recordSpawnAgentReceivers()` runs. This rule is captured in [ADR-0055](adr/0055-own-codex-app-server-events-by-turn.md).

**Turn termination:** Codex emits a `turn/completed` notification when the turn finishes. The notification includes per-turn token usage (`thread/tokenUsage/updated` arrives separately). On a matching parent-thread and active-turn `turn/completed`, the stream loop yields a `done` event and stops the notification iterator. Stale completions and child-thread completions are ignored. Goal streams also treat a matching terminal `thread/goal/updated` (`status: 'complete'` or `'budgetLimited'`) as terminal, because Codex can finish a native goal and omit the matching `turn/completed`; this prevents an achieved/budget-limited goal from leaving the cockpit stream and composer stuck in running state. While a goal stream is open, the adapter also polls `thread/goal/get` once per second. If polling discovers terminal native goal state before any matching notification arrives, the stream follows the same terminal path and, when no assistant text has appeared, starts the follow-up report turn described below. `turn/interrupt({threadId, turnId})` is the abort path.

**Thread goals:** Codex goals are enabled by app-server's `goals` feature flag and require the experimental API capability at initialize time. The adapter exposes `getGoal`, `setGoalObjective`, `resumeGoal`, `pauseGoal`, and `clearGoal` on top of `thread/goal/get`, `thread/goal/set`, and `thread/goal/clear`.

Codex goal state is normalized to the backend-neutral `ThreadGoal` shape with `backend: 'codex'`, `source: 'native'`, and `supportedActions: { clear: true, pause: true, resume: true, stopTurn: true }`. Codex-native fields are preserved:

```ts
{
  backend: 'codex';
  threadId: string;
  objective: string;
  status: 'active' | 'paused' | 'budgetLimited' | 'complete';
  supportedActions: { clear: true; pause: true; resume: true; stopTurn: true };
  source: 'native';
  tokenBudget: number | null;
  tokensUsed: number;
  timeUsedSeconds: number;
  createdAt: number;
  updatedAt: number;
}
```

`setGoalObjective(objective, options)` resolves or creates the Codex thread using the same `_resolveThread` path as normal streaming, then calls `thread/goal/set({ threadId, objective, status: 'active' })`. `resumeGoal(options)` calls `thread/goal/set({ threadId, status: 'active' })` without changing the objective. After the native goal state is set, both methods explicitly start a goal-owned Codex turn. New goals send a text input shaped as "Work on this active goal and report the result in this chat" plus the objective; resumes without an objective send "Continue working on the active goal and report the result in this chat." That explicit turn is what produces normal `item/agentMessage/delta` output, so `processStream` can persist the goal result as an assistant message in the transcript instead of only showing lifecycle cards. The selected model and supported effort are passed through exactly like normal chat turns. If Codex sends a terminal goal update before any assistant text is emitted, the adapter treats that terminal update as closing the goal turn, clears the active turn id, and starts one follow-up report turn in the same thread with "The goal has completed, but no final report was emitted..." so the transcript still receives a final assistant report when Codex separates goal completion from chat output.

Both methods return `{ stream, abort, sendInput }` and the route attaches that stream through the normal `StreamJobSupervisor` + `processStream` path. The stream yields `external_session` and `backend_runtime` when applicable, forwards current-thread `thread/goal/updated` as `goal_updated`, forwards current-thread `thread/goal/cleared` as `goal_cleared`, and uses the goal-owned `turn/start` response to establish the active goal turn before forwarding turn-scoped text, usage, tool, error, or completion events. Current Codex notifications may carry the turn id as `params.turn.id`, so the adapter accepts both `params.turnId` and `params.turn?.id`.

Normal `sendMessage` streams also forward current-thread native goal state: `thread/goal/updated` becomes `goal_updated` and `thread/goal/cleared` becomes `goal_cleared`. These frames keep the composer-adjacent goal strip live when Codex starts, updates, completes, or clears a goal during an ordinary assistant turn. They are not turn-termination signals in normal chat streams; matching parent `turn/completed` or terminal errors still own normal chat stream completion.

`pauseGoal(options)` calls `thread/goal/set({ threadId, status: 'paused' })` and returns the updated goal. `clearGoal(options)` calls `thread/goal/clear({ threadId })`. Pause and clear are state mutations, not abort operations: they reuse an already-running app-server process when one exists and do not call `turn/interrupt` or detach the active stream. If no stream is active, the chat route sends the corresponding goal WebSocket frame itself so connected clients still update. Route-level set/pause/resume/clear actions and terminal stream goal statuses are also persisted as system `goalEvent` messages, so Codex goal objectives/results remain visible even when the native goal run produces no assistant text.

The adapter preserves Codex's `budgetLimited` status and budget-related fields when Codex returns them, but Agent Cockpit v1 does not send token budget parameters and the desktop composer does not expose token budget controls.

**Token usage (`thread/tokenUsage/updated`):** The notification carries `{ total, last, modelContextWindow }`, where `last` is the just-finished API call and `total` is the running cumulative across the thread. Both `total.inputTokens` and `last.inputTokens` include the cached portion of the prompt (Codex re-sends the full conversation history every turn, mostly as cache reads). The cockpit's `deriveCodexUsage()` helper, implemented in `codexUsage.ts` and re-exported from `codex.ts`, maps the notification to a cockpit `Usage` event using *only* the `last` counters: `inputTokens = max(0, last.inputTokens − last.cachedInputTokens)` (fresh, uncached input — same semantics as Anthropic's `input_tokens`, so it accumulates meaningfully via the chatService `+=` aggregator), `outputTokens = last.outputTokens`, `cacheReadTokens = last.cachedInputTokens`, and `contextUsagePercentage = round(last.totalTokens / modelContextWindow × 100)`. Using `last.totalTokens` (not `total.totalTokens`) is essential — context % is a snapshot of *this turn's* window utilization, capped at 100%; using cumulative caused 1000%+ readings on long sessions.

**Duplicate usage filter:** After turn ownership passes, Codex can still re-emit a `thread/tokenUsage/updated` notification at a later boundary that mirrors the prior turn's final state byte-for-byte (same `last`, same `total`). Without filtering, the chatService `+=` aggregator double-counts one turn's worth of tokens at every transition — sessions with N turns end up showing roughly (N−1) extra "fresh inputs" stacked on top of the real total. The stream handler tracks `entry.lastTotalTokens` on `CodexProcessEntry` (per-conversation, persists across user-message turns within the same `app-server` process) and drops the notification when `tokenUsage.total.totalTokens` matches the previous emitted value. Genuine intra-turn updates always advance the cumulative total, so the filter never suppresses a real event.

**Mid-turn input (`sendInput`):** The `sendInput(text)` callback returned from `sendMessage()` routes input one of two ways depending on per-turn state:
- **If a `tool/requestUserInput` is pending** (see "User questions" below), the adapter responds to that JSON-RPC request with `{answers: {<firstQuestionId>: {answers: [text]}}}` and clears the pending state. The cockpit only surfaces the first question, so only that question's id receives the user's text — the server tolerates partial answers (its `HashMap` is unconstrained on the wire).
- **Otherwise**, the adapter issues a fire-and-forget `turn/steer({threadId, input: [{ type: 'text', text }], expectedTurnId})` request, appending the text to the currently in-flight turn (the model receives it as part of the same turn rather than starting a new one). `expectedTurnId` is required by the protocol; the adapter passes the tracked `turnId` so the server rejects stale UI input rather than silently applying it to a turn the user didn't intend.

Guards on both paths: no-op when (a) the turn has been aborted, (b) `text` is empty/non-string, or (c) the client/threadId state hasn't been populated yet. `turn/steer` rejections are logged via `console.warn` and otherwise swallowed so a stale steer never crashes the stream.

**Approvals:** Codex uses server-to-client JSON-RPC requests (not notifications) for approvals — `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, and `item/permissions/requestApproval`. The adapter auto-approves these only when the request belongs to the active parent turn or a child thread already mapped from that parent turn:
- `commandExecution` / `fileChange` → `{ decision: 'acceptForSession' }`
- `permissions` → `{ scope: 'session' }`

Stale command/file approvals are canceled, stale permissions requests are rejected with a JSON-RPC error, and drained legacy approvals are aborted. A stale request is never approved under a later user message.

Other server-side requests we do **not** answer (we reply with rejection so the turn doesn't hang on UI we don't expose):
- `mcpServer/elicitation/request` — MCP server elicitations
- `item/tool/call` — out-of-protocol dynamic client-side tool calls

**User questions (`item/tool/requestUserInput`):** EXPERIMENTAL, API v2 only. The server pauses the turn and sends a JSON-RPC request with `{threadId, turnId, itemId, questions: [{id, header, question, isOther?, isSecret?, options?}]}`. The adapter accepts the request only when its thread/turn ownership matches the active stream, records `{reqId, itemId, turnId, questions}` in per-turn `pendingUserInput` state, and yields a `tool_activity` event with `tool: 'AskUserQuestion'`, `isQuestion: true`, and `questions` reshaped for the cockpit's `pendingInteraction` UI (`{question, options}` per entry, where each option is `{label, description}`). When the user answers, `sendInput()` (see above) responds to the request with `{answers: {<firstQuestionId>: {answers: [text]}}}` and clears the pending state. If the server cancels the pending request (e.g. on turn interrupt) it emits `serverRequest/resolved` with the same `requestId`, and the dispatch clears `pendingUserInput` only when that pending request belongs to the active turn so a stale `sendInput()` doesn't try to respond to a dead request. Multi-question requests aren't surfaced — the cockpit's UI is single-question, matching Claude Code's behavior; the unanswered questions are omitted from the response and the server tolerates the partial answer.

**Tool name normalization:** Codex thread items are typed (`type: 'commandExecution' | 'fileChange' | 'mcpToolCall' | 'dynamicToolCall' | 'webSearch' | 'imageView' | 'imageGeneration' | 'collabAgentToolCall' | 'agentMessage' | 'reasoning' | 'plan' | …`), not named. `codexEvents.ts` dispatches on `item.type` via `extractCodexToolDetails()` and `ITEM_TYPE_TO_TOOL`. For `mcpToolCall` and `dynamicToolCall` the actual tool name on the item is preserved verbatim.

**Image generation artifacts:** Codex `imageGeneration` items still emit an `ImageGen` tool card, and on `item/completed` `codexArtifacts.ts` also tries to produce a backend-neutral `artifact` event. It first searches the completed item for a base64 image payload (`result`, `image`, `data`, `base64`, `b64_json`, `content`, or nested equivalents, including image data URLs). If the protocol item does not carry bytes, it searches for an existing image path in the item and then falls back to the selected profile's `CODEX_HOME/generated_images/**/{item.id}.png` layout. The artifact event carries `dataBase64` or `sourcePath`, `filename`, `mimeType`, `title: 'Generated image'`, and `sourceToolId: item.id`; `processStream` copies/decodes it into the conversation artifacts dir so a first-turn generated image displays even when Codex's final assistant text is empty.

**Subagents (`collabAgentToolCall`):** Codex emits `collabAgentToolCall` ThreadItems on the parent connection whenever the parent thread invokes a child via the collab protocol. The item shape is `{ id, tool, status, senderThreadId, receiverThreadIds, prompt?, model?, agentsStates }`, where `tool` is one of `spawnAgent | sendInput | resumeAgent | wait | closeAgent`, item-level `status` is `inProgress | completed | failed`, and per-receiver lifecycle (`pendingInit | running | interrupted | completed | errored | shutdown | notFound`) lives in `agentsStates`, keyed by child thread id. Each call is rendered as a top-level cockpit Agent card (`tool: 'Agent'`, `isAgent: true`, `subagentType: <op>`, `description` derived from the operation kind plus prompt preview). Outcome derivation: a receiver `errored` / `notFound` state surfaces as a card error even when the call's item-level `status` is `completed`, so subagent failures don't silently render green.

**Child-thread demultiplexing:** Every `item/*` and `item/*/delta` notification from `codex app-server` carries `threadId` and `turnId` at the params envelope (alongside the `item` object) — this is not stated in the README and was verified by capturing raw JSON-RPC traffic. The adapter maintains a per-stream `Map<childThreadId, topLevelCallId>` (`subagentByThreadId`) that's populated whenever a current parent-turn `collabAgentToolCall(spawnAgent)` reaches `item/completed` with non-empty `receiverThreadIds[]`: each child threadId is recorded against the spawning call's id. Grand-children (a child thread that itself spawns) flatten to the same top-level call id since the cockpit UI nests one level deep — when the sender threadId is already in the map, the new receivers inherit its top-level call id rather than the nested call's id. Subsequent `item/started` notifications from a mapped child thread are tagged with `parentAgentId: <topLevelCallId>` on the emitted `tool_activity` event so the existing UI nesting (used by Claude Code and Kiro via `parentAgentId`) attributes the activity to the right Agent card. Child-thread `agentMessage` and `reasoning` deltas are dropped because the cockpit UI has no place to render per-child message/thinking streams under an Agent card; the child's final summary surfaces via `agentsStates[childTid].message` on the closing wait/closeAgent collabAgentToolCall and is rendered as the Agent card's outcome. The demux and ownership helpers (`extractCodexThreadId`, `extractCodexTurnId`, `eventBelongsToActiveParentTurn`, `recordSpawnAgentReceivers`, `lookupParentAgentId`, `eventIsFromChildThread`, `isParentTurnCompleted`) live in `codexEvents.ts` and are re-exported from `codex.ts` for unit testing.

**Per-thread turn lifecycle:** `turn/completed` (and `turn/failed`) is emitted **once per thread** during a multi-agent run — each child has its own turn lifecycle, and the parent's `turn/completed` arrives last (after the parent finishes synthesizing its final summary from the children's results, sometimes ~10s after the first child's `turn/completed`). The dispatch filters via `isParentTurnCompleted(params, state.threadId, activeTurnId)`: it only marks the cockpit turn as ended when `params.threadId === state.threadId` (the parent thread) and `params.turnId` / `params.turn.id` matches the active parent turn. If `activeTurnId` is omitted by a legacy caller, the helper preserves its old thread-only behavior for unit tests and single-thread compatibility. Without this filter, the cockpit would close the notification stream on a stale or child `turn/completed`, and a follow-up turn could surface buffered text instead of being sent to the model.

**Thinking:** `item/reasoning/textDelta` and `item/reasoning/summaryTextDelta` are emitted as `ThinkingEvent` so they render in the dedicated thinking UI rather than the main message body.

**Session mapping:** The Codex `thread.id` is yielded as an `external_session` `StreamEvent` immediately after `thread/start`. `processStream` persists it on the active `SessionEntry.externalSessionId` so `thread/resume` can reattach across cockpit restarts. The Codex `turn/start` response carries the app-server turn id; the adapter records it, emits `backend_runtime.activeTurnId` from that response path, and dedupes `turn/started` only when that notification carries the same thread and turn. The `excludeTurns: true` flag on `thread/resume` suppresses the history replay (Codex would otherwise re-emit every prior assistant turn as notifications, which would be double-counted in the cockpit transcript).

**MCP injection:** Codex configures MCP servers via `[mcp_servers.<name>]` sections in its config.toml. The adapter injects cockpit-managed servers per-spawn via repeated `-c` config overrides on `codex app-server` (and `codex exec` for one-shots). For each server the adapter emits three (or two if no env) `-c` pairs:

```
-c mcp_servers.<name>.command="<cmd>"
-c mcp_servers.<name>.args=["<arg1>", "<arg2>", …]
-c mcp_servers.<name>.env={ KEY = "value", … }
```

Values are TOML-escaped via small helpers in `codexRuntime.ts` (`tomlEscapeString` / `tomlBareKey`). Codex's `-c` parser overrides the matching keys on top of whatever config file the selected runtime loads. For server-configured profiles this is the normal `~/.codex/config.toml`; for Codex profiles with `configDir` it is `<configDir>/config.toml` via `CODEX_HOME`. The selected config directory is otherwise untouched — auth, sessions, plugins, skills, and any user-defined config keys all load normally — which means cockpit-managed threads share rollout storage with the matching standalone `codex` CLI usage and `thread/resume` works across process respawns.

Before injecting, the adapter reads the selected runtime's `config.toml` (`~/.codex/config.toml` or `<configDir>/config.toml`) and skips any server whose name collides with a `[mcp_servers.<name>]` already present there (warning logged) so user-defined MCP servers always win. To handle MCP set or profile changes within a conversation, the adapter hashes the `mcpServers` list, tracks the profile runtime key, and respawns the app-server when either differs from the previous spawn for that conversation.

**Codex Fast service tier:** Fast mode is represented as a service-tier override rather than a model id. When `serviceTier === 'fast'`, the adapter adds `-c service_tier="fast"` and `-c features.fast_mode=true` to `codex app-server --enable goals` spawns and to `codex exec` one-shots. The app-server process cache key includes the service-tier key, so changing a conversation between Default and Fast respawns the Codex app-server for that conversation. Absence does not force a standard tier; Codex falls back to the selected profile/config.

**One-shot LLM calls (`runOneShot`, `generateTitle`, `generateSummary`):** All three funnel through `runCodexExec(prompt, options, ctx)` in `codexExec.ts`, which resolves `options.cliProfile`, builds the platform invocation, and runs Codex `exec --dangerously-bypass-approvals-and-sandbox --skip-git-repo-check -C <cwd> -o <temp-last-message-file> [-c service_tier="fast"] [-c features.fast_mode=true] [-c mcp_servers.…] [-c model_reasoning_effort="<effort>"] [-m <model>] "<prompt>"` by default via `child_process.execFile` with the selected profile environment. On macOS/Linux the invocation is the direct Codex command; on Windows an installer-managed Codex package runs as `node.exe <codex.js> exec ...` and `.cmd` shims are wrapped through `cmd.exe`. When the server is configured with a restricted non-default policy, the one-shot uses `--ask-for-approval <policy> --sandbox <mode>` instead of the full-access flag. When `cliProfile.configDir` is set, `CODEX_HOME=<configDir>` is present in the child env; otherwise the child inherits the server-configured Codex home. The `service_tier` / `features.fast_mode` overrides are emitted only when `serviceTier: 'fast'` is supplied. The `model_reasoning_effort` override is emitted only when `{ model, effort }` is supplied and the selected model declares that effort in `supportedEffortLevels`; otherwise the one-shot uses Codex's model default. Current `codex exec` prints transcript/status text to stdout, so the adapter reads the clean final assistant payload from `--output-last-message` and only falls back to trimmed stdout if that file is empty or missing. MCP injection reuses the same `-c`-flag path as the app-server and reads collisions from the selected config dir. The helper enforces `timeoutMs` with its own timer, sends `SIGTERM`, then sends `SIGKILL` after the standard process-kill grace period; this keeps a timed-out Codex child that exits cleanly on `SIGTERM` from being misreported as successful empty stdout. ENOENT is mapped to a friendly "Codex CLI is not installed" error; all other errors are surfaced as `codex exec failed: <stderr or exit code>`. `generateTitle` / `generateSummary` truncate the result (80 chars / 200 chars) and fall back to a substring-of-userMessage / `Session (N messages)` placeholder if Codex is missing or unauthenticated.

**Regenerating protocol types (drift check):** When upgrading the Codex CLI, run `codex app-server --enable goals generate-ts --out /tmp/codex-ts` and diff the relevant interfaces (`v2/ThreadStartParams.ts`, `TurnStartParams.ts`, `ItemStartedNotification.ts`, `ThreadItem.ts`, `ServerRequest.ts`, `ToolRequestUserInputParams.ts`, `ToolRequestUserInputResponse.ts`, `Model.ts`, `ModelListResponse.ts`, `ThreadGoal.ts`, `ThreadGoalStatus.ts`, `ThreadGoalUpdatedNotification.ts`, `ThreadGoalClearedNotification.ts`) against the hand-typed shapes in `codexProtocol.ts`, `codexEvents.ts`, and `codexModels.ts`; also inspect `codexStreamDispatch.ts` for notification-method and params behavior assumptions. The hand-typed subset is intentionally narrow — only fields the adapter reads. For effort support, the important fields are `Model.supportedReasoningEfforts`, `Model.defaultReasoningEffort`, and `TurnStartParams.effort`. For goals, the generated notification shapes are authoritative; current goal client request params are still hand-typed because some generated client-request unions lag the shipped app-server RPC methods even though the binary accepts them. Note that `item/tool/requestUserInput` and the goal API are marked EXPERIMENTAL upstream and could change shape without notice.

### Shared capability selection and CoCo profile foundations

`src/contracts/backendCapabilities.ts` owns browser-safe execution-role,
interaction and media eligibility. `BackendCapabilities` adds optional
`planRevision` and `oneShot:{restrictedText,toolEnabled,sequential}`. CoCo's
missing one-shot metadata fails closed; existing harnesses retain legacy
eligibility when the optional object is absent. Sequential and media tasks
also require their independent checks. Pending question/plan replies do not
require `stdinInput`, which denotes unsolicited steering. Current Grok plan
revision support is retained when its optional revision flag is absent.

`src/services/backends/mediaCapabilities.ts` remains a compatibility re-export
facade, preserving upload/KB media behavior. CoCo profile resolution validates
a named connection but does not establish auth or register an adapter. See
[CoCo foundations](spec-cortex-code.md) and
[Proposed ADR-0099](adr/0099-integrate-cortex-code-through-its-native-acp-interface.md)
for exact contracts and remaining adapter/client enforcement boundaries.

CoCo's P2 internal modules now implement strict JSONL transport
(`cortexProtocol.ts`), direct executable/env/version/startup and single-session
ownership (`cortexRuntime.ts`), per-conversation leases/discovery/reset/idle and
reusable shutdown generations (`cortexSessions.ts`), and identity-checked
descendant cleanup (`cortexProcess.ts`, with Windows PowerShell/handle operations
in `cortexWindowsProcess.ts`). Windows x64 runtime/discovery/doctor/auth paths
have simulated-platform coverage; native C53 acceptance is pending. Windows
CoCo uses standalone executables, manual install/update and case-insensitive
environment/auth-home handling. Domain shapes live in `src/types/cortex.ts`.
These modules have no production Grok/Kiro dependency. `CortexCodeAdapter` is
now registered in server.ts for chat. Session creation and catalog discovery
are not authentication checks. The [CoCo runtime spec](spec-cortex-code.md#native-transport-and-runtime-ownership)
defines exact argv, environment, deadlines, fingerprints and cleanup limitations.

P3 now adds the internal `CortexTurn` bridge, with focused event, interaction,
model, terminal-error, usage, attachment and artifact modules. It consumes a
prepared leased runtime and emits existing StreamEvents. Exact decision IDs
are required for answers; native IDs are not browser ownership tokens. Dynamic
configOptions and native auto reset, version-tested error text withholding,
once-per-turn cache counters, explicit PNG input and explicit scoped file
delivery are specified in [the P3 CoCo contract](spec-cortex-code.md#internal-turn-bridge-and-event-mapping-p3).
P4 implements shared authentication. P5 adds the registered facade, private
`cortexPlugin.ts` resources, per-turn managed instruction fingerprints and
durable native-session recovery; see [the P5 contract](spec-cortex-code.md#durable-chat-and-managed-mcp-p5).
`SendMessageOptions` gains optional canonical workspaceId and structured
attachment metadata/root. CoCo requires profile/workspace/cwd, emits the
existing external/runtime identity events and uses existing stream/storage
services. Its ten-minute idle timer and reset/shutdown are reusable across CLI
updates. Per-profile metadata never populates a shared model catalog.
Questions/plans echo their opaque decision generation through the optional
second `sendInput` argument. CoCo rejects missing/stale/duplicate/invalid
decisions; REST returns 409. Other adapters retain their existing behavior.
P6 adds tool-enabled `runOneShot`/native sequential `runSessionShot` through
`cortexShots.ts`, with unique ephemeral leases, one startup-to-completion deadline,
abort/shutdown draining, no prompt retries and fail-fast human interaction handling.
Default/false allowTools calls reject before startup; Memory and deterministic
title/summary behavior remain restricted. Explicit server-owned PNG paths use
the verified Sonnet 4.6/1.2.35 transport, including the existing OCR route.
`RunOneShotAttachment` now lives in the declaration-only backend domain module
and retains its base-adapter type re-export. See the
[P6 contract](spec-cortex-code.md#background-execution-and-ocr-p6-c33c34c36)
for exact lifecycle, media limits, selection behavior and pending workflow gates.
Native goals, steering and agents remain unavailable; P7 owns full native client
acceptance and the browser structured-upload bridge.

### Adding a New Backend

1. Create `src/services/backends/myBackend.ts` extending `BaseBackendAdapter`
2. Implement `metadata`, `sendMessage()`, `generateSummary()`, and optionally `generateTitle()`, `shutdown()`, `onSessionReset()`
3. Import shared helpers from `toolUtils.ts` (never import from another adapter)
4. Register in `server.ts` — no other changes needed
5. Use the generic `externalSessionId` field on `SessionEntry`/`SendMessageOptions` if the backend manages its own session IDs

## 4.3 UpdateService

**File:** `src/services/updateService.ts`

`UpdateService` routes update checks and update execution by the install channel
reported by `InstallStateService`. Dev installs (`channel: "dev",
source: "git-main"`) compare local `package.json` against
`origin/main:package.json`, pull `main`, install dependencies, rebuild generated
assets, verify PM2 configuration, and restart. Production installs
(`channel: "production", source: "github-release"`) check the external GitHub
Release manifest, download and verify the platform app archive, stage the new
release under the install root, run dependency/build preflight work there,
activate the release, then restart through PM2 with a health-check rollback
script. macOS and Linux activate by switching the `current` symlink. Windows activates by
recording the active versioned release directory in `install.json`.
[ADR-0054](adr/0054-adopt-mac-installer-and-release-channels.md) records the
channel decision and [ADR-0063](adr/0063-adopt-per-user-windows-installer.md)
records the Windows install/update decision. [ADR-0071](adr/0071-support-linux-production-installs.md)
records the Linux install/update decision. Production updates also enforce
release-declared Node runtime requirements from `release-manifest.json`; private
installer-managed runtimes are refreshed before dependency installation when a
release raises the required Node major.

- `start()` — runs `_checkRemoteVersion()` immediately, then polls every 15 minutes (unref'd interval)
- `stop()` — clears polling interval
- `getStatus()` — returns cached `{ localVersion, remoteVersion, updateAvailable, lastCheckAt, lastError, updateInProgress, installChannel, installSource, installStateSource }`
- `checkNow()` — immediate channel-aware version check, returns status
- `triggerUpdate({ hasActiveStreams })` — full update sequence with shared guards:
  1. Concurrent guard (`_updateInProgress` flag)
  2. Active/pending turn guard (refuses if CLI streams are active or a message send is accepted but still preparing)

Dev-channel sequence:

1. Dirty tree guard (`git status --porcelain`, ignoring `data/`, `.env`, `ecosystem.config.js`, `.DS_Store`, `.claude/`, `coverage/`, `plans/`)
2. `git checkout main` (30s timeout)
3. `git pull origin main` (60s timeout)
4. `npm install` (120s timeout)
5. `npm --prefix mobile/AgentCockpitPWA install` (120s timeout) so the mobile app's separate lockfile is installed before its production build.
6. Force V2 web build via `WebBuildService.ensureBuilt({ force:true })`, reported as an `npm run web:build` update step. A build failure returns a failed update result and does not restart, even when a previous V2 build exists.
7. Force mobile PWA build via `MobileBuildService.ensureBuilt({ force:true })`, reported as an `npm run mobile:build` update step. A build failure returns a failed update result and does not restart, even when a previous mobile build exists.
8. Verify interpreter — reads `ecosystem.config.js` fresh from disk (via `fs.readFileSync`, not `require`, to avoid stale cache), checks the configured interpreter exists. Path-based interpreters (starting with `.` or `/`) are checked on disk; bare commands (e.g. `npx`, `node`) are resolved via `which` on POSIX or `where` on Windows.
9. Delegates to `_launchRestartScript()` (shared with `restart()` below)

Production-channel sequence:

1. Require stored `installDir` and `appDir`; on macOS and Linux resolve the
   current symlink target as the rollback target, and on Windows use the stored
   versioned `appDir` as the rollback target.
2. Download `release-manifest.json` and `SHA256SUMS` from
   `https://github.com/<repo>/releases/latest/download/`.
3. Verify the manifest checksum against `SHA256SUMS`.
4. Parse the manifest, find the platform archive artifact (`platform: "darwin",
   format: "tar.gz"` or legacy unplatformed `role: "app-tarball"` on macOS,
   `platform: "linux", format: "tar.gz"` on Linux, and `role: "app-zip"` or
   `platform: "win32", format: "zip"` on Windows), download it, verify its
   `SHA256SUMS` entry, and verify its manifest `sha256`.
5. Refuse when the manifest version is not newer than the running package
   version.
6. Extract the archive into a staging directory under `<installDir>/releases`
   (`tar -xzf` on macOS/Linux, PowerShell `Expand-Archive` on Windows), require
   `server.ts`, then atomically rename it to the manifest `packageRoot`.
7. Resolve the release-required Node major from
   `manifest.requiredRuntime.node.minimumMajor`, falling back to the extracted
   release's `package.json` `engines.node`, then to Node 22. Evaluate the full
   `>=major[.minor[.patch]]` engine floor through `nodeRuntimeRequirement.ts`;
   do not accept Node 22.11 for a release requiring >=22.12.0. Legacy manifests
   with only a major remain valid. If the current runtime satisfies the floor,
   record a `verify Node.js runtime` step;
   installer-owned Windows runtimes must also contain `node.exe`, `npm.cmd`,
   `npx.cmd`, and npm's `npm-cli.js`, `npx-cli.js`, and `npm-prefix.js`
   entrypoints, and must be able to report both Node and npm versions through
   `node.exe`. Incomplete Windows runtimes are treated as failed verification
   and repaired before dependency installation. Otherwise download the latest
   official Node archive for that major from Node.org, verify it against
   `SHASUMS256.txt`, install it under the install root, prepend it to the
   updater process `PATH`, persist that PATH into the copied `.env` and
   `ecosystem.config.js`, record the bundled npm version when it can be
   observed, and report an `install Node.js runtime` step. macOS uses the Darwin
   tarball, extracts to `<installDir>/runtime/node-v<version>`, and repoints
   `<installDir>/runtime/node`. Linux uses the official Linux x64 `tar.xz`,
   extracts with `tar -xJf` to `<installDir>/runtime/node-v<version>`, and
   repoints `<installDir>/runtime/node`. Windows uses the Windows ZIP and keeps
   the versioned runtime directory directly, without a symlink or junction. This
   migrates system-Node production installs to an installer-owned private
   runtime without mutating global Node.
8. Run root `npm ci` and mobile `npm --prefix mobile/AgentCockpitPWA ci` inside
   the extracted release. When a Windows private Node runtime is active, npm is
   invoked as `node.exe node_modules\npm\bin\npm-cli.js ...` so update-time
   dependency installs and builds do not depend on global `PATH` or `.cmd` shim
   quoting. Other Windows npm commands still resolve as `npm.cmd`; because
   Node's `execFile` does not execute Windows `.cmd`/`.bat` shims directly, the
   updater invokes those shims through `cmd.exe /d /s /c`.
9. Run V2 and mobile build preflight services for the extracted release. Fresh
   markers skip builds; missing/stale markers or missing assets run the
   corresponding build with the same platform-specific npm command resolution.
   Any build error fails the update before the symlink changes.
10. Confirm `public/v2-built/index.html` and `public/mobile-built/index.html`
   exist.
11. Copy `.env` from the previous current release into the new release. macOS
    and Linux also copy `ecosystem.config.js`; Windows regenerates `ecosystem.config.js`
    so PM2 monitors `<installDir>\bin\run-agent-cockpit.vbs` through
    `wscript.exe //B //NoLogo` and the config points at the new versioned app
    directory. The Windows runner launches `node --import tsx server.ts` hidden
    through `%ComSpec% /d /s /c`, redirects stdout/stderr to
    `<installDir>\pm2\logs\agent-cockpit-runner-*.log`, and the config sets
    `windowsHide: true` so PM2-managed Node processes do not open a desktop
    console window.
12. Activate the release. macOS and Linux switch `<installDir>/current` to the new
    release; the path must either be absent or a symlink, and a non-symlink
    current path is refused. Windows records the new versioned release path as
    `appDir` in `install.json`.
13. Update `install.json` through `InstallStateService.writeState()` when the
    service is available, including the current `nodeRuntime` metadata and the
    release version.
14. Launch `_launchRestartScript({ appRoot, healthUrl, rollbackTarget, expectedVersion })`. The
    health URL is derived from the new release `.env` `PORT` value and defaults
    to `3334`. The generated restart script requires the live
    `/api/chat/version.version` response to match the target release before it
    accepts the update. Windows also passes the previous install status so the
    generated PowerShell rollback script can restore `install.json` before
    restarting the old app if the target restart fails or a stale old process
    keeps answering the port.

- `restart({ hasActiveStreams })` — plain server restart (no git pull / npm install / interpreter verification). Applies the same concurrent + active/pending turn guards as `triggerUpdate()`, then calls `_launchRestartScript()`. Used by the Server tab in Global Settings so users can re-trigger startup-time detection (e.g. pandoc) after installing external binaries. The guard delegates to the stream supervisor's in-flight check and still treats accepted/preparing sends as active even though they now have durable stream jobs; planned/manual restarts should be blocked before work is interrupted.
- Constructor startup repair — on POSIX, if `<dataRoot>/restart.sh` already
  exists, `UpdateService` chmods it to `0755` during construction. This repairs
  stale non-executable restart artifacts as soon as a fixed server starts,
  without requiring a user to trigger another update first.
- `_launchRestartScript()` (private) — on POSIX writes
  `<dataRoot>/restart.sh` (sets PATH to `node_modules/.bin`, sleeps 2s,
  `pm2 delete` + `pm2 start` against `ecosystem.config.js`), forces the file
  mode to `0755` after every write so stale non-executable restart scripts are
  repaired, then launches it through `sh` via double-fork (`nohup sh ... &` in
  subshell) to survive PM2 treekill without depending on the script file's
  executable bit. On Windows it writes `<dataRoot>/restart.ps1`, sets
  install-local `PM2_HOME`,
  prepends the private runtime path when present, resolves the active release's
  app-local `node_modules\.bin\pm2.cmd`, restarts the app through a checked
  native-command wrapper that deletes the existing PM2 entry before
  `pm2 startOrRestart`, and throws on failed `pm2 startOrRestart` or `pm2 save`,
  and launches the script detached with PowerShell
  `-WindowStyle Hidden` and Node `windowsHide: true`.
  Output is logged to `<dataRoot>/update-restart.log`. Shared by
  `triggerUpdate()` and `restart()`. Production callers also pass a health URL
  and rollback target; the script probes the health URL for up to 20 seconds and
  rolls back (relinking `current` on macOS/Linux, restoring the previous install
  manifest and starting the old versioned app on Windows) before exiting with
  failure. Production updates require `version` to match the target release, so
  an older stale server on the same port cannot satisfy the health check.
  Windows rollback switches the script PATH and PM2 CLI invocation back to the
  previous install runtime and previous release's app-local `pm2.cmd` when that
  runtime was recorded, then saves PM2 state after restarting the old ecosystem
  config.

Both `triggerUpdate()` and `restart()` return `{ success, steps: [{ name, success, output }] }`. On failure, includes `error` field.

- `_checkRemoteVersion()` — production downloads and parses the latest release
  manifest version; dev runs `git fetch origin main` + `git show
  origin/main:package.json`.
- `_isNewer(remote, local)` — three-part numeric semver comparison

## 4.3.1 InstallStateService

**File:** `src/services/installStateService.ts`

`InstallStateService` owns `<AGENT_COCKPIT_DATA_DIR>/install.json`, the local
manifest that records whether this install is production (`github-release`) or
dev (`git-main`). It provides stable status data to the update service,
`/api/chat/install/status`, `/api/chat/install/doctor`, and the welcome flow.
The macOS, Linux, and Windows installers write production/dev metadata, and the welcome
flow marks `welcomeCompletedAt` through this service.

Constructor: `new InstallStateService({ appRoot, dataRoot, repo?, branch?, version? })`.
`repo` defaults to `daronyondem/agent-cockpit`, `branch` defaults to `main`, and
`version` defaults to `package.json` under `appRoot`.

Public surface:

- `getManifestPath()` — returns `<dataRoot>/install.json`.
- `getStatus()` — synchronously reads and normalizes the manifest for route and
  update-status callers. Missing manifests return inferred dev/main status with
  `stateSource: "inferred"`. Corrupt manifests return the same inferred dev/main
  status with `stateSource: "corrupt"` and `stateError`. Manifests without
  `schemaVersion: 1` normalize to the v1 response and report
  `stateSource: "legacy"`.
- `writeState(partial)` — writes a normalized schema-version-1 manifest through
  `atomicWriteFile`.
- `markWelcomeCompleted(at?)` — sets `welcomeCompletedAt` to the supplied ISO
  timestamp or the current time.

Status shape:

```ts
{
  schemaVersion: 1,
  channel: 'production' | 'dev',
  source: 'github-release' | 'git-main' | 'unknown',
  repo: string,
  version: string | null,
  branch: string | null,
  installDir: string | null,
  appDir: string | null,
  dataDir: string,
  installedAt: string | null,
  welcomeCompletedAt: string | null,
  nodeRuntime: InstallNodeRuntime | null,
  startup?: { kind: 'scheduled-task' | 'launch-agent' | 'systemd-user' | 'manual' | 'unknown', name: string | null, scope: 'current-user' | 'unknown' } | null,
  stateSource: 'stored' | 'inferred' | 'legacy' | 'corrupt',
  stateError: string | null,
}
```

## 4.3.2 InstallDoctorService

**File:** `src/services/installDoctorService.ts`

`InstallDoctorService` is the shared diagnostic layer for installer follow-up,
the V2 welcome flow, and future Settings health panels. It is constructed in
`server.ts` with `{ appRoot, dataRoot, installStateService, updateService }`.
Tests can inject a command runner and optional-tool detectors so doctor coverage
does not execute real local CLIs.

CoCo adds optional `cortex-cli` via the shared POSIX runtime resolver and a fresh
`--version` check, including `~/.local/bin` without requiring a restart/PATH edit.
`cortexInstallation.ts` owns the reviewed official standalone installer command
and macOS arm64/x64/Linux x64 action policy. `cortex-cli:official-install` downloads
before execution, disables installer prompts and requires refreshed version
detection after exit zero. Other platforms expose documentation only. Native
first-run shell completions may be added; installation/version success is never
authentication. See [C48](spec-cortex-code.md#optional-installation-and-detection-p8-c48).


`getStatus()` returns:

```ts
{
  generatedAt: string,
  overallStatus: 'ok' | 'warning' | 'error',
  install: InstallStatus,
  checks: Array<{
    id: string,
    label: string,
    status: 'ok' | 'warning' | 'error',
    required: boolean,
    summary: string,
    detail?: string,
    remediation?: string,
    installActions?: Array<{
      id: string,
      kind: 'command' | 'link',
      label: string,
      description?: string,
      command?: string[],
      href?: string,
    }>,
  }>,
}
```

Required checks currently cover Node.js 22.12.0+, npm, local PM2, writable
`<AGENT_COCKPIT_DATA_DIR>`, and the desktop V2 build shell at
`public/v2-built/index.html`. Optional/warning checks cover app-directory
writability for future updates, platform user-session startup registration,
the mobile PWA build shell, Claude Code CLI, Codex CLI, Kiro CLI, Grok Build
CLI, Cortex Code CLI, Pandoc, LibreOffice, and install/update channel metadata. The Grok Build
probe resolves `grok` through `resolveGrokCliRuntime()` and runs
`grok --no-auto-update --version`, so native installs under `~/.grok/bin`
(`%USERPROFILE%\.grok\bin\grok.exe` on Windows) are detected without a `PATH`
entry. Windows PM2 probes run
`node.exe <activeAppDir>\node_modules\pm2\bin\pm2 --version` directly, preferring
the installer-recorded runtime and `install.appDir`, so the welcome screen does
not trigger npm package-resolution prompts; non-Windows PM2 probes continue to
run `npx --no-install pm2 --version`. npm probes resolve from
`install.nodeRuntime.binDir` when the installer recorded a private or system
runtime, so Windows private-Node installs do not depend on the inherited process
`PATH` for the welcome checks. When the recorded Windows runtime contains the npm
CLI JavaScript entrypoints, Install Doctor uses
`node.exe node_modules/npm/bin/npm-cli.js` for npm probes and npm-backed install
actions. That avoids `npm.cmd` shim quoting entirely for the installer-managed
path. Windows Claude/Codex/Grok Build welcome actions run npm with
`--prefix <installDir>\cli-tools` so the CLIs land in an Agent Cockpit-owned
per-user prefix instead of depending on npm's global Windows prefix. After a
successful Claude/Codex/Grok Build install action, the service prepends
`<installDir>\cli-tools` to the current server `PATH`, persists the same entry
to the current user's Windows `Path`, repairs Agent Cockpit-managed terminal
wrappers, and broadcasts an environment change before returning the refreshed
doctor result. User `Path` persistence is a warning step after npm succeeds:
if writing the current user's `Path` fails, the install action still repairs
wrappers, refreshes detection, and can return success with the failed PATH step
captured in `steps[]`. The repaired `codex.ps1`/`codex.cmd` wrappers call the
recorded private `node.exe` plus the installed `codex.js` entrypoint directly,
so a user does not need a separate global Node install for terminal `codex` to start.
The repaired `grok.ps1`/`grok.cmd` wrappers likewise call the private `node.exe`
plus the installed `@xai-official\grok\bin\grok` entrypoint.
That makes immediate authentication/profile checks work and makes
`claude`/`codex` available to new PowerShell or terminal sessions. Windows
Claude/Codex probes share the backend resolver:
`@anthropic-ai\claude-code\bin\claude.exe` is executed directly,
`@openai\codex\bin\codex.js` is executed through `node.exe`, and npm-created
`claude.cmd`/`codex.cmd` shims in installer/user prefixes remain fallbacks. If
the CLIs were installed outside Agent Cockpit, the resolver first looks for the
same package entrypoint layout beside PATH-visible npm shims, then probes bare
`claude.exe`/`claude.cmd` and `codex.exe`/`codex.cmd` commands from the user's
Windows PATH. The
fallback Windows command runner still launches
`.cmd` shims through `cmd.exe /d /s /c` and wraps the full command line in outer
quotes so absolute runtime paths under `Agent Cockpit` directories survive
`cmd.exe /s` quote stripping. Startup checks are platform-specific: Windows
queries the `AgentCockpit` scheduled task, macOS queries the configured
LaunchAgent with `launchctl`, and Linux queries `systemctl --user is-enabled`
for the configured user unit. When `install.startup.kind` is `manual`, the
disabled startup state is reported as intentional. Missing CLI warnings are
optional and tell the user to
install only the backend they plan to use; Claude Code remediation includes
`npm i -g @anthropic-ai/claude-code`, Codex remediation includes
`npm i -g @openai/codex`, Grok Build remediation includes
`npm i -g @xai-official/grok` followed by `grok login --device-auth`, and Kiro
remediation uses the official docs on
Windows while retaining the official shell installer action on POSIX. Pandoc and
LibreOffice warnings are platform-aware: macOS mentions Homebrew only as an
already-installed option and Windows points at the official Windows
installer/download pages. Pandoc/LibreOffice warnings tell the user to refresh
checks after installing because those detectors are refreshed on every doctor
request. A corrupt install manifest downgrades the
update-channel check to warning while still returning inferred install metadata.
`overallStatus` is `error` when any required check errors, `warning` when any
check warns/errors but required checks are usable, and `ok` otherwise.

Optional dependency checks can also include install actions, including follow-up
actions on an `ok` check when the detected tool would benefit from runtime
configuration. Command actions are fixed server-side allowlist entries; the
browser receives the command array for transparency when an external command is
run, but can only execute an action by POSTing the action id to
`/api/chat/install/actions/:id/run`. The service never accepts arbitrary command
text from the browser, refuses duplicate action runs, and refuses all install
commands while any conversation turn is active or pending. Supported command
actions are:

- `claude-cli:npm-install` -> `npm i -g @anthropic-ai/claude-code@latest`
  (Windows adds `--prefix <installDir>\cli-tools` and uses the installer
  private runtime's npm CLI when available)
- `codex-cli:npm-install` -> `npm i -g @openai/codex@latest`
  (Windows adds `--prefix <installDir>\cli-tools` and uses the installer
  private runtime's npm CLI when available)
- `grok-cli:npm-install` -> `npm i -g @xai-official/grok@latest`
  (Windows adds `--prefix <installDir>\cli-tools` and uses the installer
  private runtime's npm CLI when available)
- `kiro-cli:official-install` -> `sh -c "curl -fsSL https://cli.kiro.dev/install | bash"`, exposed only outside Windows
- `pandoc:brew-install` -> `brew install pandoc`, exposed only when Homebrew is detected
- `libreoffice:brew-install` -> `brew install --cask libreoffice`, exposed only when Homebrew is detected
- `libreoffice:add-to-path` -> internal action exposed only when LibreOffice is
  detected but its `soffice` directory is not already on the current Agent
  Cockpit `PATH`; it prepends that directory to the live server process `PATH`,
  persists the updated value into `.env` and `ecosystem.config.js` when those
  runtime files exist so PM2 restarts inherit it, and on Windows also persists
  the directory to the current user's `Path`.

Link actions open official documentation/download pages and are not runnable on
the server. Pandoc and LibreOffice always expose official download link actions
when missing so fresh Macs without Homebrew still have a first-class path.
Successful command actions return the captured step output and a refreshed
install-doctor payload. Pandoc/LibreOffice doctor checks force fresh binary
detection every time, so official installer link actions can be followed by the
Welcome screen's Refresh button without requiring a server restart. LibreOffice
detection checks `soffice` on PATH, common Windows install locations, and the
standard macOS app bundle locations under `/Applications` and `~/Applications`.

## 4.3.3 WebBuildService

**File:** `src/services/webBuildService.ts`

`WebBuildService` owns the generated-asset build preflight used by `server.ts` and the self-update path. The default instance covers the main V2 web app: it compares source/config/package hashes against `public/v2-built/.agent-cockpit-build.json`, runs the root `npm run web:build` script when needed, and writes a fresh marker after successful builds. The default source root is `web/AgentCockpitWeb/`; the default output root is `public/v2-built/`. The default runner builds into a hidden sibling staging directory (`public/.v2-built-staging-*`) via Vite's `--outDir` override, verifies the staged `index.html`, then swaps the staging directory over `public/v2-built/` only after success. This keeps the last known-good build available if a rebuild fails. `defaultNpmCommand()` returns `npm.cmd` on Windows and `npm` elsewhere; when a `.cmd`/`.bat` command is used, `execFileText()` wraps it with `cmd.exe /d /s /c` so manual Windows `npm start` runs can execute startup builds without relying on bare `npm` process resolution.

Public surface:

- `getBuildDir()` — returns the static directory Express mounts at `/v2`.
- `getMarkerPath()` — returns the build marker path.
- `ensureBuilt({ force? } = {})` — coalesces concurrent calls on the same service instance, computes expected hashes, and returns `WebBuildStatus`.

Freshness inputs:

- Every file under `web/AgentCockpitWeb/`, excluding `node_modules`, `dist`, and `.vite`.
- Root `package.json`.
- Root `package-lock.json`.
- Current git SHA is recorded in the marker for diagnostics but is not used by `markerMatches`; source and package hashes determine freshness so equivalent rebuilds are stable across commits.

Modes and failure policy:

- `auto` (default outside tests): build when missing, stale, or `force:true`.
- `skip` (default in `NODE_ENV=test` through config): compute status but do not build for normal startup preflight. `force:true` overrides skip mode so self-update still refreshes generated assets before restart.
- Missing/stale build success writes `{ sourceHash, packageJsonHash, packageLockHash, gitSha, builtAt }` to `.agent-cockpit-build.json`.
- Build failure with no previous `index.html` throws so startup can fail loudly.
- Build failure with an existing `index.html` returns a non-fresh status with `error`, allowing startup to serve the previous build while surfacing the stale-build warning. `UpdateService` treats that same error status as a failed update and refuses to restart.

## 4.3.4 MobileBuildService

**File:** `src/services/mobileBuildService.ts`

`MobileBuildService` is a focused wrapper around `WebBuildService` for the generated `/mobile/` asset tree. It uses `mobile/AgentCockpitPWA/` as the source root, ignored `public/mobile-built/` as the build output, `public/mobile-built/.agent-cockpit-build.json` as the freshness marker, and a distinct staging prefix (`public/.mobile-built-staging-*`). The command it runs is:

```bash
npm --prefix mobile/AgentCockpitPWA run build -- --outDir <stagingDir>
```

On Windows the command uses `npm.cmd` and the inherited `WebBuildService` `.cmd` wrapper; on macOS/Linux it uses `npm`. It is constructed in `server.ts` with the same `WEB_BUILD_MODE` as the main V2 web build service. Startup calls `mobileBuildService.ensureBuilt()` before binding the port; self-update calls `mobileBuildService.ensureBuilt({ force:true })` after mobile dependency installation and after the main V2 web build. The status/failure semantics are identical to `WebBuildService`: a missing-build failure aborts startup, a stale-build failure with prior assets keeps serving the previous build at startup, and any self-update build error prevents PM2 restart.

## 4.3.5 CliUpdateService

**File:** `src/services/cliUpdateService.ts`

`CliUpdateService` detects and updates the local backend CLIs that Agent Cockpit can spawn through configured CLI profiles. It is deliberately separate from `UpdateService`: `UpdateService` updates Agent Cockpit itself, while this service updates harness CLI binaries such as Codex, Claude Code, Kiro, OpenCode, Grok Build, and GitHub Copilot.

**Lifecycle:**
- `server.ts` constructs `new CliUpdateService(__dirname)` next to `UpdateService`, passes it into `createChatRouter`, and starts it after `chatService.initialize()` with `cliUpdateService.start(() => chatService.getSettings())`.
- `start(loadSettings)` runs an immediate background check and then polls every 15 minutes on an unref'd interval.
- `stop()` clears the interval; `chatShutdown()` calls it with the rest of the router-owned services.

**Target resolution:**
- Reads `Settings.cliProfiles`; if a persisted legacy `defaultBackend` exists without a matching profile, the settings read migration supplies that profile. Fresh installs with no profiles produce no update targets.
- Skips disabled profiles and groups active profiles by resolved harness, command, invocation prefix, and `PATH`, producing one update item for each real runtime target.
- Codex profiles resolve through `resolveCodexCliRuntime(profile)` so `command`, merged `env`, and `CODEX_HOME` are honored. On Windows, installer-managed Codex resolves to `node.exe <installDir>\cli-tools\node_modules\@openai\codex\bin\codex.js`; package entrypoints beside PATH-visible npm shims are preferred before `codex.cmd`.
- Claude Code profiles resolve through `resolveClaudeCliRuntime(profile)` so `command`, merged `env`, and `CLAUDE_CONFIG_DIR` are honored. On Windows, installer-managed Claude resolves to the package `claude.exe`; package entrypoints beside PATH-visible npm shims are preferred before `claude.cmd`.
- OpenCode profiles resolve through `resolveOpenCodeCliRuntime(profile)` so `command` and merged `env` are honored. On macOS/Linux, the resolver checks `~/.opencode/bin/opencode` after PATH/common user-local bins.
- GitHub Copilot profiles resolve through `resolveCopilotCliRuntime(profile)` so `command` and merged `env` are honored. Copilot has both an npm package (`@github/copilot`) and a self-updater: npm-global installs update with `npm i -g @github/copilot@latest`, while other installs are marked `self-update` with the `copilot update` command.
- Grok Build profiles resolve through `resolveGrokCliRuntime(profile)` so `command` and merged `env` are honored, but the update target replaces any profile `GROK_HOME` (from `configDir` or env) with the host `GROK_HOME`, or removes it, because the npm/native updater installs the shared executable rather than account credentials. On macOS/Linux, the resolver checks host `GROK_HOME/bin/grok` and `~/.grok/bin/grok` after PATH/common user-local bins. On Windows it prefers a native `grok.exe` under host `GROK_HOME\bin` or `%USERPROFILE%\.grok\bin`, then `node.exe <prefix>\node_modules\@xai-official\grok\bin\grok`, before `.exe`/`.cmd` fallbacks.
- Kiro uses the server-configured `kiro-cli` runtime because Kiro profiles do not expose profile-local command/config/env overrides.
- Google Antigravity profiles resolve through `resolveAntigravityUpdateRuntime(profile)` (`src/services/antigravityUpdates.ts`), stripping profile secret env keys and forbidden auth-home overrides (`configDir`, `HOME`, `XDG_CONFIG_HOME`, `APPDATA`, `LOCALAPPDATA`) and discovering standalone `~/.local/bin/agy`. Passive checks verify standalone 64-bit Mach-O integrity before running `agy --version` (`AGY_CLI_DISABLE_AUTO_UPDATE=true`), query `darwin_arm64.json`, enable Codex-style in-place `[pin.path, 'update']` (`updateAvailable: isNewerAntigravityVersion(latestVersion, currentVersion)`, `updateSupported: true`, `blocksAutoUpdate: false`, `updateCaution: null`) on user-writable standalone binaries while marking Homebrew `/Caskroom/`/`/Cellar/` or non-writable installs `installMethod: 'unknown'` (`updateSupported: false`), strip `AGY_CLI_DISABLE_AUTO_UPDATE` only on the explicit `update` invocation, gate execution on `AntigravityAdapter.hasActiveWork()` (chat, processors, catalog, login checks, shutdown), drain runtimes via `BackendRegistry.shutdownAll()` on both failure and success without retry, and verify post-update standalone Mach-O integrity and updated semver (`>= expectedLatestVersion`).

**Status checks:**
- Runs the harness version command (`codex --version`, `claude --version`, `opencode --version`, `copilot --version`, `grok --version`, `kiro-cli version`) and extracts the first semver-looking value.
- Resolves the command path using `which` (`where` on Windows), or by checking an explicit path command directly.
- For Codex, Claude Code, and Grok Build, calls `npm root -g` and realpath-checks whether the resolved command lives under the expected global package directory (`@openai/codex`, `@anthropic-ai/claude-code`, or `@xai-official/grok`). Only then is the install method marked `npm-global`. On Windows, a Grok Build package under the Agent Cockpit-managed `cli-tools` prefix is marked `npm-global` with that prefix directly.
- For npm-global installs, calls `npm view <package> version` and compares three-part semver numerically.
- Kiro, OpenCode, and non-npm GitHub Copilot installs are marked `self-update` with update commands, but there is no latest-version source in the current service, so `updateAvailable` remains false unless a future detector adds one.
- Grok Build installs that are not npm-managed, such as the official native installer's `~/.grok/bin/grok`, are also `self-update`, but their latest version comes from `grok --no-auto-update update --check --json` (`latestVersion`; a non-null `error` fails the check), so background checks can raise `updateAvailable` and the composer notification.
- Missing/unknown/native installs (other than Grok Build's self-updating native install) remain visible in Settings with `lastError`, but they are not actionable from the composer notification.
- Claude Code targets also attach `interactiveCompatibility` for `claude-code-interactive` by comparing the installed Claude CLI version with the adapter's tested version (`2.1.172` at this release). Newer installed versions warn that Interactive mode may still work but can have compatibility issues, that Standard mode remains fully supported, and link to Anthropic's Claude Agent SDK plan-usage support article. Older versions warn that expected transcript fields may be missing. If the latest available npm version is newer than the tested version, the row also carries `updateCaution` so the web UI can warn before updating the shared Claude binary. These warnings never create a second physical update target and do not block the standard Claude Code updater. The separate `scripts/check-claude-interactive-release.js` GitHub Actions helper reads the same tested-version constant, ensures there is at most one open support-validation issue for the latest newer npm version, locally ignores closed or unrecognized GitHub search results, and closes lower-version open support-validation issues after the latest-version issue exists.

**Update path:**
- `triggerUpdate(itemId, { loadSettings, hasActiveStreams, onUpdated })` refuses when another update is in progress for the same item or when `hasActiveStreams()` reports any active/pending conversation turn.
- Supported commands are:
  - Codex npm-global: `npm i -g @openai/codex@latest`
  - Claude Code npm-global: `npm i -g @anthropic-ai/claude-code@latest`
  - Grok Build npm-global: `npm i -g @xai-official/grok@latest`
  - Kiro self-update: `<kiro command> update --non-interactive`
  - OpenCode self-update: `<opencode command> upgrade`
  - Grok Build self-update: `<grok command> update`
- Each command runs through `execFile` with the target profile env, a 120-second timeout, and capped output.
- When the updated Windows target is the Agent Cockpit-managed
  `<installDir>\cli-tools` prefix, the service repairs the terminal wrapper
  after npm completes so `codex.ps1`/`codex.cmd` and `grok.ps1`/`grok.cmd` keep
  calling the private `node.exe` rather than npm's default global-Node shim.
- On success the route-level caller awaits `backendRegistry.shutdownAll()` so long-lived backend child processes drain and restart on next use with the updated executable.
- After the update command, the service re-probes the target and returns `{ success: true, steps, item }`. Failures return `{ success: false, steps, error, item? }` without mutating unrelated status items.

CoCo P8 C49 is delegated to `cortexUpdates.ts`, which owns updater environment,
absolute command discovery, official macOS symlink/layout/metadata recognition,
stable full-version lookup and status projection. Any native version matching
that installation's metadata is actionable; there is no per-release allowlist.
Other methods/platforms remain manual, with distinct layout/platform messages.
The shared target excludes profile auth-home/channel/secrets, preserves parent
terminal env and profile PATH, and uses exact `cortex update <full-distribution>`.
CoCo preflight is reserved and refreshed before execution and rechecks active
chat. Native failures are never retried; success and failure both invalidate
runtime caches through the route callback, which awaits CoCo draining. Fresh
version plus activation metadata must verify the selected distribution before
success. Known installed versions survive metadata/network check failures.
A newer target can install after a nonblocking chat/login/media compatibility
caution and remains eligible for subsequent updates based on its installation.
Already-current installs have no update caution. Runtime certification does not
control updater access, matching Codex/Claude installation-based eligibility.
See [C49](spec-cortex-code.md#native-cli-updates-p8-c49) for exact
layout/version/source policy, lifecycle and native evidence limits.

See [ADR-0027](adr/0027-manage-cli-updates-from-web-cockpit.md) for the web-only product decision and supported-install policy.

## 4.3.1 UsagePricingStore

**Files:** `src/services/usagePricing/catalog.default.json`,
`src/services/usagePricing/catalog.ts`, `src/services/usagePricing/estimator.ts`,
`src/services/usagePricing/providerCalculators.ts`,
`src/services/usagePricing/store.ts`

The usage-pricing subsystem estimates API-equivalent dollars for subscription
CLI usage when providers report tokens or credits but do not report nonzero
spend. It never replaces provider-reported dollars: `costUsd > 0` is labeled
`Cost` and marked `costSource: "reported"`. Zero-dollar usage with a matching
pricing entry is labeled `Estimated Cost`, persisted as `estimatedCostUsd`, and
stamped with `costSnapshot` containing the catalog version, priced-at time,
provider, model, optional provider pricing tier, pricing entry id, source URL,
verified/effective dates, currency, unit, and rates used.

Built-in defaults are release-owned JSON under
`src/services/usagePricing/catalog.default.json` and are validated on import.
Each entry carries the provider source URL, verification date, and effective
date. The checked-in catalog is manually refreshed before release from official
provider pricing pages (OpenAI API pricing, Anthropic Claude pricing, and Kiro
pricing/overage credits); broad wildcard patterns are avoided where current and
deprecated model families share a prefix but have different rates. OpenAI
Fast Mode/priority-processing entries carry `pricingTier: "priority"` and are
selected only when the usage context requests that tier, currently from Codex
Fast conversations. Agent Cockpit continues to persist the tier as `priority`
because historical Codex Fast usage ledgers and calculators already use that
value. The September 29, 2026 OpenAI entries include exact standard and Fast
token-rate rows for `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6-sol`,
`gpt-6-luna`, `gpt-5.6-sol`, `gpt-5.6-terra`, and `gpt-5.6-luna`, including
cache-write rates and the published 272,000-token long-context threshold.
The December 11 refresh adds exact Standard and Fast rates for `gpt-6.3-astra`,
`gpt-6.2-sol`, `gpt-6.2-astra`, and `gpt-6.1-terra`, using the published
30-minute cache-write rates and the same long-context threshold.
`gpt-daybreak-blue-latest` is priced as its current `gpt-5.6-sol` underlying
alias and does not carry a Fast/priority row because the local Codex catalog
does not advertise a Fast service tier for that alias. When a token pricing
entry defines long-context pricing, the token calculator compares fresh
input + cache read + cache write tokens to the threshold and applies the
long-context rates to the full estimated request when that prompt input total
is greater than the threshold; otherwise it applies the short-context rates.
`gpt-5.3-codex-spark` remains unpriced in the dollar catalog because the local
Codex CLI marks it as not supported in the API and OpenAI identifies it as a
research preview. See
[ADR-0091](adr/0091-support-long-context-usage-pricing.md) for the
long-context pricing shape.
The Anthropic entries include Claude Opus 5 at $5 input, $0.50 cache read,
$6.25 five-minute cache write, and $25 output per million tokens. Claude
Sonnet 5 uses $2 input, $0.20 cache read, $2.50 five-minute cache write, and
$10 output per million tokens (launched June 30, 2026 as introductory rates and
made permanent standard rates by Anthropic on August 10, 2026). The catalog
also prices Claude Fable 5.2 ($8 input, $0.20 cache read, $10 five-minute cache
write, $40 output), Claude Opus 5.5 ($4 input, $0.20 cache read, $5 five-minute
cache write, $20 output), Claude Sonnet 5.5 ($2 input, $0.10 cache read
effective October 7, 2026, $2.50 five-minute cache write, $10 output), Claude
Fable 5.1 ($10 input, $0.25 cache read, $12.50 five-minute cache write, $50
output), and Claude Haiku 5.5 ($0.10 input, $0.01 cache read, $0.125
five-minute cache write, $0.50 output up to 100,000 prompt input tokens; $0.50
input, $0.05 cache read, $0.625 five-minute cache write, $2.50 output over
100,000 prompt input tokens). Their `*claude-fable-5-2*`, `*claude-opus-5-5*`,
`*claude-sonnet-5-5*`, `*claude-fable-5-1*`, and `*claude-haiku-5-5*` entries are
ordered ahead of the broader `*claude-opus-5*`, `*claude-sonnet-5*`,
`*claude-fable-5*`, and `*claude-haiku-4-5*` globs so `findPricingEntry` (first
match wins) resolves the newer models to their own rates. Claude effort and Ultracode selections do not change per-token rates;
they affect estimates through the actual input/output/cache token counts
reported by Claude Code.
Mutable user overrides live under
`data/chat/usage-pricing-overrides.json`; `UsagePricingStore` reads them with a
separate keyed mutex, writes through `atomicWriteFile`, ignores corrupt files
without overwriting them, and returns an effective catalog where overrides
precede built-ins. Override saves replace the full override catalog, and
releases must refresh only the built-in JSON unless the user explicitly resets
or edits overrides.

`providerCalculators.ts` owns provider dispatch. OpenAI/Codex and
Anthropic/Claude currently share token-rate math but remain separate providers
in the registry, while Kiro uses a credit calculator. The public estimator keeps
provider-reported nonzero cost and already-persisted estimates as terminal
states before delegating to the calculator registry. Future CLIs should add a
provider calculator or provider-specific context fields instead of expanding one
generic pricing branch.

`ChatService.addUsage()` loads the effective catalog before applying an event,
adds estimated cost to conversation/session totals, and records the enriched
usage in the daily ledger. Codex conversations with `serviceTier: "fast"` map
to pricing tier `priority` for estimation and ledger grouping. The ledger row
identity is backend + model + optional pricing tier, so default and priority
usage stay separate. `UsageLedgerStore.enrichMissingCosts()` performs lazy
historical enrichment for old zero-cost rows, but skips rows already marked
`costSource: "estimated"` with `estimatedCostUsd` so per-token catalog changes
cannot alter historical estimates.

`ChatService.getUsageStats()` first asks
`ClaudeTranscriptUsageImportService` to import outside Claude Code transcript
usage. The importer scans `~/.claude/projects/*/*.jsonl` plus enabled Claude
Code CLI profile `configDir` / `CLAUDE_CONFIG_DIR` roots, but skips any
transcript file whose basename session ID appears in any workspace index
session (`sessionId` or `externalSessionId`). That exclusion prevents
Agent Cockpit-created Claude Code sessions from being counted twice, because
live Agent Cockpit streams already wrote their `usage` frames to the ledger.
Imported outside transcript entries are checkpointed in
`data/chat/claude-transcript-usage-import.json`, written to the ledger under
backend `claude-code` on the transcript date/model, and never applied to a
conversation or active-session usage total. Import failures are logged and do
not prevent Usage Stats from loading.

See [ADR-0069](adr/0069-estimate-usage-costs-from-persisted-pricing-catalog.md)
and [ADR-0070](adr/0070-use-provider-calculators-for-usage-pricing.md).

## 4.4 ClaudePlanUsageService

**File:** `src/services/claudePlanUsageService.ts`

Fetches and caches the Claude Code account-wide plan usage snapshot (5-hour session %, weekly %, per-model breakdown, extra credits). The primary path calls Anthropic's undocumented `/api/oauth/usage` endpoint using the OAuth access token that Claude Code writes to the user's machine. If the OAuth path is unavailable or fails, the service falls back to a one-shot Claude CLI PTY probe that submits `/usage` and parses the visible terminal quota windows. Read-only — the service never refreshes the token or writes back to the credentials store. Surfaces in the V2 ContextChip tooltip for Claude Code and Claude Code Interactive conversations because both providers share the same Claude Code account/profile credentials. The default cache uses the server-configured Claude Code credentials. Claude Code profile caches use the selected profile's `configDir`/`CLAUDE_CONFIG_DIR` credential file and are stored separately.

**Constants:**
- `BASE_API_URL = 'https://api.anthropic.com'`
- `ANTHROPIC_BETA = 'oauth-2025-04-20'` (required `anthropic-beta` header)
- `CLAUDE_CODE_USER_AGENT = 'claude-code/unknown (agent-cockpit)'` — sent on direct OAuth usage reads so the request resembles Claude Code-originated traffic.
- `CREDENTIALS_PATH = ~/.claude/.credentials.json` for the default server-configured cache; profile caches with `configDir` read `<configDir>/.credentials.json`.
- `KEYCHAIN_SERVICE = 'Claude Code-credentials'` (macOS only)
- `CLI_USAGE_PROBE_ARGS = ['--allowed-tools', '']` — the fallback starts Claude Code with no tool allowlist and interacts only with slash commands.
- `REFRESH_MIN_INTERVAL_MS = 10 * 60 * 1000` — minimum gap between fetch **attempts** (not successes) so transient failures back off cleanly instead of hammering. Token-expired skips do **not** count as attempts — they reset the cooldown so the next trigger can retry as soon as Claude Code refreshes the OAuth token.
- `STALE_AFTER_MS = 15 * 60 * 1000` — client-visible stale threshold (slightly above the refresh floor)
- `EXPIRY_BUFFER_MS = 5 * 60 * 1000` — token is treated as expired when `Date.now() + buffer >= expiresAt`
- `CLI_USAGE_PROBE_TIMEOUT_MS = 30 * 1000` — hard ceiling for the fallback PTY probe. `/usage` is sent after a short startup delay, terminal capability responses are answered through `collectClaudeTerminalResponses`, and workspace trust prompts are accepted with Enter when they appear. The probe waits for parseable quota output instead of exiting on the first `/usage` screen frame because Claude Code sometimes renders the local attribution panel before the current-window bars.

**Constructor:** `new ClaudePlanUsageService(appRoot: string, options?: { dataRoot?: string; cliUsageProbe?: (profile?: CliProfile) => Promise<ClaudeCliUsageProbeResult> })` — stores the default cache at `<options.dataRoot || appRoot/data>/claude-plan-usage.json` and profile-specific caches under `<options.dataRoot || appRoot/data>/claude-plan-usage/<encodeURIComponent(profile.id)>.json`. `cliUsageProbe` is a test hook; production uses `probeClaudeCliUsage()`.

**Methods:**
- `init()` — loads the default persisted snapshot and any profile snapshots off disk on server startup. Silently ignores `ENOENT`; logs any other read/parse failure and keeps the in-memory snapshot as its initial empty shape.
- `getCached(profile?: CliProfile)` — returns `{ fetchedAt, planTier, subscriptionType, rateLimits, source, identity, attempts, lastError, stale }`. Does not trigger a refresh. Without a profile, or with the plain `server-configured-claude-code` profile that has no custom command/config/env, reads the default cache. With an account/custom profile, reads that profile's isolated cache. `stale` is computed as `now - fetchedAt > STALE_AFTER_MS` (or `true` when `fetchedAt` is null). This is the exact shape returned by `GET /api/chat/plan-usage`.
- `maybeRefresh(reason: string, profile?: CliProfile)` — triggers a refresh for the default cache or selected profile cache if all of: no in-flight refresh for that cache key, and at least `REFRESH_MIN_INTERVAL_MS` have passed since the last attempt for that key. Returns the shared in-flight promise when a fetch is already running, or an immediately-resolved promise when the throttle is active. The `reason` string is logged alongside success/failure (`server-start`, `turn-done`).
- `_refresh(reason)` / `_refreshProfile(reason, profile)` (private) — delegates to `_buildRefreshSnapshot(current, profile?)`, persists the returned snapshot, and resets that cache key's throttle only when OAuth was token-expired and the CLI fallback also failed. OAuth token-expired is no longer terminal by itself: the fallback can still produce a fresh quota snapshot without waiting for Claude Code to rotate the token.
- `_buildRefreshSnapshot(current, profile?)` (private) — tries `fetchOAuthUsage(profile)` first. On success stores `{ fetchedAt: now, planTier: creds.rateLimitTier, subscriptionType: creds.subscriptionType, rateLimits: normalizeRateLimits(body), source: creds.source, identity: creds.identity, attempts: [...last8], lastError: null }`. If OAuth fails, records a failed `attempts[]` entry and invokes `cliUsageProbe(profile)`. CLI success stores `{ ...current, fetchedAt: now, rateLimits, source: 'cli-usage', identity, lastError: null }`, preserving prior OAuth-only tier/subscription metadata. If both paths fail, the snapshot preserves prior successful data and sets `lastError` to `oauth failed: <msg>; cli-usage failed: <msg>`.
- `_persist()` / `_persistSnapshot(file, snapshot)` (private) — writes the default snapshot to `<dataRoot>/claude-plan-usage.json` or profile snapshots to `<dataRoot>/claude-plan-usage/<encoded-profile-id>.json` via `atomicWriteFile`. Failures are logged and swallowed.

**Credential resolution (`readStoredCredentials`):** The OAuth tokens Claude Code writes have two storage backends, tried in order:
1. Profile with `configDir` — reads `<configDir>/.credentials.json` only. There is intentionally no Keychain fallback for account profiles because the default Keychain service is not profile-isolated.
2. Server-configured/default path — reads `~/.claude/.credentials.json`, preferred when present (works on Linux and any Mac where Claude Code fell back from the Keychain).
3. macOS Keychain (service name `Claude Code-credentials`) — fallback only for the default path, read via `/usr/bin/security find-generic-password -s "Claude Code-credentials" -w` with a 10-second timeout. Only attempted on `process.platform === 'darwin'`. No Keychain permission prompt: the `security` CLI reuses the same ACL that Claude Code itself installed, so the user sees no OS-level dialog.

Parsed shape (`parseCredsBlob`):
```ts
{ claudeAiOauth: {
    accessToken: string,
    expiresAt?: number,        // epoch ms; null ⇒ treat as non-expiring
    scopes?: string[],         // must include user:profile when present
    subscriptionType?: string,  // e.g. "max"
    rateLimitTier?: string,     // e.g. "default_claude_max_20x"
    account?: { email?: string },
} }
```
Missing `accessToken` throws `credentials missing claudeAiOauth.accessToken`, surfaced as `lastError`.
When `scopes` is present and lacks `user:profile`, OAuth is skipped with `oauth-token-missing-user-profile-scope` and the CLI fallback is attempted. Credential metadata may also supply `identity.email`; otherwise identity is normally populated by the fallback `/status` parse.

**OAuth usage request:** `GET https://api.anthropic.com/api/oauth/usage` uses `Authorization: Bearer <token>`, `anthropic-beta: oauth-2025-04-20`, `Content-Type: application/json`, `Accept: application/json`, `User-Agent: claude-code/unknown (agent-cockpit)`, and a 10-second abort signal. Responses are normalized rather than stored blindly: known and unknown bucket keys are preserved, null bucket values stay null, missing/non-object bodies become `rateLimits: null`, and `extra_usage.currency` is normalized to `string | null`.

**CLI fallback (`probeClaudeCliUsage` / `parseClaudeCliUsageOutput`):**
- Resolves the same Claude runtime/profile as the adapter, builds the command through `buildCliCommandInvocation`, and spawns a PTY via `node-pty` after running the shared spawn-helper chmod guard.
- Sends `/usage`, captures up to 60 KB of terminal text, answers terminal capability queries, and accepts Claude Code workspace-trust prompts with Enter.
- Parses `Current session` / `5-hour` windows into `rateLimits.five_hour`, generic `Current week` into `rateLimits.seven_day`, weekly Opus into `rateLimits.seven_day_opus`, and weekly Sonnet into `rateLimits.seven_day_sonnet`. Percent labels containing `left`, `remaining`, or `available` are converted to used percentage (`100 - value`); labels containing `used`, `usage`, `spent`, or `consumed` are stored directly.
- Parses reset strings best-effort: ISO dates, relative strings such as `in 2 hours`, time-only strings such as `2pm`, and month/day/time strings such as `Nov 21 at 5am`, including IANA time zones in parentheses when present.
- The parser can read `/status` identity from `Account`/`Email`, `Organization`/`Org`, and `Login Method`/`Subscription` lines if such text is present in captured output, but the production fallback prioritizes `/usage` reliability and normally leaves CLI identity null.

**Integration points:**
- `server.ts` — instantiated with `__dirname` plus `config.AGENT_COCKPIT_DATA_DIR`, `init()` on startup then immediate `maybeRefresh('server-start')`. Passed into `createChatRouter` via the `claudePlanUsageService` dependency.
- `src/routes/chat/statusRoutes.ts`:
  - `GET /plan-usage` route returns `getCached()` verbatim. `GET /plan-usage?cliProfileId=<id>` resolves the profile, rejects missing/disabled/non-Claude profiles with `400`, and returns `getCached(profile)` without triggering a refresh.
- `src/routes/chat.ts` stream orchestration:
  - `onDone` stream callback calls `maybeRefresh('turn-done', runtime.profile)` when `backendId === 'claude-code'` or `backendId === 'claude-code-interactive'`. Plain server-configured profiles write the default cache so the current ContextChip UI continues to work without a query parameter; account/custom profiles write their profile cache. No other backend triggers a refresh.

**Error taxonomy (`lastError` values):**
- `'token-expired'` — access token at/within the 5-minute expiry buffer.
- `'oauth-token-missing-user-profile-scope'` — credentials had a scopes list but did not include the required `user:profile` scope.
- `'credentials missing claudeAiOauth.accessToken'` — creds blob parsed but missing field.
- `'no credentials found at <path>'` — file not found on non-darwin and thus nothing to fall back to.
- `'keychain read failed: <msg>'` — `security` CLI returned non-zero.
- `'usage API <status>: <body>'` — upstream HTTP 4xx/5xx (body truncated to 200 chars).
- `'oauth failed: <msg>; cli-usage failed: <msg>'` — both primary OAuth and fallback CLI probing failed; prior successful snapshot data is preserved.
- Any network error message verbatim inside the composed OAuth failure (timeout, DNS, TLS).

## 4.5 KiroPlanUsageService

**File:** `src/services/kiroPlanUsageService.ts`

Fetches and caches the Kiro (Amazon Q Developer) account-wide plan usage snapshot (subscription tier, monthly credits used / cap, overage status + dollar charges, bonus credits, reset date) by reading the kiro-cli's SQLite auth store read-only and calling `AmazonCodeWhispererService.GetUsageLimits` directly. Read-only — the service never writes to the SQLite DB, never refreshes the token, and never mutates the active CodeWhisperer profile. Surfaces in the V2 ContextChip tooltip for Kiro conversations only.

**Why direct-call instead of an ACP piggyback:** an earlier attempt to fetch this via the ACP `initialize` / `authenticate` stream on a background worker conversation caused cross-conversation message leakage (the ACP client routed frames to whichever conversation happened to be streaming at the time). The direct REST path against the Amazon Q endpoint avoids the ACP transport entirely — the cadence gained from this approach is what makes the server-startup refresh viable without disturbing any live conversation.

**Constants:**
- `Q_API_URL = 'https://q.us-east-1.amazonaws.com/'`
- `Q_TARGET = 'AmazonCodeWhispererService.GetUsageLimits'` (`X-Amz-Target` header)
- `Q_ORIGIN = 'KIRO_CLI'` (query param + body field — identifies this as a kiro-cli caller)
- `REFRESH_MIN_INTERVAL_MS = 10 * 60 * 1000` — minimum gap between fetch **attempts** (not successes) so transient failures back off cleanly instead of hammering. Token-expired skips do **not** count as attempts — they reset the cooldown so the next trigger can retry as soon as kiro-cli rotates its IdC token.
- `STALE_AFTER_MS = 15 * 60 * 1000` — client-visible stale threshold (slightly above the refresh floor)
- `EXPIRY_BUFFER_MS = 30 * 1000` — AWS IdC tokens rotate every ~8 min, so the buffer here is much tighter than Claude's 5 min; if <30s remain the service skips and waits for the CLI to refresh on its next real invocation

**Constructor:** `new KiroPlanUsageService(appRoot: string, options?: { dbPath?: string; dataRoot?: string })` — stores the on-disk cache at `<options.dataRoot || appRoot/data>/kiro-plan-usage.json`; `options.dbPath` is test-only (defaults to the platform-specific kiro-cli data file — see below).

**Methods:**
- `init()` — loads the persisted snapshot off disk on server startup. Silently ignores `ENOENT`; logs any other read/parse failure and keeps the in-memory snapshot as its initial empty shape.
- `getCached()` — returns `{ fetchedAt, usage, lastError, stale }`. Does not trigger a refresh. `stale` is computed as `now - fetchedAt > STALE_AFTER_MS` (or `true` when `fetchedAt` is null). This is the exact shape returned by `GET /api/chat/kiro-plan-usage`.
- `maybeRefresh(reason: string)` — triggers a refresh if all of: no in-flight refresh, and at least `REFRESH_MIN_INTERVAL_MS` have passed since the last attempt. Returns the shared in-flight promise when a fetch is already running, or an immediately-resolved promise when the throttle is active. The `reason` string is logged alongside success/failure (`server-start`, `turn-done`).
- `_refresh(reason)` (private) — opens the kiro-cli SQLite DB read-only via `readKiroAuth(dbPath)`, short-circuits with `lastError: 'token-expired'` if the access token is within the 30-second expiry buffer (and resets `_lastAttemptAt = 0` so the throttle does not gate the next trigger — no API call was made, so this is not a real attempt), otherwise `POST`s `https://q.us-east-1.amazonaws.com/?profileArn=<enc>&origin=KIRO_CLI` with headers `Content-Type: application/x-amz-json-1.0`, `X-Amz-Target: AmazonCodeWhispererService.GetUsageLimits`, `Authorization: Bearer <accessToken>`, `X-Amzn-Codewhisperer-Optout: false`, `Accept: */*` and body `{"profileArn":"<arn>","origin":"KIRO_CLI"}`, with a 10-second abort signal. On success stores `{ fetchedAt: now, usage: normalizeUsage(body), lastError: null }`. On non-2xx or network failure preserves the prior `fetchedAt` / `usage` values and only overwrites `lastError` — the UI still renders the last-known snapshot.
- `_persist()` (private) — `mkdir -p <dataRoot>/` then writes the snapshot to `<dataRoot>/kiro-plan-usage.json`. Failures are logged and swallowed.

**SQLite credential resolution (`readKiroAuth`):** opens the kiro-cli data file with `better-sqlite3` using `{ readonly: true, fileMustExist: true }`, then reads two rows with prepared statements and closes the DB in a `finally`:
- `SELECT value FROM auth_kv WHERE key = 'kirocli:odic:token'` — JSON blob with `{ access_token, expires_at }` (`expires_at` is ISO-8601, parsed to epoch ms; treated as non-expiring when absent or unparseable).
- `SELECT value FROM state WHERE key = 'api.codewhisperer.profile'` — JSON blob with `{ arn }` (the active CodeWhisperer profile ARN, threaded into both the query string and the JSON body as required by the Q endpoint).

**Default DB path (`defaultKiroDbPath`):** platform-specific — `~/Library/Application Support/kiro-cli/data.sqlite3` on darwin, `%APPDATA%/kiro-cli/data.sqlite3` on win32 (falls back to `~/AppData/Roaming/…` when `APPDATA` is unset), and `$XDG_DATA_HOME/kiro-cli/data.sqlite3` on Linux (falls back to `~/.local/share/…`).

**Response normalization (`normalizeUsage`):** pulls `subscriptionInfo`, `overageConfiguration.overageStatus`, `nextDateReset`, and `usageBreakdownList[0]` from the raw body, coercing every field through `strOrNull` / `numOrNull` so missing or non-primitive values become `null` rather than crashing the renderer. `bonuses` passes through as an opaque array (`unknown[]`) — the frontend surfaces the count rather than the contents. See [spec-api-endpoints.md § 3.15](spec-api-endpoints.md#315-kiro-plan-usage) for the full `KiroUsageData` shape.

**Integration points:**
- `server.ts` — instantiated with `__dirname` plus `config.AGENT_COCKPIT_DATA_DIR`, `init()` on startup then immediate `maybeRefresh('server-start')`. Passed into `createChatRouter` via the `kiroPlanUsageService` dependency.
- `src/routes/chat/statusRoutes.ts`:
  - `GET /kiro-plan-usage` route returns `getCached()` verbatim.
- `src/routes/chat.ts` stream orchestration:
  - `onDone` stream callback calls `maybeRefresh('turn-done')` when `backendId === 'kiro'`. No other backend triggers a refresh for this service.

**Error taxonomy (`lastError` values):**
- `'token-expired'` — access token at/within the 30-second expiry buffer.
- `'kiro-cli DB unavailable at <path>: <msg>'` — SQLite open failed (file missing when `fileMustExist: true`, permission error, corruption). Typical when the user has never run kiro-cli auth on this machine.
- `'kiro-cli auth_kv missing access token'` — DB opens but the `kirocli:odic:token` row is absent or has an empty `value`.
- `'kiro-cli state missing profile'` — DB opens but the `api.codewhisperer.profile` row is absent or has an empty `value`.
- `'kiro-cli token blob missing access_token'` — token row present but the parsed JSON has no `access_token` string.
- `'kiro-cli profile blob missing arn'` — profile row present but the parsed JSON has no `arn` string.
- `'GetUsageLimits <status>: <body>'` — upstream HTTP 4xx/5xx (body truncated to 200 chars).
- Any network error message verbatim (timeout, DNS, TLS).

## 4.6 CodexPlanUsageService

**File:** `src/services/codexPlanUsageService.ts`

Fetches and caches the OpenAI Codex (ChatGPT) account snapshot — plan tier (Plus / Pro / Business / Enterprise / etc.), 5-hour rate-limit window utilization, weekly rate-limit window utilization, and optional credit balance. The refresh path first tries the selected Codex home (`~/.codex` or profile `CODEX_HOME`) for `auth.json` OAuth credentials and calls ChatGPT's usage API directly. If OAuth credentials are absent, stale/unrefreshable, rejected, or the usage API fails, it falls back to spawning a one-shot `codex app-server` process and calling its `account/read` and `account/rateLimits/read` JSON-RPC methods over stdio. Surfaces in the V2 ContextChip tooltip for Codex conversations only. The default cache uses the server-configured Codex runtime; Codex profile caches use the selected profile's `command`, `env`, and `CODEX_HOME`.

**Why one-shot spawn instead of the long-lived `app-server` already used by `CodexAdapter`:** the `app-server` instance owned by `CodexAdapter` is bound to a specific conversation thread; reusing it for plan-usage queries would couple two unrelated lifecycles (refresh on server start when there's no active turn, refresh on turn-done from any conversation). A throwaway process per refresh costs ~hundreds of milliseconds and runs at most once every 10 minutes, which is well below the per-turn budget. App-server *also* emits `account/updated` and `account/rateLimits/updated` notifications on long-lived sessions, but those don't help at server boot when no Codex conversation is active.

**Constants:**
- `REFRESH_MIN_INTERVAL_MS = 10 * 60 * 1000` — minimum gap between refresh attempts; matches the Claude/Kiro floor.
- `STALE_AFTER_MS = 15 * 60 * 1000` — client-visible stale threshold.
- `REFRESH_TIMEOUT_MS = 15_000` — hard ceiling on the spawned `codex app-server`. The two RPCs are sub-second in practice; a stuck process gets `SIGKILL`'d at this point.
- `RPC_INITIALIZE_TIMEOUT_MS = 8_000` and `RPC_REQUEST_TIMEOUT_MS = 3_000` — per-RPC deadlines. A timed-out request kills the app-server process and fails with `codex RPC timed out waiting for <method>`.
- `OAUTH_REQUEST_TIMEOUT_MS = 10_000` — deadline for OAuth token refresh and direct usage API calls.
- `OAUTH_REFRESH_AFTER_MS = 8 days` — if `auth.json.last_refresh` is older than this or missing, the service refreshes the access token before calling the usage API and writes the updated token bundle back to the same `auth.json`.
- `PROCESS_KILL_GRACE_MS = 1_000` — after the fetch finishes the service first sends `SIGTERM` and gives the process this long to exit cleanly before `SIGKILL`. The fallback timer is `.unref()`'d so it never holds the event loop open.

**Constructor:** `new CodexPlanUsageService(appRoot: string, options?: { dataRoot?: string; rpcInitializeTimeoutMs?: number; rpcRequestTimeoutMs?: number })` — stores the default on-disk cache at `<options.dataRoot || appRoot/data>/codex-plan-usage.json` and profile-specific cache files under `<options.dataRoot || appRoot/data>/codex-plan-usage/<encodeURIComponent(profile.id)>.json`. The RPC timeout overrides are internal test hooks; production uses the constants above.

**Methods:**
- `init()` — loads the default persisted snapshot and every profile snapshot off disk on server startup. Silently ignores `ENOENT`; logs any other read/parse failure and keeps the in-memory snapshot as its initial empty shape.
- `getCached(profile?: CliProfile)` — returns `{ fetchedAt, account, rateLimits, lastError, stale }`. Does not trigger a refresh. Without a profile, or with the plain `server-configured-codex` profile that has no custom command/config/env, reads the default server-configured cache. Account/custom Codex profiles read their isolated cache. `stale` is computed as `now - fetchedAt > STALE_AFTER_MS` (or `true` when `fetchedAt` is null). This is the exact shape returned by `GET /api/chat/codex-plan-usage`.
- `maybeRefresh(reason: string, profile?: CliProfile)` — triggers a refresh for the default runtime or selected profile if all of: no in-flight refresh for that cache key, and at least `REFRESH_MIN_INTERVAL_MS` have passed since the last attempt for that key. Returns the shared in-flight promise when a fetch is already running, or an immediately-resolved promise when the throttle is active. The `reason` string is logged alongside success/failure (`server-start`, `turn-done`).
- `_refresh(reason, profile?)` (private) — calls `fetchPlanUsage(profile)` (OAuth usage API first, app-server fallback). On success stores `{ fetchedAt: now, account, rateLimits, lastError: null }` into the default snapshot or that profile's snapshot. On failure preserves the prior `account` / `rateLimits` values and only overwrites `lastError` — the UI still renders the last-known snapshot.
- `_persist(profile?)` (private) — writes the default snapshot to `<dataRoot>/codex-plan-usage.json` or a profile snapshot to `<dataRoot>/codex-plan-usage/<encoded-profile-id>.json` via `atomicWriteFile`. Failures are logged and swallowed.

**OAuth usage interaction (`fetchFromOAuthUsage`):**
1. Resolve the same Codex runtime/profile environment used for `app-server`; profile `configDir` wins by setting `CODEX_HOME`.
2. Read `<CODEX_HOME || ~/.codex>/auth.json`; only OAuth token bundles under `tokens` are accepted for this direct path. API-key-only auth falls through to app-server.
3. Accept both snake_case and camelCase token keys (`access_token`/`accessToken`, `refresh_token`/`refreshToken`, `id_token`/`idToken`, `account_id`/`accountId`). Decode `id_token` JWT claims for account email and fallback plan metadata.
4. If `last_refresh` is missing or older than 8 days, call `POST https://auth.openai.com/oauth/token` with Codex's OAuth client id, `grant_type: refresh_token`, and `scope: openid profile email`; write refreshed tokens and `last_refresh` back to the same `auth.json` with `atomicWriteFile`.
5. Resolve the usage URL from `chatgpt_base_url` in `<CODEX_HOME || ~/.codex>/config.toml` when present. `https://chatgpt.com` and `https://chat.openai.com` bases normalize to `/backend-api/wham/usage`; non-ChatGPT bases use `/api/codex/usage`.
6. Call the usage API with `Authorization: Bearer <access_token>`, `Accept: application/json`, `User-Agent: AgentCockpit`, and `ChatGPT-Account-Id` when the token bundle includes an account id.
7. Normalize `plan_type`, `rate_limit.primary_window`, `rate_limit.secondary_window`, and `credits` into the same cached `CodexAccount` / `CodexRateLimits` shape used by the app-server path.

**App-server interaction (`fetchFromAppServer`):**
1. Resolve the Codex CLI runtime. Without a profile the command is `codex` and the env inherits `process.env`. With a profile, `profile.command || 'codex'` is used, `profile.env` is merged into the child env, and `profile.configDir` sets `CODEX_HOME`. On Windows, installer-managed Codex resolves to `node.exe` plus the package `codex.js` as the first argument before `.cmd` shim fallback.
2. Build the platform invocation and spawn it with read-only/untrusted app-server arguments: `codex -s read-only -a untrusted app-server` (through `buildCliCommandInvocation` for platform-specific wrappers). Errors from `spawn` itself (rare — only thrown for invalid args) bubble up as `'spawn <command> app-server failed: <msg>'`.
3. Register an `'error'` listener on the proc to capture `ENOENT` (no selected command on `PATH`).
4. `await new Promise(r => setImmediate(r))` — yield once so the async `'error'` event has a chance to fire before any `stdin.write` (which would otherwise crash with `EPIPE` on a non-existent process).
5. If `spawnFailed` is set at this point, throw `'codex app-server unavailable: <msg>'`.
6. Construct an `RpcClient` (see below) bound to the proc and call `initialize` with `{ clientInfo: { name: 'agent-cockpit', title: null, version: '1.0.0' }, capabilities: null }` under the initialize timeout.
7. Issue `account/read` (params `{ refreshToken: false }` — we don't want to trigger an OAuth refresh from a passive read) and `account/rateLimits/read` (no params). `account/read` failures are tolerated because the rate-limit result can still carry plan metadata. A rate-limit RPC error is recoverable when the error message contains a `body={...}` ChatGPT usage payload; this handles Codex CLI decoder drift such as a newly introduced plan type.
8. Normalize both results (see below), preferring `account/read` identity when available and falling back to the recovered usage body identity, then return `{ account, rateLimits }`.
9. **`finally`:** clear the 15s kill timer; if the proc isn't already killed, `SIGTERM` then schedule a `SIGKILL` after `PROCESS_KILL_GRACE_MS` (the fallback timer is `.unref()`'d).

**`RpcClient` (private nested class):** minimal newline-delimited JSON-RPC over `proc.stdin` / `proc.stdout`.
- `nextId` starts at 1; each `request` allocates a fresh id and stores `{ resolve, reject }` in a `pending` map keyed by id.
- The stdout listener buffers partial lines, splits on `\n`, and for each complete line: `JSON.parse`, then if the message has an `id` and no `method` (i.e. it's a response, not a server-to-client notification or request), look up `pending[id]` — `reject(new Error(error.message))` on RPC error, `resolve(result)` otherwise.
- Server-to-client notifications and requests are dropped silently (the cockpit only cares about its own responses).
- On `proc.close` the client rejects every pending promise with `'codex app-server closed'` and clears the map. Subsequent `request()` calls reject immediately with `'codex app-server is closed'`.
- Each request has a timeout. On timeout, the pending request is removed, the app-server process is killed with `SIGKILL`, and the promise rejects with `'codex RPC timed out waiting for <method>'`.

**Response normalization:** every accessor goes through `strOrNull` / `numOrNull` so missing or wrong-typed fields become `null` rather than crashing the renderer.
- `normalizeAccount(raw)` reads `raw.account` and returns `{ type, email, planType }` (or `null` if `account` is absent).
- `normalizeRateLimits(raw)` reads `raw.rateLimits` and returns `{ limitId, limitName, primary, secondary, credits, planType, rateLimitReachedType }` (or `null` if `rateLimits` is absent). OAuth `rate_limit.primary_window` / `secondary_window` are converted into the same shape. Each window is normalized to `{ usedPercent, windowDurationMins, resetsAt }` — `resetsAt` is **epoch seconds** (not ISO string like Claude's `resets_at`).
- `normalizeCredits(raw)` returns `{ hasCredits, unlimited, balance }` where `hasCredits` and `unlimited` are coerced to strict booleans (`=== true`) and `balance` is preserved as a string (Codex returns it pre-formatted, e.g. `'0'`).

**Window semantics:** Codex normally returns two windows per limit: session (`windowDurationMins: 300`) and weekly (`windowDurationMins: 10080`). The service normalizes these roles before caching: a lone weekly window is stored as `secondary`, a session/unknown window is stored as `primary`, and reversed weekly/session or weekly/unknown pairs are swapped. The frontend still uses `windowDurationMins` to label each bar, so a future Codex API change that swaps slots won't mislabel the bars.

**Integration points:**
- `server.ts` — instantiated with `__dirname` plus `config.AGENT_COCKPIT_DATA_DIR`, `init()` on startup then immediate `maybeRefresh('server-start')`. Passed into `createChatRouter` via the `codexPlanUsageService` dependency.
- `src/routes/chat/statusRoutes.ts`:
  - `GET /codex-plan-usage` route returns `getCached()` verbatim. `GET /codex-plan-usage?cliProfileId=<id>` resolves the profile, rejects missing/disabled/non-Codex profiles with `400`, and returns `getCached(profile)` without triggering a refresh.
- `src/routes/chat.ts` stream orchestration:
  - `onDone` stream callback calls `maybeRefresh('turn-done', runtime.profile)` when the resolved backend is Codex. No other backend triggers a refresh for this service.

**Error taxonomy (`lastError` values):**
- `'spawn <command> app-server failed: <msg>'` — synchronous throw from `child_process.spawn`.
- `'<command> app-server unavailable: <msg>'` — async `'error'` event (typically `ENOENT` when the selected command is not on `PATH`).
- `'codex app-server closed'` — the process exited before responding to a pending RPC.
- `'codex app-server is closed'` — a request was issued after the proc had already been closed.
- `'codex RPC timed out waiting for <method>'` — a per-RPC deadline fired; the app-server process was killed.
- Any RPC error message verbatim (e.g. `'auth required'`, `'invalid params'`).
- Any network/TLS error verbatim if `codex` itself fails to reach OpenAI's account API.

## CLI profile configuration and metadata (CoCo C42)

Configuration completeness is shared with desktop controls through
`hasRequiredCliProfileConfig` in browser-safe `src/contracts/cliProfiles.ts`;
`src/services/cliProfiles.ts` re-exports that helper for existing server callers.
This retains the previous connection parser and runtime/default rules, without
treating configuration or model discovery as successful authentication. CoCo
metadata supplies its inline SVG icon to desktop/mobile; no new execution role
is enabled by the C42 client integration.

## Processor selection preflight (CoCo C41)

Global Memory/KB/Context and workspace Context selections preserve explicit
missing/disabled/incomplete IDs on normalization. Runtime resolution never
substitutes another profile for that ID. Shared browser-safe capability policy
in `src/contracts/backendCapabilities.ts` supplies service preflights over
registered static metadata, without model discovery: restricted Memory roles,
tool-enabled conversion/OCR/digestion/dreaming/Context/Routines, and sequential
gleaning. Ingestion clears a rejected adapter before image-only recovery;
Context records resolution errors as failed runs; re-dream validates selection
before wiping synthesis. Defaults for unset selections and legacy adapters
remain unchanged. See [the exact contract](spec-cortex-code.md#processor-selection-boundaries-p6-c41).

### CoCo profile-local effort and OCR selection (P7 C46)

`chat/attachments.ts` resolves explicit `contracts/streams.ts` upload filename
references to server-owned metadata before the stream route accepts a turn.
Resolve only regular files directly under the real conversation upload root;
reject missing files, nested paths and symlinks without persisting a message or
starting a CLI. Pass metadata/root to adapters, retain their own media gates,
and never parse prose for native image paths. Immediate/queued clients send
references alongside the existing uploaded-file wire text. The focused resolver
and HTTP/native CoCo tests cover containment and actual PNG blocks.

`chat/conversationPolicy.ts` preserves a recognized requested EffortLevel for
CoCo with a named model because the adapter's static model list is intentionally
empty; profile-local native configuration validates actual support before
inference. `ChatService` passes backend identity into the pure policy for create,
model updates and effort updates. Other harnesses keep their supported-level
fallback/downgrade behavior. Do not introduce native discovery inside workspace
index locks. Storage formats and public facade signatures stay unchanged.

`contracts/uploads.ts` adds optional model/effort invocation overrides to OCR.
The upload route validates shape/effort enum, applies image eligibility to the
chosen model, and calls the existing tool-enabled one-shot with those values;
omission falls back to saved conversation selection. Neither override mutates
stored chat model/effort or enables an unverified CoCo media model/version.
Desktop and mobile pass current composer values. Profile locking/repair,
conversation-owned path checks and processor retry/deadline policies stay intact.


## CoCo capability deferrals and final review (C56–C59)

The dedicated adapter retains goals:false, agents:false, stdinInput:false and
platform-scoped oneShot.restrictedText with exact C35 distribution checks at
execution. Strict Memory uses the dedicated native headless JSONL modules in
[the CoCo contract](spec-cortex-code.md#restricted-text-processors-p6-c35).
Direct native PDF/audio/video transports and
Snowflake pricing/account panels are not enabled. The complete rationale,
required evidence and enabled PNG/tool-enabled workflow boundaries are in
[the CoCo capability decisions](research/cortex-code-capability-decisions.md).
Goal routes reject before adapter invocation; deferred media fails before native
prompt, and valid decision replies remain separate from unsolicited steering.
Shared terminal credentials are the supported setup path; explicit custom homes
are not a two-account isolation claim. No service ownership, protocol or schema
changes are introduced by this review.
