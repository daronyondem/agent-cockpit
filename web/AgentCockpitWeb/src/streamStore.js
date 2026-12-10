import { parseGoalAiCreditLimit } from '../../../src/contracts/goals';
/* Agent Cockpit v2 — per-conversation stream store.

   Lifts streaming state out of the ChatLive view so that switching
   conversations does NOT abort an in-flight stream. Each conversation the
   user has visited this session owns its own entry in `states`, with its
   own WebSocket, accumulated messages, and streaming flags. The sidebar
   reads a compact `uiState` for every entry so multiple rows can light
   up at once ("streaming", "error", null = idle).

   Exported as `StreamStore`. React views subscribe through the
   `useConversationState(convId)` / `useConvStates()` hooks defined in
   shell.jsx, which simply forward to `subscribe` / `subscribeGlobal`. */

import { AgentApi } from './api.js';
import { PlanUsageStore } from './planUsageStore.js';
import { KiroPlanUsageStore } from './kiroPlanUsageStore.js';
import { GrokPlanUsageStore } from './grokPlanUsageStore.js';
import { CodexPlanUsageStore } from './codexPlanUsageStore.js';
import { CopilotPlanUsageStore } from './copilotPlanUsageStore.js';
import { cleanGoalObjectiveText, goalSnapshotTimeMs, isActiveGoal } from './goalState.js';
import { reduceStreamFrame, mergeInitialStreamMessages } from './stream/streamFrameReducer.ts';

  /** @typedef {import('../../../src/contracts/streams').ConversationInputRequest} ConversationInputRequest */
  /** @typedef {import('../../../src/contracts/streams').SendMessageRequest} SendMessageRequest */
  /** @typedef {{
   *   type: 'planApproval', planContent: string,
   * } | {
   *   type: 'userQuestion', question: string, options: Array<{label:string, description?:string}>,
   * }} PendingInteraction */

  /** @typedef {'image'|'pdf'|'text'|'code'|'md'|'folder'|'file'} AttachmentKind */

  /** @typedef {{
   *   name: string, path: string, size?: number,
   *   kind: AttachmentKind, meta?: string,
   * }} AttachmentMeta */

  /** @typedef {{ content: string, attachments?: AttachmentMeta[] }} QueuedMessage */

  /** @typedef {{
   *   id: string, file: File,
   *   status: 'uploading' | 'done' | 'error',
   *   progress: number,
   *   result: AttachmentMeta | null,
   *   xhr: XMLHttpRequest | null,
   *   error: string | null,
   *   ocrStatus?: 'idle' | 'running' | 'done' | 'error',
   *   ocrMarkdown?: string | null,
   *   ocrError?: string | null,
   * }} PendingAttachment */

  /** @typedef {{
   *   backend?: 'codex'|'claude-code',
   *   threadId?: string | null,
   *   sessionId?: string | null,
   *   objective: string,
   *   status: 'active' | 'paused' | 'budgetLimited' | 'complete' | 'cleared' | 'unknown',
   *   supportedActions?: { clear?: boolean, stopTurn?: boolean, pause?: boolean, resume?: boolean },
   *   tokenBudget?: number | null,
   *   tokensUsed?: number | null,
   *   timeUsedSeconds?: number | null,
   *   createdAt?: number | null,
   *   updatedAt?: number | null,
   * }} ThreadGoal */

  /** @typedef {{
   *   convId: string,
   *   conv: object | null,
   *   messages: object[],
   *   messageWindow: object | null,
   *   pinnedMessages: object[],
   *   loadingOlder: boolean,
   *   loadingAround: boolean,
   *   input: string,
   *   sending: boolean,
   *   streaming: boolean,
   *   loadError: string | null,
   *   streamError: string | null,
   *   streamErrorSource: string | null,
   *   usage: object | null,
   *   streamingMsgId: string | null,
   *   loaded: boolean,
   *   ws: WebSocket | null,
   *   wsOpening: Promise<void> | null,
   *   wsReconnectAttempts: number,
   *   wsReconnectTimer: number | null,
   *   lastFrameAt: number | null,
   *   replayActive: boolean,
   *   reconcileTimer: number | null,
   *   uiState: 'streaming' | 'awaiting' | 'error' | null,
   *   unread: boolean,
   *   pendingInteraction: PendingInteraction | null,
   *   respondPending: boolean,
   *   composerCliProfileId: string | null,
   *   composerBackend: string | null,
   *   composerModel: string | null,
   *   composerEffort: string | null,
   *   composerClaudeCodeMode: string | null,
   *   composerServiceTier: string | null,
   *   goal: ThreadGoal | null,
   *   goalUpdatedAtMs: number | null,
   *   goalMode: boolean,
   *   pendingAttachments: PendingAttachment[],
   *   queue: QueuedMessage[],
   * }} ConvState */

  /** @type {Map<string, ConvState>} */
  const states = new Map();
  /** @type {Map<string, Set<() => void>>} */
  const convSubs = new Map();
  /** @type {Set<() => void>} */
  const globalSubs = new Set();
  /* Which conv the user is currently viewing. When a stream finishes on any
     other conv we flag it as unread so the sidebar can highlight it. The
     shell keeps this in sync via setActiveConvId in onSelectConv. */
  let activeConvId = null;

  /* Conversation list — single source of truth for the sidebar and any
     other consumer that wants to render the list. The store reflects the
     last `loadConvList({query, archived})` call; toggling views or typing
     a search re-fetches. Targeted mutations (title_updated, archive,
     delete, rename, create) patch the in-memory list so other views update
     without a server round-trip. */
  const convList = {
    items: null,        // null = not loaded yet, [] = empty, [...] = loaded
    error: null,
    query: '',
    archived: false,
    loading: false,
    reqGen: 0,          // race-cancellation gen counter for loadConvList
  };
  const convListPendingPatches = new Map();
  /** @type {Set<() => void>} */
  const convListSubs = new Set();

  /* Draft localStorage persistence — survives tab crash / reload so the user
     doesn't lose a half-written message. Only text + *completed* attachments
     (those with a server path) are persisted; in-flight uploads can't be
     serialized since the File bytes would need to replay. */
  const DRAFT_KEY_PREFIX = 'ac:v2:draft:';
  const DRAFT_DEBOUNCE_MS = 150;
  const RECONNECT_MAX_ATTEMPTS = 5;
  const RECONNECT_BASE_MS = 1000;
  const RECONNECT_MAX_MS = 10000;
  const RECONCILE_AFTER_OPEN_MS = 150;
  const CHAT_WINDOW_TAIL_LIMIT = 160;
  const CHAT_WINDOW_PAGE_LIMIT = 80;
  const CHAT_WINDOW_AROUND_BEFORE = 80;
  const CHAT_WINDOW_AROUND_AFTER = 80;
  const CHAT_WINDOW_MAX_MESSAGES = 320;
  const draftSaveTimers = new Map();
  const queuePersistStates = new Map();
  const ocrJobs = new Map();

  function draftKey(convId){ return DRAFT_KEY_PREFIX + convId; }

  function serializeDraftAttachments(pending){
    return (pending || [])
      .filter(f => f.status === 'done' && f.result && f.result.path)
      .map(f => f.result);
  }

  function writeDraft(convId, text, pendingAttachments){
    try {
      const atts = serializeDraftAttachments(pendingAttachments);
      const trimmed = (text || '').trim();
      if (!trimmed && atts.length === 0) {
        localStorage.removeItem(draftKey(convId));
        return;
      }
      localStorage.setItem(draftKey(convId), JSON.stringify({ text: text || '', attachments: atts }));
    } catch { /* quota / private mode — in-memory state still works */ }
  }

  function readDraft(convId){
    try {
      const raw = localStorage.getItem(draftKey(convId));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      return {
        text: typeof parsed.text === 'string' ? parsed.text : '',
        attachments: Array.isArray(parsed.attachments) ? parsed.attachments : [],
      };
    } catch { return null; }
  }

  function clearDraft(convId){
    const t = draftSaveTimers.get(convId);
    if (t) { clearTimeout(t); draftSaveTimers.delete(convId); }
    try { localStorage.removeItem(draftKey(convId)); } catch {}
  }

  function scheduleDraftSave(convId){
    const existing = draftSaveTimers.get(convId);
    if (existing) clearTimeout(existing);
    const t = setTimeout(() => {
      draftSaveTimers.delete(convId);
      const s = states.get(convId);
      if (!s) return;
      writeDraft(convId, s.input, s.pendingAttachments);
    }, DRAFT_DEBOUNCE_MS);
    draftSaveTimers.set(convId, t);
  }

  /* Cancels any pending debounced save and writes the current state to
     localStorage immediately. Called before the optimistic-wipe in send()
     so a timer firing post-wipe doesn't clobber the persisted draft a
     session-expired refresh depends on. */
  function flushDraftNow(convId){
    const t = draftSaveTimers.get(convId);
    if (t) { clearTimeout(t); draftSaveTimers.delete(convId); }
    const s = states.get(convId);
    if (s) writeDraft(convId, s.input, s.pendingAttachments);
  }

  /* Rebuilds PendingAttachment rows from persisted AttachmentMeta entries.
     The `file` field is a stub with just name/size since we lost the File
     blob — the existing attachment-chip renderer guards on `f.type &&
     f.type.startsWith('image/')` so the missing type naturally skips the
     URL.createObjectURL path. `restored: true` marks the row for any callers
     that want to distinguish rehydrated from live uploads. */
  function hydrateAttachmentsFromDraft(atts){
    return (atts || []).map(meta => ({
      id: 'pa-' + Date.now() + '-' + Math.random().toString(16).slice(2, 8),
      file: { name: meta.name || '', size: meta.size || 0 },
      status: 'done',
      progress: 100,
      result: meta,
      xhr: null,
      error: null,
      restored: true,
    }));
  }

  function blankState(convId){
    return {
      convId,
      conv: null,
      messages: [],
      messageWindow: null,
      pinnedMessages: [],
      loadingOlder: false,
      loadingAround: false,
      input: '',
      sending: false,
      streaming: false,
      loadError: null,
      streamError: null,
      streamErrorSource: null,
      usage: null,
      streamingMsgId: null,
      loaded: false,
      ws: null,
      wsOpening: null,
      wsReconnectAttempts: 0,
      wsReconnectTimer: null,
      lastFrameAt: null,
      replayActive: false,
      reconcileTimer: null,
      uiState: null,
      unread: false,
      pendingInteraction: null,
      inputTurnId: null,
      inputError: null,
      steeringPending: false,
      respondPending: false,
      composerCliProfileId: null,
      composerBackend: null,
      composerModel: null,
      composerEffort: null,
      composerClaudeCodeMode: null,
      composerServiceTier: null,
      goal: null,
      goalUpdatedAtMs: null,
      goalMode: false,
      pendingAttachments: [],
      queue: [],
      queueSuspended: false,
      planModeActive: false,
      resetting: false,
    };
  }

  function ensureState(convId){
    if (!states.has(convId)) states.set(convId, blankState(convId));
    return states.get(convId);
  }

  function getState(convId){
    return states.get(convId) || null;
  }

  function sidebarStateForConvState(s){
    if (!s) return null;
    if (s.uiState) return s.uiState;
    if (isActiveGoal(s.goal)) return 'streaming';
    if (s.unread) return 'unread';
    return 'idle';
  }

  function commit(convId, next, prev, wasNew){
    states.set(convId, next);
    const subs = convSubs.get(convId);
    if (subs) subs.forEach(l => { try { l(); } catch {} });
    if (wasNew || sidebarStateForConvState(prev) !== sidebarStateForConvState(next)) {
      globalSubs.forEach(l => { try { l(); } catch {} });
    }
  }

  function update(convId, patch){
    const wasNew = !states.has(convId);
    const prev = ensureState(convId);
    const next = typeof patch === 'function' ? patch(prev) : { ...prev, ...patch };
    if (next === prev) return;
    commit(convId, next, prev, wasNew);
  }

  function subscribe(convId, listener){
    if (!convSubs.has(convId)) convSubs.set(convId, new Set());
    convSubs.get(convId).add(listener);
    return () => {
      const set = convSubs.get(convId);
      if (!set) return;
      set.delete(listener);
      if (set.size === 0) convSubs.delete(convId);
    };
  }

  function subscribeGlobal(listener){
    globalSubs.add(listener);
    return () => { globalSubs.delete(listener); };
  }

  function convStates(){
    const out = {};
    for (const [id, s] of states) {
      if (s.uiState) out[id] = s.uiState;
      else if (isActiveGoal(s.goal)) out[id] = 'streaming';
      else if (s.unread) out[id] = 'unread';
      /* 'idle' sentinel — touched conv with no active state and no unread
         flag. Sidebar uses this to override any stale `c.unread=true` left
         in the server-cached conversation list (from before the user marked
         it read this session). For untouched convs (no ConvState), c.unread
         is the source of truth. */
      else out[id] = 'idle';
    }
    return out;
  }

  function shouldPreserveLocalRuntimeGoalOnNull(cur){
    const goal = cur && cur.goal;
    if (!goal || goal.status !== 'active') return false;
    return goal.source === 'runtime' || cur.streaming || cur.sending;
  }

  function applyGoalSnapshot(convId, goal, opts = {}){
    if (!goal) {
      update(convId, cur => {
        if (opts.preserveLocalRuntimeGoal && shouldPreserveLocalRuntimeGoalOnNull(cur)) return cur;
        return { ...cur, goal: null, goalUpdatedAtMs: Date.now() };
      });
      return;
    }
    const incomingAt = goalSnapshotTimeMs(goal);
    update(convId, cur => {
      if (incomingAt && cur.goalUpdatedAtMs && incomingAt < cur.goalUpdatedAtMs) return cur;
      return {
        ...cur,
        goal,
        goalUpdatedAtMs: incomingAt || cur.goalUpdatedAtMs || null,
      };
    });
  }

  function optimisticGoalActions(backend){
    const isClaude = isClaudeCodeBackend(backend);
    return { clear: backend !== 'copilot', stopTurn: true, pause: !isClaude, resume: !isClaude };
  }

  function isClaudeCodeBackend(backend){
    return backend === 'claude-code' || backend === 'claude-code-interactive';
  }

  function resolveComposerClaudeCodeMode(backend, composerMode, convMode){
    const raw = composerMode !== null ? composerMode : (convMode || null);
    if (!isClaudeCodeBackend(backend)) {
      return { shouldSend: false, bodyValue: undefined, persistedValue: undefined };
    }
    if (raw === 'ultracode') {
      return { shouldSend: true, bodyValue: 'ultracode', persistedValue: 'ultracode' };
    }
    if (raw === 'default') {
      return { shouldSend: true, bodyValue: null, persistedValue: undefined };
    }
    return { shouldSend: false, bodyValue: undefined, persistedValue: undefined };
  }

  function upsertPersistedMessage(convId, message){
    if (!message || !message.id) return;
    update(convId, cur => {
      return { ...cur, messages: upsertMessageList(cur.messages, message) };
    });
    bumpConvListActivity(convId, message.timestamp);
  }

  function upsertMessageList(messages, message){
    if (!message || !message.id) return Array.isArray(messages) ? messages : [];
    const list = Array.isArray(messages) ? messages : [];
    const existing = list.findIndex(m => m.id === message.id);
    if (existing < 0) return [...list, message];
    const next = list.slice();
    next[existing] = message;
    return next;
  }

  /* ── Conversation list ─────────────────────────────────────────────── */

  function notifyConvList(){
    convListSubs.forEach(l => { try { l(); } catch {} });
  }

  function subscribeConvList(listener){
    convListSubs.add(listener);
    return () => { convListSubs.delete(listener); };
  }

  function getConvList(){ return convList; }

  function applyPendingConvListPatches(items){
    if (!Array.isArray(items) || convListPendingPatches.size === 0) return items;
    const applied = new Set();
    const next = items.map(item => {
      const patch = convListPendingPatches.get(item.id);
      if (!patch) return item;
      applied.add(item.id);
      return { ...item, ...patch };
    });
    applied.forEach(id => convListPendingPatches.delete(id));
    return next;
  }

  /* Fetch conversations matching the given filters and replace `items`.
     `reqGen` drops responses for any fetch that has been overtaken by a
     newer one (e.g. fast typing in the search box). */
  async function loadConvList(opts){
    const nextQuery = (opts && typeof opts.query === 'string') ? opts.query : '';
    const nextArchived = !!(opts && opts.archived);
    const gen = ++convList.reqGen;
    convList.query = nextQuery;
    convList.archived = nextArchived;
    convList.items = null;
    convList.error = null;
    convList.loading = true;
    notifyConvList();
    try {
      const items = await AgentApi.listConversations({ q: nextQuery, archived: nextArchived });
      if (gen !== convList.reqGen) return;
      convList.items = applyPendingConvListPatches(items);
      convList.loading = false;
      notifyConvList();
    } catch (err) {
      if (gen !== convList.reqGen) return;
      convList.error = err.message || String(err);
      convList.loading = false;
      notifyConvList();
    }
  }

  function refreshConvList(){
    return loadConvList({ query: convList.query, archived: convList.archived });
  }

  /* Seeds `uiState: 'streaming'` for conversations whose CLI stream is
     still alive on the server but whose per-conv ConvState was wiped by a
     page refresh. Called once on sidebar mount. Without this the sidebar
     would show gray dots for live streams until the user clicked into
     each one to trigger a WS reconnect + replay.

     Only seeds convs that don't already have an open WS (where the real
     stream state is already being tracked). If a seeded stream finishes
     while the user never clicks in, the dot stays blue until the next
     refresh — acceptable trade-off vs. opening a WS per conv. */
  async function hydrateActiveStreams(){
    let ids;
    try {
      ids = await AgentApi.getActiveStreams();
    } catch {
      return; // non-fatal — silent on network/auth errors
    }
    if (!Array.isArray(ids) || ids.length === 0) return;
    for (const id of ids) {
      const cur = states.get(id);
      if (cur && cur.ws) continue; // real WS already tracking state
      update(id, { streaming: true, uiState: 'streaming', streamError: null, streamErrorSource: null });
    }
  }

  function patchConvListItem(convId, patch){
    if (!Array.isArray(convList.items)) {
      convListPendingPatches.set(convId, { ...(convListPendingPatches.get(convId) || {}), ...patch });
      return;
    }
    let changed = false;
    const next = convList.items.map(c => {
      if (c.id !== convId) return c;
      changed = true;
      return { ...c, ...patch };
    });
    if (!changed) {
      convListPendingPatches.set(convId, { ...(convListPendingPatches.get(convId) || {}), ...patch });
      return;
    }
    convList.items = next;
    notifyConvList();
  }

  function removeConvListItem(convId){
    if (!Array.isArray(convList.items)) return;
    const next = convList.items.filter(c => c.id !== convId);
    if (next.length === convList.items.length) return;
    convList.items = next;
    notifyConvList();
  }

  /* Bump a sidebar row's `updatedAt` and re-sort the list. The server bumps
     `lastActivity` on every persisted user/assistant message, but the sidebar
     holds a snapshot from its last full fetch — without this, the relative
     time label and row order go stale until the next list reload. */
  function bumpConvListActivity(convId, iso){
    if (!Array.isArray(convList.items)) return;
    const stamp = iso || new Date().toISOString();
    let found = false;
    const patched = convList.items.map(c => {
      if (c.id !== convId) return c;
      found = true;
      return { ...c, updatedAt: stamp };
    });
    if (!found) return;
    patched.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    convList.items = patched;
    notifyConvList();
  }

  function prependConvListItem(conv){
    if (!conv || !conv.id) return;
    if (!Array.isArray(convList.items)) return;
    if (convList.items.some(c => c.id === conv.id)) return;
    convList.items = [conv, ...convList.items];
    notifyConvList();
  }

  /* Infer an AttachmentKind from a file path's extension. Mirrors the
     server-side helper so legacy `[Uploaded files: …]` transcripts can be
     parsed and typed on the client when historical messages are read. */
  function attachmentKindFromPath(p){
    const name = String(p || '').split('/').pop() || '';
    const dot = name.lastIndexOf('.');
    const ext = dot >= 0 ? name.slice(dot).toLowerCase() : '';
    if (!ext) return 'file';
    if (['.png','.jpg','.jpeg','.gif','.webp','.svg','.bmp','.avif'].includes(ext)) return 'image';
    if (ext === '.pdf') return 'pdf';
    if (ext === '.md' || ext === '.markdown') return 'md';
    if (['.txt','.log','.csv','.tsv','.rtf'].includes(ext)) return 'text';
    if (['.ts','.tsx','.js','.jsx','.mjs','.cjs','.py','.go','.rs','.java','.kt','.cs','.cpp','.cc','.c','.h','.hpp','.rb','.php','.swift','.scala','.sh','.bash','.zsh','.fish','.yaml','.yml','.json','.toml','.xml','.html','.css','.scss','.sass','.less','.sql','.graphql'].includes(ext)) return 'code';
    return 'file';
  }

  /* Best-effort parse of a legacy `[Uploaded files: p1, p2]` tag that used to
     be appended to user message content strings. Returns the cleaned content
     plus typed attachments (extension-inferred kind only; size/pages/lines
     metadata is not available for legacy transcripts). */
  function parseUploadedFilesTag(content){
    if (typeof content !== 'string') return null;
    const match = content.match(/\n*\[Uploaded files: ([^\]]+)\]\s*$/);
    if (!match) return null;
    const paths = match[1].split(',').map(p => p.trim()).filter(Boolean);
    if (!paths.length) return null;
    const attachments = paths.map(abs => ({
      name: abs.split('/').pop() || abs,
      path: abs,
      kind: attachmentKindFromPath(abs),
    }));
    return { content: content.slice(0, match.index).replace(/\s+$/, ''), attachments };
  }

  function streamErrorInfoFromMessage(msg){
    if (!msg || typeof msg !== 'object' || !msg.streamError) return null;
    const err = msg.streamError;
    const message = err && typeof err.message === 'string' && err.message
      ? err.message
      : (typeof msg.content === 'string' && msg.content ? msg.content : 'Stream error');
    const source = err && typeof err.source === 'string' ? err.source : null;
    return { message, source };
  }

  function activeStreamErrorFromMessages(messages){
    if (!Array.isArray(messages)) return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (!msg || typeof msg !== 'object') continue;
      if (msg.role === 'assistant' && msg.streamError) {
        return streamErrorInfoFromMessage(msg);
      }
      if (msg.role === 'assistant' || msg.role === 'user') return null;
    }
    return null;
  }

  function normalizeMessageWindow(data, messages){
    const window = data && data.messageWindow && typeof data.messageWindow === 'object'
      ? data.messageWindow
      : null;
    if (window) {
      return {
        messages,
        total: Number.isFinite(window.total) ? window.total : messages.length,
        startIndex: Number.isFinite(window.startIndex) ? window.startIndex : 0,
        endIndex: Number.isFinite(window.endIndex) ? window.endIndex : messages.length,
        hasOlder: !!window.hasOlder,
        hasNewer: !!window.hasNewer,
      };
    }
    return {
      messages,
      total: messages.length,
      startIndex: 0,
      endIndex: messages.length,
      hasOlder: false,
      hasNewer: false,
    };
  }

  function normalizePinnedMessages(data, fallbackMessages){
    if (data && Array.isArray(data.pinnedMessages)) {
      return data.pinnedMessages
        .filter(entry => entry && entry.message && entry.message.id)
        .map(entry => ({
          index: Number.isFinite(entry.index) ? entry.index : -1,
          message: entry.message,
        }));
    }
    return (fallbackMessages || [])
      .map((message, index) => message && message.pinned ? { index, message } : null)
      .filter(Boolean);
  }

  function mergeMessagePages(prefix, current){
    const seen = new Set();
    const merged = [];
    for (const message of prefix || []) {
      if (!message || !message.id || seen.has(message.id)) continue;
      seen.add(message.id);
      merged.push(message);
    }
    for (const message of current || []) {
      if (!message || !message.id || seen.has(message.id)) continue;
      seen.add(message.id);
      merged.push(message);
    }
    return merged;
  }

  function readWindowMessages(data){
    return Array.isArray(data && data.messages) ? data.messages : [];
  }

  async function fetchConversationTail(convId){
    if (AgentApi.conv && AgentApi.conv.getConversation) {
      return AgentApi.conv.getConversation(convId, {
        messageWindow: 'tail',
        limit: CHAT_WINDOW_TAIL_LIMIT,
      });
    }
    const res = await AgentApi.fetch('conversations/' + encodeURIComponent(convId));
    return res.json();
  }

  async function fetchMessageWindow(convId, params){
    if (AgentApi.conv && AgentApi.conv.getMessageWindow) {
      return AgentApi.conv.getMessageWindow(convId, params);
    }
    const query = new URLSearchParams(
      Object.entries(params || {}).filter(([, value]) => value != null && value !== '')
    ).toString();
    const path = 'conversations/' + encodeURIComponent(convId) + '/messages' + (query ? '?' + query : '');
    const res = await AgentApi.fetch(path);
    return res.json();
  }

  async function load(convId){
    const s = ensureState(convId);
    if (s.loaded || s.loadError) return;
    try {
      const data = await fetchConversationTail(convId);
      const messages = readWindowMessages(data);
      const messageWindow = normalizeMessageWindow(data, messages);
      const pinnedMessages = normalizePinnedMessages(data, messages);
      const persistedStreamError = activeStreamErrorFromMessages(messages);
      const restoredQueue = Array.isArray(data.messageQueue) ? data.messageQueue : [];
      /* Tab-crash draft rehydration — only restore if the in-memory composer
         hasn't been touched (empty input + no pending files). If the user has
         already typed something this session, the live state wins and we
         leave the persisted draft alone. */
      const draft = (!s.input && s.pendingAttachments.length === 0)
        ? readDraft(convId)
        : null;
      console.log('[diag]', new Date().toISOString(), 'load-result',
        'conv=' + convId.slice(0,8),
        'msgCount=' + (Array.isArray(data.messages) ? data.messages.length : 0));
      update(convId, cur => ({
        ...cur,
        conv: data,
        messages: mergeInitialStreamMessages(messages, cur.messages),
        messageWindow,
        pinnedMessages,
        loadingOlder: false,
        loadingAround: false,
        usage: data.sessionUsage || null,
        queue: restoredQueue,
        streamError: persistedStreamError ? persistedStreamError.message : null,
        streamErrorSource: persistedStreamError ? persistedStreamError.source : null,
        uiState: persistedStreamError ? 'error' : cur.uiState,
        /* Mark a non-empty restored queue as suspended so the auto-drainer
           bails until the user explicitly resumes or clears. Mirrors V1
           `conversations.js:715`: queue items restored from a previous
           session shouldn't auto-fire — they may be stale, and the user
           needs a chance to review. */
        queueSuspended: restoredQueue.length > 0 && !cur.streaming,
        loaded: true,
        /* Hydrate composer picker state from the conv record only if the user
           hasn't already touched it this session. Null = never-touched. */
        composerCliProfileId: cur.composerCliProfileId != null ? cur.composerCliProfileId : (data.cliProfileId || null),
        composerBackend: cur.composerBackend != null ? cur.composerBackend : (data.backend || null),
        composerModel:   cur.composerModel   != null ? cur.composerModel   : (data.model   || null),
        composerEffort:  cur.composerEffort  != null ? cur.composerEffort  : (data.effort  || null),
        composerClaudeCodeMode: cur.composerClaudeCodeMode != null ? cur.composerClaudeCodeMode : (data.claudeCodeMode || null),
        composerServiceTier: cur.composerServiceTier != null ? cur.composerServiceTier : (data.serviceTier || null),
        input: draft ? draft.text : cur.input,
        pendingAttachments: draft && draft.attachments.length
          ? hydrateAttachmentsFromDraft(draft.attachments)
          : cur.pendingAttachments,
      }));
      if ((data.backend === 'codex' || data.backend === 'claude-code' || data.backend === 'claude-code-interactive' || data.backend === 'grok-build' || data.backend === 'copilot') && AgentApi.conv && AgentApi.conv.getGoal) {
        AgentApi.conv.getGoal(convId)
          .then(goalData => {
            const goal = goalData && goalData.goal ? goalData.goal : null;
            applyGoalSnapshot(convId, goal);
          })
          .catch(() => {});
      } else {
        applyGoalSnapshot(convId, null);
      }
    } catch (err) {
      update(convId, { loadError: err.message || String(err) });
    }
  }

  async function refreshLoadedConversations(convIds){
    const ids = Array.from(new Set((convIds || []).filter(Boolean)));
    await Promise.all(ids.map(async (convId) => {
      const s = states.get(convId);
      if (!s || !s.loaded) return false;
      try {
        await refreshConversationFromServer(convId, null, true);
        update(convId, { loadError: null, loaded: true });
        applyGoalSnapshot(convId, null);
        return true;
      } catch (err) {
        update(convId, { loadError: err.message || String(err) });
        return false;
      }
    }));
  }

  async function refreshGoal(convId){
    const s = states.get(convId);
    if (!s || !AgentApi.conv || !AgentApi.conv.getGoal) return null;
    const backend = (s.conv && s.conv.backend) || s.composerBackend || null;
    if (backend && backend !== 'codex' && backend !== 'claude-code' && backend !== 'claude-code-interactive' && backend !== 'grok-build' && backend !== 'copilot') {
      applyGoalSnapshot(convId, null);
      return null;
    }
    try {
      const goalData = await AgentApi.conv.getGoal(convId);
      const goal = goalData && goalData.goal ? goalData.goal : null;
      applyGoalSnapshot(convId, goal, { preserveLocalRuntimeGoal: true });
      return goal;
    } catch {
      return null;
    }
  }

  function clearReconnectTimer(convId){
    const s = states.get(convId);
    if (!s || !s.wsReconnectTimer) return;
    clearTimeout(s.wsReconnectTimer);
    update(convId, { wsReconnectTimer: null });
  }

  function clearReconcileTimer(convId){
    const s = states.get(convId);
    if (!s || !s.reconcileTimer) return;
    clearTimeout(s.reconcileTimer);
    update(convId, { reconcileTimer: null });
  }

  function scheduleReconnect(convId){
    const s = states.get(convId);
    if (!s) return;
    if (!(s.streaming || s.uiState === 'streaming')) return;
    if (s.wsReconnectTimer) return;
    const attempts = s.wsReconnectAttempts || 0;
    if (attempts >= RECONNECT_MAX_ATTEMPTS) {
      update(convId, {
        streamError: 'WebSocket reconnect failed',
        streamErrorSource: null,
        uiState: 'error',
        wsReconnectTimer: null,
      });
      return;
    }
    const delay = Math.min(RECONNECT_BASE_MS * Math.pow(2, attempts), RECONNECT_MAX_MS);
    const timer = setTimeout(() => {
      update(convId, cur => ({
        ...cur,
        wsReconnectTimer: null,
        wsReconnectAttempts: (cur.wsReconnectAttempts || 0) + 1,
      }));
      ensureWsOpen(convId).catch(() => {
        scheduleReconnect(convId);
      });
    }, delay);
    update(convId, { wsReconnectTimer: timer });
  }

  async function reconcileActiveStream(convId, ws){
    const s = states.get(convId);
    if (!s || s.ws !== ws) return;
    if (!(s.streaming || s.uiState === 'streaming')) return;
    let ids;
    try {
      ids = await AgentApi.getActiveStreams();
    } catch {
      return;
    }
    const cur = states.get(convId);
    if (!cur || cur.ws !== ws) return;
    if (Array.isArray(ids) && ids.includes(convId)) return;
    try {
      await refreshConversationFromServer(convId);
    } catch {
      // Best-effort backstop only. Normal replay remains the primary path.
    }
  }

  async function refreshConversationFromServer(convId, opts, freshSession){
    const data = await fetchConversationTail(convId);
    const messages = readWindowMessages(data);
    const messageWindow = normalizeMessageWindow(data, messages);
    const pinnedMessages = normalizePinnedMessages(data, messages);
    const persistedStreamError = activeStreamErrorFromMessages(messages);
    const fallbackStreamError = opts && typeof opts.streamError === 'string'
      ? { message: opts.streamError, source: typeof opts.streamErrorSource === 'string' ? opts.streamErrorSource : null }
      : null;
    const streamErrorInfo = freshSession ? null : (persistedStreamError || fallbackStreamError);
    const streamError = streamErrorInfo ? streamErrorInfo.message : null;
    update(convId, next => ({
      ...next,
      conv: data,
      messages,
      messageWindow,
      pinnedMessages,
      loadingOlder: false,
      loadingAround: false,
      usage: data.sessionUsage || null,
      queue: Array.isArray(data.messageQueue) ? data.messageQueue : (freshSession ? [] : next.queue),
      streaming: false,
      streamingMsgId: null,
      pendingInteraction: null,
      goal: freshSession ? null : next.goal,
      inputTurnId: null,
      inputError: freshSession ? null : next.inputError,
      goalMode: freshSession ? false : next.goalMode,
      planModeActive: false,
      replayActive: false,
      reconcileTimer: null,
      wsReconnectAttempts: 0,
      streamError,
      streamErrorSource: streamErrorInfo ? streamErrorInfo.source : null,
      uiState: streamError ? 'error' : null,
      composerCliProfileId: freshSession ? (data.cliProfileId || null) : next.composerCliProfileId,
      composerBackend: freshSession ? (data.backend || null) : next.composerBackend,
      composerModel: freshSession ? (data.model || null) : next.composerModel,
      composerEffort: freshSession ? (data.effort || null) : next.composerEffort,
      composerClaudeCodeMode: freshSession ? (data.claudeCodeMode || null) : next.composerClaudeCodeMode,
      composerServiceTier: freshSession ? (data.serviceTier || null) : next.composerServiceTier,
    }));
    if (data && typeof data.title === 'string') {
      patchConvListItem(convId, { title: data.title });
    }
    if (!streamError && !freshSession) drainQueueIfReady(convId);
    return data;
  }

  async function loadTailMessages(convId){
    const data = await fetchConversationTail(convId);
    const messages = readWindowMessages(data);
    const messageWindow = normalizeMessageWindow(data, messages);
    const pinnedMessages = normalizePinnedMessages(data, messages);
    const persistedStreamError = activeStreamErrorFromMessages(messages);
    update(convId, cur => ({
      ...cur,
      conv: data,
      messages,
      messageWindow,
      pinnedMessages,
      loadingOlder: false,
      loadingAround: false,
      usage: data.sessionUsage || cur.usage || null,
      queue: Array.isArray(data.messageQueue) ? data.messageQueue : cur.queue,
      streamError: persistedStreamError ? persistedStreamError.message : null,
      streamErrorSource: persistedStreamError ? persistedStreamError.source : null,
      uiState: persistedStreamError ? 'error' : (cur.uiState === 'error' ? null : cur.uiState),
    }));
    return data;
  }

  async function loadOlderMessages(convId){
    const cur = states.get(convId);
    if (!cur || cur.loadingOlder) return null;
    const first = (cur.messages || []).find(message => message && message.id);
    if (!first) return null;
    const currentWindow = cur.messageWindow || null;
    if (currentWindow && currentWindow.hasOlder === false) return null;

    update(convId, { loadingOlder: true });
    try {
      const data = await fetchMessageWindow(convId, {
        before: first.id,
        limit: CHAT_WINDOW_PAGE_LIMIT,
      });
      const olderMessages = readWindowMessages(data);
      const pageWindow = normalizeMessageWindow(data, olderMessages);
      const pinnedMessages = normalizePinnedMessages(data, cur.messages);
      update(convId, next => {
        const merged = mergeMessagePages(olderMessages, next.messages);
        const pruned = merged.length > CHAT_WINDOW_MAX_MESSAGES;
        const messages = pruned ? merged.slice(0, CHAT_WINDOW_MAX_MESSAGES) : merged;
        const startIndex = Number.isFinite(pageWindow.startIndex)
          ? pageWindow.startIndex
          : Math.max(0, (next.messageWindow && next.messageWindow.startIndex || 0) - olderMessages.length);
        const total = Number.isFinite(pageWindow.total)
          ? pageWindow.total
          : (next.messageWindow && next.messageWindow.total) || messages.length;
        const endIndex = startIndex + messages.length;
        const messageWindow = {
          messages,
          total,
          startIndex,
          endIndex,
          hasOlder: !!pageWindow.hasOlder,
          hasNewer: pruned || endIndex < total,
        };
        const nextConv = next.conv ? { ...next.conv, messages, messageWindow, pinnedMessages } : next.conv;
        return {
          ...next,
          conv: nextConv,
          messages,
          messageWindow,
          pinnedMessages,
          loadingOlder: false,
        };
      });
      return data;
    } catch (err) {
      update(convId, { loadingOlder: false });
      throw err;
    }
  }

  async function loadAroundMessage(convId, messageId){
    if (!messageId) return null;
    const cur = states.get(convId);
    if (cur && cur.loadingAround) return null;
    update(convId, { loadingAround: true });
    try {
      const data = await fetchMessageWindow(convId, {
        around: messageId,
        beforeCount: CHAT_WINDOW_AROUND_BEFORE,
        afterCount: CHAT_WINDOW_AROUND_AFTER,
      });
      const messages = readWindowMessages(data);
      const messageWindow = normalizeMessageWindow(data, messages);
      const pinnedMessages = normalizePinnedMessages(data, messages);
      update(convId, next => {
        const nextConv = next.conv ? { ...next.conv, messages, messageWindow, pinnedMessages } : next.conv;
        return {
          ...next,
          conv: nextConv,
          messages,
          messageWindow,
          pinnedMessages,
          loadingOlder: false,
          loadingAround: false,
        };
      });
      return data;
    } catch (err) {
      update(convId, { loadingAround: false });
      throw err;
    }
  }

  function scheduleReconcileActiveStream(convId, ws, delayMs = RECONCILE_AFTER_OPEN_MS){
    const s = states.get(convId);
    if (!s || s.ws !== ws) return;
    if (!(s.streaming || s.uiState === 'streaming')) return;
    clearReconcileTimer(convId);
    const timer = setTimeout(() => {
      const cur = states.get(convId);
      if (!cur || cur.ws !== ws || cur.replayActive) return;
      update(convId, { reconcileTimer: null });
      reconcileActiveStream(convId, ws);
    }, delayMs);
    update(convId, { reconcileTimer: timer });
  }

  function ensureWsOpen(convId){
    const s = ensureState(convId);
    if (s.ws && (s.ws.readyState === WebSocket.OPEN || s.ws.readyState === WebSocket.CONNECTING)) {
      return s.wsOpening || Promise.resolve();
    }
    console.log('[diag]', new Date().toISOString(), 'ensureWsOpen-new', 'conv=' + convId.slice(0,8));
    const ws = new WebSocket(AgentApi.chatWsUrl(convId));
    const opening = new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const cur = states.get(convId);
        if (cur && cur.ws === ws) {
          update(convId, { ws: null, wsOpening: null, replayActive: false });
        }
        try { ws.close(1000, 'open failed'); } catch {}
        reject(err);
      };
      const timer = setTimeout(() => fail(new Error('WebSocket connect timed out')), 5000);
      ws.addEventListener('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        console.log('[diag]', new Date().toISOString(), 'ws-open', 'conv=' + convId.slice(0,8));
        const cur = states.get(convId);
        if (cur && cur.ws === ws) {
          clearReconnectTimer(convId);
          update(convId, {
            wsOpening: null,
            wsReconnectAttempts: 0,
            lastFrameAt: Date.now(),
          });
          scheduleReconcileActiveStream(convId, ws);
        }
        resolve();
      }, { once: true });
      ws.addEventListener('error', () => { fail(new Error('WebSocket failed')); }, { once: true });
    });
    ws.onmessage = (evt) => {
      let frame;
      try { frame = JSON.parse(evt.data); } catch { return; }
      handleFrame(convId, frame);
    };
    ws.onerror = () => {
      console.log('[diag]', new Date().toISOString(), 'ws-error', 'conv=' + convId.slice(0,8));
    };
    ws.onclose = (ev) => {
      console.log('[diag]', new Date().toISOString(), 'ws-close', 'conv=' + convId.slice(0,8), 'code=' + (ev?.code ?? '?'), 'reason=' + (ev?.reason || ''));
      const cur = states.get(convId);
      if (!cur || cur.ws !== ws) return;
      clearReconcileTimer(convId);
      update(convId, { ws: null, wsOpening: null, replayActive: false });
      const reason = ev?.reason || '';
      const deliberate = ev?.code === 1000 && (reason === 'user request' || reason === 'Replaced by new connection');
      const revalidating = ev?.code === 4000 || reason === 'revalidating';
      if (!deliberate && !revalidating && (cur.streaming || cur.uiState === 'streaming')) {
        scheduleReconnect(convId);
      }
    };
    update(convId, { ws, wsOpening: opening });
    return opening;
  }

  function closeWs(convId){
    const s = states.get(convId);
    if (s && s.ws) {
      try { s.ws.close(1000, 'user request'); } catch {}
    }
  }

  function reducerInputFromState(state){
    return {
      ...state,
      lastFrameAtMs: state.lastFrameAt ?? null,
    };
  }

  function storeStateFromReducerState(state){
    const { lastFrameAtMs, ...rest } = state;
    return {
      ...rest,
      lastFrameAt: lastFrameAtMs ?? null,
    };
  }

  function placeholderId(nowMs){
    return 'pending-assistant-' + nowMs + '-' + Math.random().toString(16).slice(2, 6);
  }

  function placeholderIdForFrame(frame, state, nowMs){
    if (!frame || state.streamingMsgId) return undefined;
    if ((frame.type === 'text' || frame.type === 'thinking') && typeof frame.content === 'string' && frame.content) {
      return placeholderId(nowMs);
    }
    if (frame.type === 'tool_activity' && !frame.isPlanMode && !frame.isQuestion) {
      return placeholderId(nowMs);
    }
    if (frame.type === 'artifact' && frame.artifact && frame.artifact.filename) {
      return placeholderId(nowMs);
    }
    return undefined;
  }

  function memoryMessageId(frame, nowMs){
    if (!frame || frame.type !== 'memory_update' || frame.displayInChat !== true) return undefined;
    const capturedAt = typeof frame.capturedAt === 'string' ? frame.capturedAt : new Date(nowMs).toISOString();
    return 'mem_' + capturedAt + '_' + Math.random().toString(36).slice(2, 8);
  }

  function dispatchWindowEvent(name, detail){
    try {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
      }
    } catch {}
  }

  function executeStreamReducerEffects(convId, effects, snapshot){
    for (const effect of effects) {
      if (!effect || typeof effect !== 'object') continue;
      if (effect.type === 'bumpConversationListActivity') {
        bumpConvListActivity(convId, effect.timestamp);
      } else if (effect.type === 'patchConversationListItem') {
        patchConvListItem(convId, effect.patch || {});
      } else if (effect.type === 'markConversationUnread') {
        AgentApi.markConversationUnread(convId, true).catch(() => {});
      } else if (effect.type === 'refreshPlanUsage') {
        refreshPlanUsageForSnapshot(states.get(convId) || snapshot);
      } else if (effect.type === 'drainQueue') {
        drainQueueIfReady(convId);
      } else if (effect.type === 'clearReconnectTimer') {
        clearReconnectTimer(convId);
      } else if (effect.type === 'clearReconcileTimer') {
        clearReconcileTimer(convId);
      } else if (effect.type === 'scheduleReconcile') {
        const cur = states.get(convId);
        if (cur && cur.ws && (cur.streaming || cur.uiState === 'streaming')) {
          scheduleReconcileActiveStream(convId, cur.ws, effect.delayMs);
        }
      } else if (effect.type === 'dispatchMemoryUpdate') {
        dispatchWindowEvent('ac:memory-update', effect.detail);
      } else if (effect.type === 'dispatchWorkspaceContextUpdate') {
        dispatchWindowEvent('ac:workspace-context-update', effect.detail);
      } else if (effect.type === 'dispatchKbStateUpdate') {
        dispatchWindowEvent('ac:kb-state-update', effect.detail);
      } else if (effect.type === 'refreshConversation') {
        AgentApi.fetch('conversations/' + encodeURIComponent(convId))
          .then(r => r.json())
          .then(data => {
            const cur = states.get(convId);
            if (!cur) return;
            update(convId, state => ({ ...state, conv: data }));
          })
          .catch(() => {});
      } else if (effect.type === 'warn') {
        console.warn('[stream-warning]', effect.message);
      }
    }
  }

  function refreshPlanUsageForSnapshot(snapshot){
    const conv = snapshot && snapshot.conv;
    if (!conv) return;
    const cliProfileId = conv.cliProfileId || null;
    const store = (conv.backend === 'claude-code' || conv.backend === 'claude-code-interactive') ? PlanUsageStore
      : conv.backend === 'kiro'        ? KiroPlanUsageStore
      : conv.backend === 'codex'       ? CodexPlanUsageStore
      : conv.backend === 'grok-build'  ? GrokPlanUsageStore
      : conv.backend === 'copilot'     ? CopilotPlanUsageStore
      : null;
    if (!store || typeof store.refresh !== 'function') return;
    store.refresh(cliProfileId);
    /* The server starts profile plan-usage refresh after it emits `done`.
       Read the cache again shortly after so the tooltip picks up the
       just-refreshed profile snapshot instead of racing the first read. */
    window.setTimeout(() => store.refresh(cliProfileId), 2500);
    window.setTimeout(() => store.refresh(cliProfileId), 10000);
  }

  function handleFrame(convId, frame){
    if (!frame || typeof frame !== 'object') return;
    const s = states.get(convId);
    if (!s) return;
    if (frame.type !== 'text' && frame.type !== 'thinking') {
      console.log('[diag]', new Date().toISOString(), 'frame', 'conv=' + convId.slice(0,8), 'type=' + frame.type,
        frame.message ? ('msgId=' + String(frame.message.id || '').slice(0,16)) : '');
    }
    if (frame.type === 'replay_start') {
      console.log('[diag]', new Date().toISOString(), 'replay_start',
        'conv=' + convId.slice(0,8),
        'bufferedEvents=' + (frame.bufferedEvents ?? '?'));
      diagSnap(convId, 'replay_start-before');
    }
    const nowMs = Date.now();
    const result = reduceStreamFrame(reducerInputFromState(s), frame, {
      nowMs,
      activeConvId,
      hasActiveSocket: !!s.ws,
      placeholderId: placeholderIdForFrame(frame, s, nowMs),
      memoryMessageId: memoryMessageId(frame, nowMs),
    });
    update(convId, () => storeStateFromReducerState(result.state));
    if (frame.type === 'assistant_message' && frame.message && !frame.message.goalEvent) {
      diagSnap(convId, 'assistant_message-after');
    } else if (frame.type === 'replay_end') {
      diagSnap(convId, 'replay_end-after');
    }
    executeStreamReducerEffects(convId, result.effects, s);
  }

  /* Compose the outgoing content string from a QueuedMessage. Wire format is
     unchanged — we still append `[Uploaded files: <abs paths>]` so Claude
     reads the files from disk. Explicit filename references also let native
     media adapters receive trusted uploads without parsing this text. */
  function composeWireContent(qm){
    const text = typeof qm.content === 'string' ? qm.content : '';
    const atts = Array.isArray(qm.attachments) ? qm.attachments : [];
    if (!atts.length) return text;
    const paths = atts.map(a => a.path).filter(Boolean).join(', ');
    if (!paths) return text;
    return text
      ? text + '\n\n[Uploaded files: ' + paths + ']'
      : '[Uploaded files: ' + paths + ']';
  }

  function diagSnap(convId, label){
    const s = states.get(convId);
    if (!s) { console.log('[diag]', new Date().toISOString(), label, 'conv=' + convId.slice(0,8), 'NO_STATE'); return; }
    const last3 = (s.messages || []).slice(-3).map(m => ({
      id: m.id ? String(m.id).slice(0,16) : null,
      role: m.role,
      ts: m.timestamp || null,
      snippet: typeof m.content === 'string' ? m.content.slice(0, 50) : '[blocks]',
    }));
    console.log('[diag]', new Date().toISOString(), label,
      'conv=' + convId.slice(0,8),
      'len=' + (s.messages?.length ?? 0),
      'streamingMsgId=' + (s.streamingMsgId ? String(s.streamingMsgId).slice(0,16) : 'null'),
      'wsReady=' + (s.ws ? s.ws.readyState : 'no-ws'),
      'last3=', last3);
  }

  async function send(convId, text){
    const s = states.get(convId);
    if (!s || s.sending || s.streaming || s.pendingInteraction) return;
    const doneAtts = s.pendingAttachments.filter(f => f.status === 'done');
    const hasUploading = s.pendingAttachments.some(f => f.status === 'uploading');
    if (hasUploading) return;
    if (!text && doneAtts.length === 0) return;
    diagSnap(convId, 'send-entry');

    /* Snapshot pendingAttachments and input so we can restore on POST
       failure — the files are still on the server so we don't need to
       re-upload, and the user shouldn't have to retype their message. */
    const attsSnapshot = s.pendingAttachments.slice();
    const inputSnapshot = s.input;
    const attachmentsMeta = doneAtts.map(f => f.result).filter(Boolean);
    const qm = { content: text || '', attachments: attachmentsMeta };
    const content = composeWireContent(qm);

    /* Flush the persisted draft *before* the optimistic wipe so a pending
       debounce timer can't fire later and erase localStorage with the
       wiped state. On POST failure we keep this copy intact for refresh. */
    flushDraftNow(convId);

    update(convId, { sending: true, streamError: null, streamErrorSource: null, pendingInteraction: null, pendingAttachments: [], inputTurnId: null, inputError: null });

    try {
      await ensureWsOpen(convId);
    } catch (err) {
      update(convId, { streamError: err.message || String(err), streamErrorSource: null, sending: false, pendingAttachments: attsSnapshot, input: inputSnapshot });
      return;
    }

    const now = new Date().toISOString();
    const tempUserId = 'pending-user-' + Date.now();
    const tempAssistId = 'pending-assistant-' + Date.now();
    const sendCliProfileId = s.composerCliProfileId || (s.conv && s.conv.cliProfileId) || '';
    const sendBackend = s.composerBackend || (s.conv && s.conv.backend) || '';
    const sendModel = s.composerModel || null;
    const sendEffort = s.composerEffort || null;
    const sendClaudeCodeMode = resolveComposerClaudeCodeMode(sendBackend, s.composerClaudeCodeMode, s.conv && s.conv.claudeCodeMode);
    const sendServiceTier = s.composerServiceTier !== null
      ? s.composerServiceTier
      : (s.conv && s.conv.serviceTier) || null;

    update(convId, cur => ({
      ...cur,
      messages: [
        ...cur.messages,
        { id: tempUserId, role: 'user', content, backend: sendBackend, timestamp: now },
        { id: tempAssistId, role: 'assistant', content: '', backend: sendBackend, timestamp: now, contentBlocks: [] },
      ],
      streamingMsgId: tempAssistId,
      streaming: true,
      uiState: 'streaming',
      input: '',
    }));
    diagSnap(convId, 'send-post-optimistic');

    try {
      /** @type {SendMessageRequest} */
      const body = { content };
      if (attachmentsMeta.length) body.attachments = attachmentsMeta.map(({ name }) => ({ name }));
      if (sendCliProfileId) body.cliProfileId = sendCliProfileId;
      if (sendBackend) body.backend = sendBackend;
      if (sendModel)   body.model   = sendModel;
      if (sendEffort || sendBackend === 'copilot' || sendBackend === 'antigravity' && s.conv?.effort) body.effort = sendEffort;
      if (sendClaudeCodeMode.shouldSend) body.claudeCodeMode = sendClaudeCodeMode.bodyValue;
      if (sendBackend === 'codex' && sendServiceTier) body.serviceTier = sendServiceTier;
      const res = await AgentApi.fetch('conversations/' + encodeURIComponent(convId) + '/message', {
        method: 'POST',
        body,
      });
      const data = await res.json();
      if (data && data.userMessage && data.userMessage.id) {
        const authoritativeUser = data.userMessage;
        update(convId, cur => ({
          ...cur,
          messages: cur.messages.map(m => m.id === tempUserId ? authoritativeUser : m),
          /* Reflect the picker values the server just persisted so the conv
             record matches its truth after a backend/model/effort change. */
          conv: cur.conv ? {
            ...cur.conv,
            cliProfileId: sendCliProfileId || cur.conv.cliProfileId,
            backend: sendBackend || cur.conv.backend,
            model:   sendModel   !== null ? sendModel   : cur.conv.model,
            effort:  sendBackend === 'copilot' || sendBackend === 'antigravity' ? (sendEffort || undefined) : sendEffort !== null ? sendEffort : cur.conv.effort,
            claudeCodeMode: sendClaudeCodeMode.persistedValue,
            serviceTier: sendServiceTier === 'fast' ? 'fast' : undefined,
          } : cur.conv,
        }));
        bumpConvListActivity(convId, authoritativeUser.timestamp);
      }
      /* Draft wiped only on server-confirmed success — keep the persisted
         copy through a POST failure so a session-expired retry after reload
         still has the user's content. */
      clearDraft(convId);
    } catch (err) {
      if (err && err.status === 409) {
        update(convId, cur => {
          const snapIds = new Set(attsSnapshot.map(item => item.id));
          return {
            ...cur,
            streamError: null,
            streamErrorSource: null,
            streaming: true,
            streamingMsgId: null,
            uiState: 'streaming',
            messages: cur.messages.filter(m => m.id !== tempUserId && m.id !== tempAssistId),
            pendingAttachments: cur.pendingAttachments.length
              ? [...attsSnapshot, ...cur.pendingAttachments.filter(item => !snapIds.has(item.id))]
              : attsSnapshot,
            input: cur.input ? cur.input : inputSnapshot,
          };
        });
        ensureWsOpen(convId).catch(() => {});
        return;
      }
      update(convId, cur => {
        const snapIds = new Set(attsSnapshot.map(item => item.id));
        return {
          ...cur,
          streamError: err.message || String(err),
          streamErrorSource: null,
          streaming: false,
          streamingMsgId: null,
          uiState: 'error',
          messages: cur.messages.filter(m => m.id !== tempUserId && m.id !== tempAssistId),
          pendingAttachments: cur.pendingAttachments.length
            ? [...attsSnapshot, ...cur.pendingAttachments.filter(item => !snapIds.has(item.id))]
            : attsSnapshot,
          input: cur.input ? cur.input : inputSnapshot,
        };
      });
    } finally {
      update(convId, { sending: false });
    }
  }

  async function setGoal(convId, text){
    const s = states.get(convId);
    if (!s || s.sending || s.streaming) return;
    const doneAtts = s.pendingAttachments.filter(f => f.status === 'done');
    const hasUploading = s.pendingAttachments.some(f => f.status === 'uploading');
    if (hasUploading) return;
    if (!text || !String(text).trim()) return;

    const attsSnapshot = s.pendingAttachments.slice();
    const inputSnapshot = s.input;
    const previousGoal = s.goal;
    const previousGoalUpdatedAtMs = s.goalUpdatedAtMs;
    const attachmentsMeta = doneAtts.map(f => f.result).filter(Boolean);
    const objective = cleanGoalObjectiveText(composeWireContent({ content: String(text || '').trim(), attachments: attachmentsMeta }));
    if (!objective) return;
    flushDraftNow(convId);

    update(convId, { sending: true, streamError: null, streamErrorSource: null, pendingInteraction: null, pendingAttachments: [], inputTurnId: null, inputError: null });

    try {
      await ensureWsOpen(convId);
    } catch (err) {
      update(convId, { streamError: err.message || String(err), streamErrorSource: null, sending: false, pendingAttachments: attsSnapshot, input: inputSnapshot });
      return;
    }

    const now = new Date().toISOString();
    const tempAssistId = 'pending-assistant-' + Date.now();
    const sendCliProfileId = s.composerCliProfileId || (s.conv && s.conv.cliProfileId) || '';
    const sendBackend = s.composerBackend || (s.conv && s.conv.backend) || '';
    const sendModel = s.composerModel || null;
    const sendEffort = s.composerEffort || null;
    const sendClaudeCodeMode = resolveComposerClaudeCodeMode(sendBackend, s.composerClaudeCodeMode, s.conv && s.conv.claudeCodeMode);
    const sendServiceTier = s.composerServiceTier !== null
      ? s.composerServiceTier
      : (s.conv && s.conv.serviceTier) || null;
    const goalStartedAtMs = Date.now();
    const optimisticBackend = (sendBackend === 'codex' || sendBackend === 'claude-code' || sendBackend === 'claude-code-interactive' || sendBackend === 'grok-build' || sendBackend === 'copilot') ? sendBackend : undefined;
    const optimisticGoal = {
      backend: optimisticBackend,
      objective,
      status: 'active',
      supportedActions: optimisticGoalActions(optimisticBackend),
      tokenBudget: null,
      tokensUsed: null,
      timeUsedSeconds: 0,
      createdAt: goalStartedAtMs,
      updatedAt: goalStartedAtMs,
      source: 'runtime',
    };

    update(convId, cur => ({
      ...cur,
      messages: [
        ...cur.messages,
        { id: tempAssistId, role: 'assistant', content: '', backend: sendBackend, timestamp: now, contentBlocks: [] },
      ],
      streamingMsgId: tempAssistId,
      streaming: true,
      uiState: 'streaming',
      input: '',
      goal: optimisticGoal,
      goalUpdatedAtMs: goalStartedAtMs,
      goalMode: false,
    }));

    try {
      const body = { objective };
      if (sendCliProfileId) body.cliProfileId = sendCliProfileId;
      if (sendBackend) body.backend = sendBackend;
      if (sendModel)   body.model   = sendModel;
      if (sendEffort)  body.effort  = sendEffort;
      if (sendClaudeCodeMode.shouldSend) body.claudeCodeMode = sendClaudeCodeMode.bodyValue;
      if (sendBackend === 'codex' && sendServiceTier) body.serviceTier = sendServiceTier;
      const data = await AgentApi.conv.setGoal(convId, body);
      if (data && data.goal) applyGoalSnapshot(convId, data.goal);
      if (data && data.message) upsertPersistedMessage(convId, data.message);
      update(convId, cur => ({
        ...cur,
        conv: cur.conv ? {
          ...cur.conv,
          cliProfileId: sendCliProfileId || cur.conv.cliProfileId,
          backend: sendBackend || cur.conv.backend,
          model:   sendModel   !== null ? sendModel   : cur.conv.model,
          effort:  sendEffort  !== null ? sendEffort  : cur.conv.effort,
          claudeCodeMode: sendClaudeCodeMode.persistedValue,
          serviceTier: sendServiceTier === 'fast' ? 'fast' : undefined,
        } : cur.conv,
      }));
      clearDraft(convId);
    } catch (err) {
      if (err && err.status === 409) {
        update(convId, cur => ({
          ...cur,
          streamError: null,
          streamErrorSource: null,
          streaming: true,
          streamingMsgId: null,
          uiState: 'streaming',
          messages: cur.messages.filter(m => m.id !== tempAssistId),
          pendingAttachments: attsSnapshot,
          input: inputSnapshot,
          goal: previousGoal,
          goalUpdatedAtMs: previousGoalUpdatedAtMs,
        }));
        ensureWsOpen(convId).catch(() => {});
        return;
      }
      update(convId, cur => ({
        ...cur,
        streamError: err.message || String(err),
        streamErrorSource: null,
        streaming: false,
        streamingMsgId: null,
        uiState: 'error',
        messages: cur.messages.filter(m => m.id !== tempAssistId),
        pendingAttachments: attsSnapshot,
        input: inputSnapshot,
        goal: previousGoal,
        goalUpdatedAtMs: previousGoalUpdatedAtMs,
      }));
    } finally {
      update(convId, { sending: false });
    }
  }

  function setInput(convId, value){
    const s = states.get(convId);
    if (!s || s.input === value) return;
    update(convId, { input: value });
    scheduleDraftSave(convId);
  }

  function setGoalMode(convId, value){
    const s = states.get(convId);
    if (!s || s.goalMode === !!value) return;
    update(convId, { goalMode: !!value });
  }

  /* Attachments — uploads land in the conv's artifacts dir and their typed
     AttachmentMeta (server-inferred kind + meta sublabel) rides along with
     the next /message as `[Uploaded files: p1, p2, …]` appended to the
     outgoing content string. */
  function nextAttachmentId(){
    return 'pa-' + Date.now() + '-' + Math.random().toString(16).slice(2, 8);
  }

  function addAttachments(convId, files){
    if (!files || !files.length) return;
    const entries = Array.from(files).map(file => ({
      id: nextAttachmentId(),
      file,
      status: 'uploading',
      progress: 0,
      result: null,
      xhr: null,
      error: null,
    }));
    update(convId, cur => ({ ...cur, pendingAttachments: [...cur.pendingAttachments, ...entries] }));
    entries.forEach(entry => {
      AgentApi.conv.uploadFile(
        convId,
        entry.file,
        (loaded, total) => {
          const pct = total ? Math.round((loaded / total) * 100) : 0;
          update(convId, cur => ({
            ...cur,
            pendingAttachments: cur.pendingAttachments.map(f => f.id === entry.id ? { ...f, progress: pct } : f),
          }));
        },
        (xhr) => {
          update(convId, cur => ({
            ...cur,
            pendingAttachments: cur.pendingAttachments.map(f => f.id === entry.id ? { ...f, xhr } : f),
          }));
        },
      ).then(result => {
        update(convId, cur => ({
          ...cur,
          pendingAttachments: cur.pendingAttachments.map(f => f.id === entry.id
            ? { ...f, status: 'done', progress: 100, result, xhr: null } : f),
        }));
        scheduleDraftSave(convId);
      }).catch(err => {
        if (err && err.aborted) return;
        update(convId, cur => ({
          ...cur,
          pendingAttachments: cur.pendingAttachments.map(f => f.id === entry.id
            ? { ...f, status: 'error', xhr: null, error: err.message || 'Upload failed' } : f),
        }));
      });
    });
  }

  function removeAttachment(convId, attachmentId){
    const s = states.get(convId);
    if (!s) return;
    const entry = s.pendingAttachments.find(f => f.id === attachmentId);
    if (!entry) return;
    ocrJobs.delete(attachmentId);
    if (entry.status === 'uploading' && entry.xhr) {
      try { entry.xhr.abort(); } catch {}
    }
    if (entry.status === 'done' && entry.result) {
      AgentApi.conv.deleteUpload(convId, entry.result.name).catch(() => {});
    }
    update(convId, cur => ({
      ...cur,
      pendingAttachments: cur.pendingAttachments.filter(f => f.id !== attachmentId),
    }));
    scheduleDraftSave(convId);
  }

  /* OCR a pending image attachment into Markdown via a one-shot CLI call
     on the server. Returns the Markdown so the caller can splice it into
     the composer at the cursor. Caches the result on the attachment so a
     re-click is instant (no second CLI spin-up). */
  async function ocrAttachment(convId, attachmentId){
    const s = states.get(convId);
    if (!s) throw new Error('Conversation not loaded');
    const entry = s.pendingAttachments.find(f => f.id === attachmentId);
    if (!entry) throw new Error('Attachment not found');
    if (entry.status !== 'done' || !entry.result || !entry.result.path) {
      throw new Error('Attachment not yet uploaded');
    }
    if (entry.result.kind !== 'image') {
      throw new Error('OCR is only available for images');
    }
    if (entry.ocrMarkdown) return entry.ocrMarkdown;
    if (entry.ocrStatus === 'running') {
      throw new Error('OCR already in progress');
    }
    const selectedCliProfileId = s.composerCliProfileId || (s.conv && s.conv.cliProfileId) || '';
    const selectedBackend = s.composerBackend || (s.conv && s.conv.backend) || '';
    const selectedModel = s.composerModel || undefined;
    const selectedEffort = s.composerEffort || undefined;
    const sessionId = s.conv?.currentSessionId;
    const job = Symbol(); ocrJobs.set(attachmentId, job);
    const ownsResult = () => {
      const current = states.get(convId);
      return ocrJobs.get(attachmentId) === job && current && !current.resetting
        && current.conv?.currentSessionId === sessionId
        && current.pendingAttachments.some(file => file.id === attachmentId && file.result?.path === entry.result.path);
    };
    const ownsSelection = () => {
      const current = states.get(convId);
      return (current.composerCliProfileId || current.conv?.cliProfileId || '') === selectedCliProfileId
        && (current.composerBackend || current.conv?.backend || '') === selectedBackend
        && (current.composerModel || undefined) === selectedModel && (current.composerEffort || undefined) === selectedEffort;
    };
    update(convId, cur => ({
      ...cur,
      pendingAttachments: cur.pendingAttachments.map(f => f.id === attachmentId
        ? { ...f, ocrStatus: 'running', ocrError: null } : f),
    }));
    try {
      const { markdown, recoveryMessage } = await AgentApi.conv.ocrAttachment(convId, entry.result.path, {
        cliProfileId: selectedCliProfileId,
        backend: selectedBackend,
        model: selectedModel,
        effort: selectedEffort,
      });
      if (!ownsResult()) return null;
      if (!ownsSelection()) {
        update(convId, cur => ({ ...cur, pendingAttachments: cur.pendingAttachments.map(file => file.id === attachmentId
          ? { ...file, ocrStatus: 'done', ocrMarkdown: markdown, ocrError: null } : file) }));
        return null;
      }
      update(convId, cur => ({
        ...cur,
        conv: cur.conv && (selectedCliProfileId || selectedBackend) ? {
          ...cur.conv,
          cliProfileId: selectedCliProfileId || cur.conv.cliProfileId,
          backend: selectedBackend || cur.conv.backend,
          messages: recoveryMessage ? upsertMessageList(cur.conv.messages, recoveryMessage) : cur.conv.messages,
        } : cur.conv,
        messages: recoveryMessage ? upsertMessageList(cur.messages, recoveryMessage) : cur.messages,
        pendingAttachments: cur.pendingAttachments.map(f => f.id === attachmentId
          ? { ...f, ocrStatus: 'done', ocrMarkdown: markdown, ocrError: null } : f),
      }));
      if (recoveryMessage) bumpConvListActivity(convId, recoveryMessage.timestamp);
      return markdown;
    } catch (err) {
      if (!ownsResult() || !ownsSelection()) return null;
      update(convId, cur => ({
        ...cur,
        pendingAttachments: cur.pendingAttachments.map(f => f.id === attachmentId
          ? { ...f, ocrStatus: 'error', ocrError: err.message || 'OCR failed' } : f),
      }));
      throw err;
    } finally {
      if (ocrJobs.get(attachmentId) === job) ocrJobs.delete(attachmentId);
      if (states.has(convId) && !ocrJobs.has(attachmentId)) update(convId, cur => ({ ...cur,
        pendingAttachments: cur.pendingAttachments.map(file => file.id === attachmentId && file.ocrStatus === 'running'
          ? { ...file, ocrStatus: 'idle' } : file) }));
    }
  }

  /* Clear the composer's pending attachments without deleting the uploads.
     Used when detaching them into a queued message — the server copies stay
     put, and the queue entry carries the AttachmentMeta references. */
  function clearPendingAttachments(convId){
    const s = states.get(convId);
    if (!s || !s.pendingAttachments.length) return;
    for (const attachment of s.pendingAttachments) ocrJobs.delete(attachment.id);
    update(convId, { pendingAttachments: [] });
    scheduleDraftSave(convId);
  }

  /* Composer picker setters — the three values are flushed to the server as
     part of the next POST /message (see send()). Changing them locally does
     not hit the server until then. */
  function setComposerBackend(convId, value){
    const s = states.get(convId);
    if (!s || s.composerBackend === value) return;
    update(convId, {
      composerBackend: value || null,
      composerClaudeCodeMode: isClaudeCodeBackend(value) ? s.composerClaudeCodeMode : null,
      composerServiceTier: value === 'codex' ? s.composerServiceTier : null,
      goalMode: (value === 'codex' || value === 'claude-code' || value === 'claude-code-interactive' || value === 'grok-build' || value === 'copilot') ? s.goalMode : false,
    });
  }
  function setComposerCliProfile(convId, profileId, backendId){
    const s = states.get(convId);
    if (!s) return;
    update(convId, {
      composerCliProfileId: profileId || null,
      composerBackend: backendId || null,
      composerModel: null,
      composerEffort: null,
      composerClaudeCodeMode: isClaudeCodeBackend(backendId) ? s.composerClaudeCodeMode : null,
      composerServiceTier: backendId === 'codex' ? s.composerServiceTier : null,
      goalMode: (backendId === 'codex' || backendId === 'claude-code' || backendId === 'claude-code-interactive' || backendId === 'grok-build' || backendId === 'copilot') ? s.goalMode : false,
    });
  }
  function setComposerModel(convId, value){
    const s = states.get(convId);
    if (!s || s.composerModel === value) return;
    update(convId, { composerModel: value || null });
  }
  function setComposerEffort(convId, value){
    const s = states.get(convId);
    if (!s || s.composerEffort === value) return;
    update(convId, { composerEffort: value || null });
  }
  function setComposerClaudeCodeMode(convId, value){
    const s = states.get(convId);
    const next = value === 'ultracode' ? 'ultracode' : (value === 'default' ? 'default' : null);
    if (!s || s.composerClaudeCodeMode === next) return;
    update(convId, { composerClaudeCodeMode: next });
  }
  function setComposerServiceTier(convId, value){
    const s = states.get(convId);
    const next = value === 'fast' ? 'fast' : (value === 'default' ? 'default' : null);
    if (!s || s.composerServiceTier === next) return;
    update(convId, { composerServiceTier: next });
  }

  /* ── Message queue ───────────────────────────────────────────────────────
     The queue persists server-side under the conversation record. The client
     mirrors it so the UI can render rows with their attachment strips during
     a live run. On `done` frames we auto-drain the head. All mutating calls
     optimistically update local state, then PUT the full queue. */

  async function loadQueue(convId){
    const s = ensureState(convId);
    try {
      const res = await AgentApi.fetch('conversations/' + encodeURIComponent(convId) + '/queue');
      const data = await res.json();
      const queue = Array.isArray(data && data.queue) ? data.queue : [];
      update(convId, { queue });
      return queue;
    } catch (err) {
      update(convId, { streamError: err.message || String(err), streamErrorSource: null });
      return s.queue || [];
    }
  }

  function strippedQueueForPersist(queue){
    /* Strip client-only `inFlight` markers before persisting — the server
       already sees the in-flight head as drained. Without this filter, an
       enqueue during a live send would re-seed the in-flight item on the
       server, causing a duplicate send after the current one completes. */
    return (queue || [])
      .filter(q => q && !q.inFlight)
      .map(q => ({ content: q.content, attachments: q.attachments }));
  }

  async function drainQueuePersistRequests(convId, state){
    state.inFlight = true;
    try {
      while (state.pending) {
        const request = state.pending;
        state.pending = null;
        try {
          if (request.method === 'DELETE') {
            await AgentApi.fetch('conversations/' + encodeURIComponent(convId) + '/queue', { method: 'DELETE' });
          } else {
            /** @type {{ queue: QueuedMessage[] }} */
            const body = { queue: request.queue };
            await AgentApi.fetch('conversations/' + encodeURIComponent(convId) + '/queue', {
              method: 'PUT',
              body,
            });
          }
        } catch (err) {
          update(convId, { streamError: err.message || String(err), streamErrorSource: null });
        }
      }
    } finally {
      state.inFlight = false;
      const waiters = state.waiters.splice(0);
      waiters.forEach(resolve => resolve());
      if (!state.pending) queuePersistStates.delete(convId);
    }
  }

  function enqueueQueuePersistRequest(convId, request){
    let state = queuePersistStates.get(convId);
    if (!state) {
      state = { inFlight: false, pending: null, waiters: [] };
      queuePersistStates.set(convId, state);
    }
    state.pending = request;
    if (state.inFlight) {
      return new Promise(resolve => { state.waiters.push(resolve); });
    }
    return drainQueuePersistRequests(convId, state);
  }

  async function persistQueue(convId, queue){
    await enqueueQueuePersistRequest(convId, {
      method: 'PUT',
      queue: strippedQueueForPersist(queue),
    });
  }

  async function enqueue(convId, content, attachments){
    const s = ensureState(convId);
    const qm = {
      content: typeof content === 'string' ? content : '',
      attachments: Array.isArray(attachments) ? attachments : [],
    };
    const next = [...(s.queue || []), qm];
    /* Fresh enqueue clears the suspended flag — the user has just added a
       new item, which is the clearest signal that they intend the queue to
       drain normally. Mirrors V1's behavior of clearing suspension on any
       fresh user action affecting the queue. */
    update(convId, { queue: next, queueSuspended: false });
    /* Content moved to the queue — drop the draft. If the caller follows up
       by also clearing the composer input (ChatLive.doEnqueue does), the
       scheduleDraftSave that would fire from setInput('') is redundant but
       harmless since the trimmed-empty check in writeDraft just removes the
       key again. */
    clearDraft(convId);
    await persistQueue(convId, next);
  }

  async function removeFromQueue(convId, index){
    const s = ensureState(convId);
    const cur = Array.isArray(s.queue) ? s.queue : [];
    if (index < 0 || index >= cur.length) return;
    const next = cur.slice(0, index).concat(cur.slice(index + 1));
    update(convId, { queue: next });
    await persistQueue(convId, next);
  }

  async function reorderQueue(convId, fromIndex, toIndex){
    const s = ensureState(convId);
    const cur = Array.isArray(s.queue) ? s.queue : [];
    if (fromIndex < 0 || fromIndex >= cur.length) return;
    if (toIndex < 0 || toIndex >= cur.length) return;
    if (fromIndex === toIndex) return;
    const next = cur.slice();
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    update(convId, { queue: next });
    await persistQueue(convId, next);
  }

  async function updateQueueItem(convId, index, patch){
    const s = ensureState(convId);
    const cur = Array.isArray(s.queue) ? s.queue : [];
    if (index < 0 || index >= cur.length) return;
    const existing = cur[index];
    const merged = {
      content: typeof patch.content === 'string' ? patch.content : existing.content,
      attachments: Array.isArray(patch.attachments) ? patch.attachments : existing.attachments,
    };
    const next = cur.slice();
    next[index] = merged;
    update(convId, { queue: next });
    await persistQueue(convId, next);
  }

  async function clearQueue(convId){
    update(convId, { queue: [], queueSuspended: false });
    await enqueueQueuePersistRequest(convId, { method: 'DELETE' });
  }

  /* Called from the suspended-queue banner. Clears the suspended flag and
     kicks the drainer, which will send the head of the restored queue. */
  function resumeSuspendedQueue(convId){
    const s = states.get(convId);
    if (!s) return;
    update(convId, { queueSuspended: false, streamError: null, streamErrorSource: null });
    drainQueueIfReady(convId);
  }

  /* Auto-drain: called on every `done` frame. If the conversation is now idle
     (no awaiting interaction, no stream error) and the queue has items, pop
     the head and send it. Uses setTimeout to yield control so the `done`
     state commit lands first and any subscribers see streaming=false before
     the next send flips it back. */
  function drainQueueIfReady(convId){
    const s = states.get(convId);
    if (!s) return;
    if (s.streaming || s.sending) return;
    if (s.pendingInteraction || s.streamError) return;
    /* Suspended queues — restored from a previous session — never auto-drain.
       User must explicitly Resume via the suspended-queue banner. */
    if (s.queueSuspended) return;
    const queue = Array.isArray(s.queue) ? s.queue : [];
    if (!queue.length) return;
    const head = queue[0];
    const rest = queue.slice(1);
    /* Keep the head in the queue with `inFlight: true` so `QueueRow` can
       swap its badge to "Sending…" and hide the mutating actions while the
       send is in flight. The flag is cleared when the pending user message
       appears in the feed (sendWireContent), or on error. Server persistence
       is handled by `sendWireContent` once `/message` accepts the send, or
       after rollback restores the head. */
    update(convId, { queue: [{ ...head, inFlight: true }, ...rest] });
    setTimeout(() => { sendWireContent(convId, head); }, 0);
  }

  /* Best-effort: ask the server to abort the in-flight CLI stream through
     REST so Stop works even when browser WebSocket transport is disconnected.
     The server also emits terminal abort frames for any connected/reconnecting
     socket; the local state update below covers the no-socket case. */
  async function stopStream(convId){
    const s = states.get(convId);
    if (!s || !s.streaming) return false;
    update(convId, { queueSuspended: true });
    const applyAbortFallback = () => {
      update(convId, cur => ({
        ...cur,
        streamError: 'Aborted by user',
        streamErrorSource: 'abort',
        streaming: false,
        streamingMsgId: null,
        pendingInteraction: null,
        planModeActive: false,
        inputTurnId: null,
        replayActive: false,
        uiState: 'error',
        messages: cur.streamingMsgId
          ? cur.messages.filter(m => m.id !== cur.streamingMsgId)
          : cur.messages,
      }));
    };
    try {
      const result = await AgentApi.abortConversation(convId);
      if (result && result.aborted === false) {
        await refreshConversationFromServer(convId);
        return false;
      }
      clearReconnectTimer(convId);
      clearReconcileTimer(convId);
      applyAbortFallback();
      try {
        await refreshConversationFromServer(convId, { streamError: 'Aborted by user', streamErrorSource: 'abort' });
      } catch {
        // Local abort fallback above is authoritative enough to unstick the UI.
      }
      return true;
    } catch (err) {
      update(convId, {
        streamError: err.message || String(err),
        streamErrorSource: null,
        uiState: 'error',
      });
      return false;
    }
  }

  async function pauseGoal(convId){
    const s = states.get(convId);
    if (!s || !s.goal) return;
    try {
      const data = await AgentApi.conv.pauseGoal(convId);
      applyGoalSnapshot(convId, data && data.goal ? data.goal : s.goal);
      if (data && data.message) upsertPersistedMessage(convId, data.message);
    } catch (err) {
      update(convId, { streamError: err.message || String(err), streamErrorSource: null, uiState: 'error' });
    }
  }

  async function resumeGoal(convId, aiCreditLimit){
    const s = states.get(convId);
    if (!s || s.sending || s.streaming) return;
    const prevGoal = s.goal;
    try { aiCreditLimit = parseGoalAiCreditLimit(aiCreditLimit, (prevGoal?.backend || s.conv?.backend) === 'copilot'); }
    catch (error) { update(convId, { streamError: error.message }); return; }
    update(convId, { sending: true, streamError: null, streamErrorSource: null, pendingInteraction: null, inputTurnId: null, inputError: null });
    try {
      await ensureWsOpen(convId);
    } catch (err) {
      update(convId, { streamError: err.message || String(err), streamErrorSource: null, sending: false });
      return;
    }

    const now = new Date().toISOString();
    const tempAssistId = 'pending-assistant-' + Date.now();
    const backend = s.conv ? s.conv.backend : 'codex';
    update(convId, cur => ({
      ...cur,
      messages: [...cur.messages, { id: tempAssistId, role: 'assistant', content: '', backend, timestamp: now, contentBlocks: [] }],
      streamingMsgId: tempAssistId,
      streaming: true,
      uiState: 'streaming',
      goal: cur.goal ? { ...cur.goal, status: 'active', updatedAt: Date.now() } : cur.goal,
      goalUpdatedAtMs: goalSnapshotTimeMs(cur.goal),
    }));

    try {
      const data = await AgentApi.conv.resumeGoal(convId, aiCreditLimit === undefined ? {} : { aiCreditLimit });
      if (data && data.goal) applyGoalSnapshot(convId, data.goal);
    } catch (err) {
      if (err && err.status === 409) {
        update(convId, cur => ({
          ...cur,
          streamError: null,
          streamErrorSource: null,
          streaming: true,
          streamingMsgId: null,
          uiState: 'streaming',
          messages: cur.messages.filter(m => m.id !== tempAssistId),
        }));
        ensureWsOpen(convId).catch(() => {});
        return;
      }
      update(convId, cur => ({
        ...cur,
        streamError: err.message || String(err),
        streamErrorSource: null,
        streaming: false,
        streamingMsgId: null,
        uiState: 'error',
        goal: prevGoal,
        goalUpdatedAtMs: goalSnapshotTimeMs(prevGoal),
        messages: cur.messages.filter(m => m.id !== tempAssistId),
      }));
    } finally {
      update(convId, { sending: false });
    }
  }

  async function clearGoal(convId){
    const s = states.get(convId);
    if (!s || !s.goal) return;
    const prev = s.goal;
    applyGoalSnapshot(convId, null);
    try {
      const data = await AgentApi.conv.clearGoal(convId);
      if (data && data.message) upsertPersistedMessage(convId, data.message);
    } catch (err) {
      update(convId, {
        goal: prev,
        goalUpdatedAtMs: goalSnapshotTimeMs(prev),
        streamError: err.message || String(err),
        streamErrorSource: null,
        uiState: 'error',
      });
    }
  }

  /* Clear a stream error so the conversation returns to idle. When
     `resumeQueue` is true and the queue is non-empty, re-trigger the drainer
     — the head of the queue resumes immediately. Called from the
     StreamErrorCard's Dismiss / Resume buttons. */
  function clearStreamError(convId, opts){
    const s = states.get(convId);
    if (!s) return;
    update(convId, cur => ({
      ...cur,
      streamError: null,
      streamErrorSource: null,
      uiState: cur.pendingInteraction ? 'awaiting' : null,
    }));
    if (opts && opts.resumeQueue) drainQueueIfReady(convId);
  }

  /* Bulk-clear stream errors across every conv. Called by the shell after
     a silent re-auth so stale "session expired" error cards vanish instead
     of sitting around until the user sends again. */
  function clearAllStreamErrors(){
    for (const [convId, s] of states) {
      if (s.streamError) clearStreamError(convId);
    }
  }

  /* Internal — send an already-composed wire-format content string (used by
     the queue drainer; bypasses the pendingAttachments pipeline since the
     attachments were uploaded when the message was queued). */
  async function sendWireContent(convId, queuedMessage){
    const s = states.get(convId);
    if (!s || s.sending || s.streaming) return;
    if (s.pendingInteraction || s.streamError || s.queueSuspended) {
      update(convId, { queue: s.queue.map(item => ({ ...item, inFlight: false })) });
      return;
    }
    const originalHead = queuedMessage && typeof queuedMessage === 'object'
      ? {
          content: queuedMessage.content || '',
          attachments: Array.isArray(queuedMessage.attachments) ? queuedMessage.attachments : undefined,
      }
      : { content: String(queuedMessage || ''), attachments: undefined };
    const content = composeWireContent(originalHead);
    if (!content) return;
    const currentQueueTail = (queue) => Array.isArray(queue) ? queue.filter(q => q && !q.inFlight) : [];
    const persistCurrentQueueTail = () => {
      const latest = states.get(convId);
      persistQueue(convId, currentQueueTail(latest && latest.queue)).catch(() => {});
    };
    const restoreQueueAfterFailure = (buildState) => {
      let restoredQueue = [];
      update(convId, cur => {
        restoredQueue = [originalHead, ...currentQueueTail(cur.queue)];
        return buildState(cur, restoredQueue);
      });
      persistQueue(convId, restoredQueue).catch(() => {});
    };

    update(convId, { sending: true, streamError: null, streamErrorSource: null, pendingInteraction: null, inputTurnId: null, inputError: null });
    try {
      await ensureWsOpen(convId);
    } catch (err) {
      restoreQueueAfterFailure((cur, restoredQueue) => ({
        ...cur,
        streamError: err.message || String(err),
        streamErrorSource: null,
        sending: false,
        queue: restoredQueue,
      }));
      return;
    }

    const now = new Date().toISOString();
    const tempUserId = 'pending-user-' + Date.now();
    const tempAssistId = 'pending-assistant-' + Date.now();
    const sendCliProfileId = s.composerCliProfileId || (s.conv && s.conv.cliProfileId) || '';
    const sendBackend = s.composerBackend || (s.conv && s.conv.backend) || '';
    const sendModel = s.composerModel || null;
    const sendEffort = s.composerEffort || null;
    const sendClaudeCodeMode = resolveComposerClaudeCodeMode(sendBackend, s.composerClaudeCodeMode, s.conv && s.conv.claudeCodeMode);
    const sendServiceTier = s.composerServiceTier !== null
      ? s.composerServiceTier
      : (s.conv && s.conv.serviceTier) || null;

    update(convId, cur => ({
      ...cur,
      messages: [
        ...cur.messages,
        { id: tempUserId, role: 'user', content, backend: sendBackend, timestamp: now },
        { id: tempAssistId, role: 'assistant', content: '', backend: sendBackend, timestamp: now, contentBlocks: [] },
      ],
      queue: Array.isArray(cur.queue) ? cur.queue.filter(q => !q.inFlight) : [],
      streamingMsgId: tempAssistId,
      streaming: true,
      uiState: 'streaming',
    }));

    try {
      const body = { content };
      if (originalHead.attachments && originalHead.attachments.length) body.attachments = originalHead.attachments.map(({ name }) => ({ name }));
      if (sendCliProfileId) body.cliProfileId = sendCliProfileId;
      if (sendBackend) body.backend = sendBackend;
      if (sendModel)   body.model   = sendModel;
      if (sendEffort || sendBackend === 'copilot' || sendBackend === 'antigravity' && s.conv?.effort) body.effort = sendEffort;
      if (sendClaudeCodeMode.shouldSend) body.claudeCodeMode = sendClaudeCodeMode.bodyValue;
      if (sendBackend === 'codex' && sendServiceTier) body.serviceTier = sendServiceTier;
      const res = await AgentApi.fetch('conversations/' + encodeURIComponent(convId) + '/message', {
        method: 'POST',
        body,
      });
      const data = await res.json();
      if (data && data.userMessage && data.userMessage.id) {
        const authoritativeUser = data.userMessage;
        update(convId, cur => ({
          ...cur,
          messages: cur.messages.map(m => m.id === tempUserId ? authoritativeUser : m),
          conv: cur.conv ? {
            ...cur.conv,
            cliProfileId: sendCliProfileId || cur.conv.cliProfileId,
            backend: sendBackend || cur.conv.backend,
            model: sendModel !== null ? sendModel : cur.conv.model,
            effort: sendBackend === 'copilot' || sendBackend === 'antigravity' ? (sendEffort || undefined) : sendEffort !== null ? sendEffort : cur.conv.effort,
            claudeCodeMode: sendClaudeCodeMode.persistedValue,
            serviceTier: sendServiceTier === 'fast' ? 'fast' : undefined,
          } : cur.conv,
        }));
        bumpConvListActivity(convId, authoritativeUser.timestamp);
      }
      persistCurrentQueueTail();
    } catch (err) {
      if (err && err.status === 409) {
        restoreQueueAfterFailure((cur, restoredQueue) => ({
          ...cur,
          streamError: null,
          streamErrorSource: null,
          streaming: true,
          streamingMsgId: null,
          uiState: 'streaming',
          queue: restoredQueue,
          messages: cur.messages.filter(m => m.id !== tempUserId && m.id !== tempAssistId),
        }));
        ensureWsOpen(convId).catch(() => {});
        return;
      }
      restoreQueueAfterFailure((cur, restoredQueue) => ({
        ...cur,
        streamError: err.message || String(err),
        streamErrorSource: null,
        streaming: false,
        streamingMsgId: null,
        uiState: 'error',
        queue: restoredQueue,
        messages: cur.messages.filter(m => m.id !== tempUserId && m.id !== tempAssistId),
      }));
    } finally {
      update(convId, { sending: false });
    }
  }

  async function reset(convId, opts){
    const s = states.get(convId);
    if (!s || s.streaming || s.sending || s.resetting) return false;
    for (const attachment of s.pendingAttachments) ocrJobs.delete(attachment.id);
    update(convId, { resetting: true });
    try {
      const body = {};
      if (opts && opts.cliProfileId) body.cliProfileId = opts.cliProfileId;
      if (opts && opts.backend) body.backend = opts.backend;
      await AgentApi.fetch('conversations/' + encodeURIComponent(convId) + '/reset', { method: 'POST', body });
      await refreshConversationFromServer(convId, null, true);
      update(convId, { resetting: false });
      return true;
    } catch (err) {
      update(convId, { streamError: err.message || String(err), streamErrorSource: null, resetting: false });
      return false;
    }
  }

  /* Deliver an answer to the active plan/question interaction. When the
     backend has an active CLI stream attached to stdin, the server returns
     `{mode:'stdin'}` and the existing stream will continue to produce frames
     — we just clear the pending interaction. Otherwise `{mode:'message'}`
     means the stream is over and the answer must be sent as a fresh user
     message via the normal /message endpoint. */
  async function respond(convId, text, decisionId){
    const s = states.get(convId);
    if (!s || !text || s.respondPending) return;
    if (!s.pendingInteraction) return;
    const interaction = s.pendingInteraction;
    if (decisionId !== undefined && interaction.decisionId !== decisionId) return;

    update(convId, { respondPending: true, inputError: null });

    let mode;
    try {
      const streamActive = s.streaming || s.sending;
      /** @type {ConversationInputRequest} */
      const body = { text, streamActive, ...(interaction.decisionId ? { decisionId: interaction.decisionId } : {}),
        ...(interaction.requestId ? { requestId: interaction.requestId } : {}) };
      const res = await AgentApi.fetch(
        'conversations/' + encodeURIComponent(convId) + '/input',
        { method: 'POST', body }
      );
      const data = await res.json();
      mode = data && data.mode;
      if (interaction.requestId && mode !== 'stdin') throw new Error('This question is no longer accepting an answer.');
    } catch (err) {
      update(convId, cur => cur.pendingInteraction !== interaction ? { ...cur, respondPending: false }
        : interaction.requestId ? { ...cur, inputError: err.message || String(err), respondPending: false }
        : { ...cur, streamError: err.message || String(err), streamErrorSource: null, respondPending: false, uiState: 'error' });
      return;
    }

    if (mode === 'stdin') {
      update(convId, cur => {
        // The stream can present the next question before this request finishes.
        const pendingInteraction = cur.pendingInteraction === interaction ? null : cur.pendingInteraction;
        return {
          ...cur,
          pendingInteraction,
          uiState: pendingInteraction ? 'awaiting' : cur.streaming
            ? 'streaming'
            : (cur.streamError ? 'error' : null),
          respondPending: false,
        };
      });
      return;
    }

    if (states.get(convId)?.pendingInteraction !== interaction) {
      update(convId, { respondPending: false });
      return;
    }
    update(convId, { pendingInteraction: null, respondPending: false, uiState: null });
    await send(convId, text);
  }

  async function steer(convId){
    const s = states.get(convId);
    if (!s?.streaming || !s.inputTurnId || s.steeringPending || s.pendingInteraction) return;
    const draft = s.input;
    const attachments = s.pendingAttachments || [];
    if (attachments.some(attachment => attachment.status === 'uploading')) return;
    const text = composeWireContent({ content: draft.trim(), attachments: attachments.filter(attachment => attachment.status === 'done').map(attachment => attachment.result).filter(Boolean) });
    if (!text) return;
    flushDraftNow(convId);
    update(convId, { steeringPending: true, inputError: null });
    try {
      const res = await AgentApi.fetch('conversations/' + encodeURIComponent(convId) + '/input', {
        method: 'POST', body: { text, streamActive: true, turnId: s.inputTurnId, inputId: Date.now() + '-' + Math.random() },
      });
      const data = await res.json();
      if (data?.mode !== 'stdin') throw new Error('Steering was not confirmed. Your draft was preserved.');
      update(convId, cur => ({ ...cur,
        input: cur.input === draft ? '' : cur.input,
        pendingAttachments: cur.pendingAttachments.filter(attachment => !attachments.includes(attachment)),
      }));
      scheduleDraftSave(convId);
    } catch (err) {
      update(convId, { inputError: err.message || String(err) });
    } finally {
      update(convId, { steeringPending: false });
    }
  }

  function patchConv(convId, patch){
    const s = states.get(convId);
    if (!s || !s.conv) return;
    update(convId, cur => ({ ...cur, conv: { ...cur.conv, ...patch } }));
  }

  function patchMessagePinned(convId, messageId, pinned){
    update(convId, cur => {
      const patchList = (messages) => (messages || []).map(m => {
        if (!m || m.id !== messageId) return m;
        const next = { ...m };
        if (pinned) next.pinned = true;
        else delete next.pinned;
        return next;
      });
      const nextMessages = patchList(cur.messages);
      const changedIndex = nextMessages.findIndex(m => m && m.id === messageId);
      const changedMessage = changedIndex >= 0 ? nextMessages[changedIndex] : null;
      let nextPinnedMessages = (cur.pinnedMessages || []).map(entry => {
        if (!entry || !entry.message || entry.message.id !== messageId) return entry;
        const nextMessage = { ...entry.message };
        if (pinned) nextMessage.pinned = true;
        else delete nextMessage.pinned;
        return { ...entry, message: nextMessage };
      }).filter(entry => entry && entry.message && entry.message.pinned);
      if (pinned && changedMessage && !nextPinnedMessages.some(entry => entry.message.id === messageId)) {
        const baseIndex = cur.messageWindow && Number.isFinite(cur.messageWindow.startIndex)
          ? cur.messageWindow.startIndex
          : 0;
        nextPinnedMessages = [
          ...nextPinnedMessages,
          { index: baseIndex + changedIndex, message: changedMessage },
        ].sort((a, b) => (a.index || 0) - (b.index || 0));
      }
      const nextConv = cur.conv && Array.isArray(cur.conv.messages)
        ? { ...cur.conv, messages: patchList(cur.conv.messages), pinnedMessages: nextPinnedMessages }
        : cur.conv;
      return { ...cur, messages: nextMessages, pinnedMessages: nextPinnedMessages, conv: nextConv };
    });
  }

  async function setMessagePinned(convId, messageId, pinned){
    const cur = states.get(convId);
    const previous = cur && Array.isArray(cur.messages)
      ? cur.messages.find(m => m && m.id === messageId)
      : null;
    const previousPinned = !!(previous && previous.pinned);
    patchMessagePinned(convId, messageId, pinned);
    try {
      const data = await AgentApi.setMessagePinned(convId, messageId, pinned);
      const savedPinned = data && data.message ? !!data.message.pinned : !!pinned;
      patchMessagePinned(convId, messageId, savedPinned);
      return data;
    } catch (err) {
      patchMessagePinned(convId, messageId, previousPinned);
      throw err;
    }
  }

  /* Active conv tracking — the shell pushes this on route change so the
     `done` handler knows whether a completing stream belongs to the
     currently-viewed conv (and should NOT mark unread). */
  function setActiveConvId(id){
    const prev = activeConvId;
    activeConvId = id || null;
    if (prev !== activeConvId) {
      /* Touching the active conv may expose or hide the unread dot on
         whichever row just lost/gained focus — nudge the sidebar. */
      globalSubs.forEach(l => { try { l(); } catch {} });
    }
  }

  /* Mark a conversation as (un)read. Optimistically updates local state so
     the sidebar flips immediately; the server PATCH runs in the background
     and is fire-and-forget — on error the next `/conversations` fetch will
     reconcile. `unread:true` creates a ConvState entry if the user hasn't
     visited the conv this session (manual dot click on a cold row), so
     convStates() can surface it. */
  function markUnread(convId){
    const cur = states.get(convId);
    if (cur && cur.unread) return;
    if (cur) {
      update(convId, { unread: true });
    } else {
      const next = { ...blankState(convId), unread: true };
      const prev = blankState(convId);
      commit(convId, next, prev, true);
    }
    AgentApi.markConversationUnread(convId, true).catch(() => {});
  }

  function markRead(convId){
    const cur = states.get(convId);
    if (cur) {
      if (cur.unread) update(convId, { unread: false });
    } else {
      /* Even cold convs (no ConvState yet) need a touched entry so
         convStates() returns 'idle' and the sidebar overrides the stale
         `c.unread=true` it may still have from the server-cached list. */
      const next = blankState(convId);
      const prev = blankState(convId);
      commit(convId, next, prev, true);
    }
    AgentApi.markConversationUnread(convId, false).catch(() => {});
  }

  async function archive(convId){
    const s = states.get(convId);
    if (!s || s.streaming || s.sending) return false;
    try {
      await AgentApi.fetch('conversations/' + encodeURIComponent(convId) + '/archive', { method: 'PATCH' });
      closeWs(convId);
      const prev = states.get(convId);
      states.delete(convId);
      convSubs.delete(convId);
      if (prev && (prev.uiState || prev.unread)) globalSubs.forEach(l => { try { l(); } catch {} });
      removeConvListItem(convId);
      return true;
    } catch (err) {
      update(convId, { streamError: err.message || String(err), streamErrorSource: null });
      return false;
    }
  }

  /* Re-open every live WebSocket after a long sleep / network change.

     A `WebSocket` that survived the underlying TCP socket dying (laptop
     sleep, NAT rebind on Wi-Fi switch) often sits in `readyState === OPEN`
     for several minutes before the OS surfaces the failure, so naive checks
     of readyState pass and new POSTs proceed without a usable transport.
     The server then receives a /message but no client-driven WS frames,
     and the conversation looks "in-progress" forever after a refresh.

     We force a fresh socket per conv: closing is transport-only, accepted CLI
     streams keep running server-side, and the immediate reopen replays
     anything buffered. The replay handler in handleFrame() wipes the
     streaming placeholder's contentBlocks so duplicate frames don't double
     up. */
  const VISIBILITY_REVALIDATE_THRESHOLD_MS = 30_000;
  let lastHiddenAt = null;

  function revalidateAllSockets(){
    let count = 0;
    for (const [convId, s] of states) {
      if (!s.ws) continue;
      count++;
      console.log('[diag]', new Date().toISOString(), 'revalidate-close', 'conv=' + convId.slice(0,8), 'wsReady=' + s.ws.readyState);
      try { s.ws.close(4000, 'revalidating'); } catch {}
      update(convId, { ws: null, wsOpening: null });
      ensureWsOpen(convId).catch(() => {});
    }
    console.log('[diag]', new Date().toISOString(), 'revalidateAllSockets-done', 'count=' + count);
  }

  function handleVisibilityChange(){
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      lastHiddenAt = Date.now();
      console.log('[diag]', new Date().toISOString(), 'visibility-hidden');
      return;
    }
    const hiddenMs = lastHiddenAt != null ? (Date.now() - lastHiddenAt) : 0;
    console.log('[diag]', new Date().toISOString(), 'visibility-visible', 'hiddenMs=' + hiddenMs);
    /* Brief tab switches must NOT revalidate — replay_start wipes
       contentBlocks and a sub-30s away triggers needless replay churn. */
    if (lastHiddenAt != null && hiddenMs >= VISIBILITY_REVALIDATE_THRESHOLD_MS) {
      revalidateAllSockets();
    }
    lastHiddenAt = null;
  }

  function handleOnline(){
    console.log('[diag]', new Date().toISOString(), 'online-event');
    revalidateAllSockets();
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', handleOnline);
  }

export const StreamStore = {
    getState,
    load,
    loadOlderMessages,
    loadAroundMessage,
    loadTailMessages,
    ensureWsOpen,
    send,
    setGoal,
    setGoalMode,
    refreshGoal,
    respond,
    steer,
    setInput,
    setComposerCliProfile,
    setComposerBackend,
    setComposerModel,
    setComposerEffort,
    setComposerClaudeCodeMode,
    setComposerServiceTier,
    addAttachments,
    removeAttachment,
    ocrAttachment,
    clearPendingAttachments,
    loadQueue,
    enqueue,
    removeFromQueue,
    reorderQueue,
    updateQueueItem,
    clearQueue,
    resumeSuspendedQueue,
    stopStream,
    pauseGoal,
    resumeGoal,
    clearGoal,
    clearStreamError,
    clearAllStreamErrors,
    reset,
    archive,
    patchConv,
    setMessagePinned,
    closeWs,
    subscribe,
    subscribeGlobal,
    convStates,
    setActiveConvId,
    markRead,
    markUnread,
    parseUploadedFilesTag,
    attachmentKindFromPath,
    subscribeConvList,
    getConvList,
    loadConvList,
    refreshConvList,
    refreshLoadedConversations,
    hydrateActiveStreams,
    patchConvListItem,
    removeConvListItem,
    prependConvListItem,
    revalidateAllSockets,
    /* Exposed for tests so the threshold logic can be exercised without
       cross-test event-listener interference. Not part of the stable API. */
    _handleVisibilityChange: handleVisibilityChange,
  };

export default StreamStore;
