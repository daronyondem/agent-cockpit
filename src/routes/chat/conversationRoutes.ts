import express from 'express';
import { csrfGuard } from '../../middleware/csrf';
import type { BackendRegistry } from '../../services/backends/registry';
import type { ChatService } from '../../services/chatService';
import type { KbDreamService } from '../../services/knowledgeBase/dream';
import type { KbSearchMcpServer } from '../../services/kbSearchMcp';
import type { MemoryMcpServer } from '../../services/memoryMcp';
import type { MemoryWatcher } from '../../services/memoryWatcher';
import { StreamJobSupervisor, type PendingMessageSend } from '../../services/streamJobSupervisor';
import { isWorktreeIsolationError } from '../../services/chat/worktreeIsolationService';
import { validateQueueUpdateRequest } from '../../contracts/chat';
import {
  validateCreateConversationRequest,
  validateRenameConversationRequest,
  validateResetConversationRequest,
  validateSetMessagePinnedRequest,
  validateSetUnreadRequest,
} from '../../contracts/conversations';
import { isContractValidationError } from '../../contracts/validation';
import type { Request, Response } from '../../types';
import { conversationHasMissingCliProfile, isCliProfileResolutionError, param } from './routeUtils';

type CliRuntime = Awaited<ReturnType<ChatService['resolveCliProfileRuntime']>> | null;
type MessageWindowQuery = Parameters<ChatService['getConversationMessages']>[1];

const DEFAULT_TAIL_MESSAGE_LIMIT = 160;
const DEFAULT_OLDER_MESSAGE_LIMIT = 80;
const MAX_MESSAGE_WINDOW_LIMIT = 500;

export interface ConversationRoutesOptions {
  chatService: ChatService;
  backendRegistry: BackendRegistry;
  streamSupervisor: StreamJobSupervisor;
  pendingMessageSends: Map<string, PendingMessageSend>;
  memoryWatcher: MemoryWatcher;
  memoryFingerprints: Map<string, Map<string, string>>;
  memoryMcp: MemoryMcpServer;
  kbSearchMcp: KbSearchMcpServer;
  kbDreaming: KbDreamService;
  hasInFlightTurn: (convId: string) => boolean;
  clearWsBuffer: (convId: string) => void;
  enqueueSessionSummaryFinalizer: (workspaceHash: string, convId: string, sessionNumber: number, runtime: CliRuntime) => Promise<void>;
  enqueueMemoryFinalizer: (workspaceHash: string, convId: string, sessionNumber: number, runtime: CliRuntime) => Promise<void>;
  enqueueWorkspaceContextFinalizer: (workspaceHash: string, convId: string, sessionNumber: number, source: 'session_reset' | 'archive') => Promise<void>;
}

function queryString(value: unknown): string | undefined {
  if (Array.isArray(value)) return queryString(value[0]);
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function queryInt(value: unknown, fallback: number): number {
  const raw = queryString(value);
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(1, Math.min(MAX_MESSAGE_WINDOW_LIMIT, Math.floor(parsed)));
}

function parseMessageWindowQuery(query: Request['query']): MessageWindowQuery {
  const around = queryString(query.around);
  if (around) {
    return {
      mode: 'around',
      aroundMessageId: around,
      beforeCount: queryInt(query.beforeCount, DEFAULT_OLDER_MESSAGE_LIMIT),
      afterCount: queryInt(query.afterCount, DEFAULT_OLDER_MESSAGE_LIMIT),
    };
  }

  const before = queryString(query.before);
  if (before) {
    return {
      mode: 'before',
      beforeMessageId: before,
      limit: queryInt(query.limit, DEFAULT_OLDER_MESSAGE_LIMIT),
    };
  }

  return {
    mode: 'tail',
    limit: queryInt(query.limit, DEFAULT_TAIL_MESSAGE_LIMIT),
  };
}

export function createConversationRouter(opts: ConversationRoutesOptions): express.Router {
  const {
    chatService,
    backendRegistry,
    streamSupervisor,
    pendingMessageSends,
    memoryWatcher,
    memoryFingerprints,
    memoryMcp,
    kbSearchMcp,
    kbDreaming,
    hasInFlightTurn,
    clearWsBuffer,
    enqueueSessionSummaryFinalizer,
    enqueueMemoryFinalizer,
    enqueueWorkspaceContextFinalizer,
  } = opts;
  const router = express.Router();

  async function cleanupConversationRuntime(convId: string) {
    const backendIds = new Set([streamSupervisor.activeStreams.get(convId)?.backend]);
    const conv = await chatService.getConversation(convId);
    backendIds.add(conv?.backend);
    await streamSupervisor.cleanupRuntimeConversation(convId);
    for (const backendId of backendIds) {
      if (backendId) await backendRegistry.get(backendId)?.onSessionReset(convId);
    }
    return conv;
  }

  async function augmentConversationResponse(conv: NonNullable<Awaited<ReturnType<ChatService['getConversation']>>>): Promise<void> {
    const workspaceId = conv.workspaceId;
    // Augment with KB status so the frontend's composer KB status icon
    // can render without a separate round-trip to GET /kb.
    const kbEnabled = await chatService.getWorkspaceKbEnabled(workspaceId);
    if (kbEnabled) {
      const db = chatService.getKbDb(workspaceId);
      if (db) {
        const snapshot = db.getSynthesisSnapshot();
        const counters = db.getCounters();
        const autoDigest = await chatService.getWorkspaceKbAutoDigest(workspaceId);
        (conv as unknown as Record<string, unknown>).kb = {
          enabled: true,
          dreamingNeeded: snapshot.needsSynthesisCount > 0,
          pendingEntries: snapshot.needsSynthesisCount,
          pendingDigestions: counters.pendingCount,
          autoDigest,
          dreamingStatus: kbDreaming.isRunning(workspaceId) ? 'running' : snapshot.status,
          dreamingStopping: kbDreaming.isStopRequested(workspaceId),
          failedItems: counters.rawByStatus.failed,
        };
      }
    }
    if (await chatService.getWorkspaceContextEnabled(workspaceId)) {
      (conv as unknown as Record<string, unknown>).workspaceContext = await chatService.getWorkspaceContextStatus(workspaceId);
    }
  }

  router.get('/conversations/:id/queue', async (req: Request, res: Response) => {
    try {
      const convId = param(req, 'id');
      const conv = await chatService.getConversation(convId);
      if (!conv) return res.status(404).json({ error: 'Conversation not found' });
      const queued = await chatService.getQueue(convId);
      res.json({ queue: queued });
    } catch (err: unknown) {
      if (isWorktreeIsolationError(err)) {
        return res.status(err.status).json({ error: err.message, code: err.code, blockers: err.blockers });
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.put('/conversations/:id/queue', csrfGuard, async (req: Request, res: Response) => {
    try {
      const { queue } = validateQueueUpdateRequest(req.body);
      const convId = param(req, 'id');
      const updated = await chatService.setQueue(convId, queue);
      if (!updated) return res.status(404).json({ error: 'Conversation not found' });
      res.json({ ok: true, queue });
    } catch (err: unknown) {
      if (isContractValidationError(err)) {
        return res.status(400).json({ error: err.message });
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.delete('/conversations/:id/queue', csrfGuard, async (req: Request, res: Response) => {
    try {
      const updated = await chatService.clearQueue(param(req, 'id'));
      if (!updated) return res.status(404).json({ error: 'Conversation not found' });
      res.json({ ok: true, queue: [] });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── List conversations ─────────────────────────────────────────────────────
  router.get('/conversations', async (req: Request, res: Response) => {
    try {
      const q = (req.query.q as string) || '';
      const archived = req.query.archived === 'true';
      const includeArchivedWorkspaces = req.query.includeArchivedWorkspaces === 'true';
      const opts = { archived, includeArchivedWorkspaces };
      const convs = q ? await chatService.searchConversations(q, opts) : await chatService.listConversations(opts);
      res.json({ conversations: convs });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Get active-session message window ─────────────────────────────────────
  router.get('/conversations/:id/messages', async (req: Request, res: Response) => {
    try {
      const result = await chatService.getConversationMessages(param(req, 'id'), parseMessageWindowQuery(req.query));
      if (!result) return res.status(404).json({ error: 'Conversation or message not found' });
      res.json(result);
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Get single conversation ────────────────────────────────────────────────
  router.get('/conversations/:id', async (req: Request, res: Response) => {
    try {
      const messageWindow = queryString(req.query.messageWindow);
      const conv = messageWindow
        ? await chatService.getConversationWithMessageWindow(param(req, 'id'), parseMessageWindowQuery(req.query))
        : await chatService.getConversation(param(req, 'id'));
      if (!conv) return res.status(404).json({ error: 'Conversation not found' });

      await augmentConversationResponse(conv);

      res.json(conv);
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Create conversation ────────────────────────────────────────────────────
  router.post('/conversations', csrfGuard, async (req: Request, res: Response) => {
    try {
      const body = validateCreateConversationRequest(req.body);
      const conv = await chatService.createConversation(
        body.title,
        body.workingDir,
        body.backend,
        body.model,
        body.effort,
        body.cliProfileId,
        body.serviceTier,
        body.claudeCodeMode,
      );
      res.json(conv);
    } catch (err: unknown) {
      if (isContractValidationError(err)) {
        return res.status(400).json({ error: err.message });
      }
      if (isCliProfileResolutionError(err)) {
        return res.status(400).json({ error: (err as Error).message });
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Rename conversation ────────────────────────────────────────────────────
  router.put('/conversations/:id', csrfGuard, async (req: Request, res: Response) => {
    try {
      const body = validateRenameConversationRequest(req.body);
      const conv = await chatService.renameConversation(param(req, 'id'), body.title);
      if (!conv) return res.status(404).json({ error: 'Conversation not found' });
      res.json(conv);
    } catch (err: unknown) {
      if (isContractValidationError(err)) {
        return res.status(400).json({ error: err.message });
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Delete conversation ────────────────────────────────────────────────────
  router.delete('/conversations/:id', csrfGuard, async (req: Request, res: Response) => {
    let releaseCleanup: (() => void) | null = null;
    try {
      const convId = param(req, 'id');
      if (pendingMessageSends.has(convId)) {
        return res.status(409).json({ error: 'Conversation is already streaming' });
      }
      releaseCleanup = streamSupervisor.tryBeginConversationCleanup(convId, chatService.getWorkspaceIdForConv(convId));
      if (!releaseCleanup) return res.status(409).json({ error: 'Session is resetting. Try again shortly.' });
      await cleanupConversationRuntime(convId);
      clearWsBuffer(convId);
      memoryWatcher.unwatch(convId);
      memoryFingerprints.delete(convId);
      memoryMcp.revokeMemoryMcpSession(convId);
      kbSearchMcp.revokeKbSearchSession(convId);
      const ok = await chatService.deleteConversation(convId);
      if (!ok) return res.status(404).json({ error: 'Conversation not found' });
      res.json({ ok: true });
    } catch (err: unknown) {
      if (isWorktreeIsolationError(err)) {
        return res.status(err.status).json({ error: err.message, code: err.code, blockers: err.blockers });
      }
      res.status(500).json({ error: (err as Error).message });
    } finally {
      releaseCleanup?.();
    }
  });

  // ── Archive conversation ───────────────────────────────────────────────────
  router.patch('/conversations/:id/archive', csrfGuard, async (req: Request, res: Response) => {
    let releaseCleanup: (() => void) | null = null;
    try {
      const convId = param(req, 'id');
      if (pendingMessageSends.has(convId)) {
        return res.status(409).json({ error: 'Conversation is already streaming' });
      }
      releaseCleanup = streamSupervisor.tryBeginConversationCleanup(convId, chatService.getWorkspaceIdForConv(convId));
      if (!releaseCleanup) return res.status(409).json({ error: 'Session is resetting. Try again shortly.' });
      const preConv = await cleanupConversationRuntime(convId);
      clearWsBuffer(convId);
      memoryWatcher.unwatch(convId);
      memoryFingerprints.delete(convId);
      memoryMcp.revokeMemoryMcpSession(convId);
      kbSearchMcp.revokeKbSearchSession(convId);
      const ok = await chatService.archiveConversation(convId);
      if (!ok) return res.status(404).json({ error: 'Conversation not found' });
      if (preConv) {
        await enqueueWorkspaceContextFinalizer(preConv.workspaceId, convId, preConv.sessionNumber, 'archive');
      }
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    } finally {
      releaseCleanup?.();
    }
  });

  // ── Restore conversation ──────────────────────────────────────────────────
  router.patch('/conversations/:id/restore', csrfGuard, async (req: Request, res: Response) => {
    try {
      const ok = await chatService.restoreConversation(param(req, 'id'));
      if (!ok) return res.status(404).json({ error: 'Conversation not found' });
      res.json({ ok: true });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Set / clear unread flag ───────────────────────────────────────────────
  router.patch('/conversations/:id/unread', csrfGuard, async (req: Request, res: Response) => {
    try {
      const { unread } = validateSetUnreadRequest(req.body);
      const ok = await chatService.setConversationUnread(param(req, 'id'), unread);
      if (!ok) return res.status(404).json({ error: 'Conversation not found' });
      res.json({ ok: true, unread });
    } catch (err: unknown) {
      if (isContractValidationError(err)) {
        return res.status(400).json({ error: err.message });
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Pin / unpin an active-session message ────────────────────────────────
  router.patch('/conversations/:id/messages/:messageId/pin', csrfGuard, async (req: Request, res: Response) => {
    try {
      const { pinned } = validateSetMessagePinnedRequest(req.body);
      const result = await chatService.setMessagePinned(param(req, 'id'), param(req, 'messageId'), pinned);
      if (!result) return res.status(404).json({ error: 'Conversation or message not found' });
      res.json({ ok: true, pinned, message: result.message });
    } catch (err: unknown) {
      if (isContractValidationError(err)) {
        return res.status(400).json({ error: err.message });
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Download conversation as markdown ──────────────────────────────────────
  router.get('/conversations/:id/download', async (req: Request, res: Response) => {
    try {
      const md = await chatService.conversationToMarkdown(param(req, 'id'));
      if (!md) return res.status(404).json({ error: 'Conversation not found' });
      const conv = await chatService.getConversation(param(req, 'id'));
      const filename = (conv!.title || 'conversation').replace(/[^a-zA-Z0-9-_ ]/g, '').substring(0, 50).trim() + '.md';
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(md);
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Download session as markdown ────────────────────────────────────────────
  router.get('/conversations/:id/sessions/:num/download', async (req: Request, res: Response) => {
    try {
      const sessionNumber = Number(param(req, 'num'));
      const md = await chatService.sessionToMarkdown(param(req, 'id'), sessionNumber);
      if (!md) return res.status(404).json({ error: 'Session not found' });
      const conv = await chatService.getConversation(param(req, 'id'));
      const title = (conv!.title || 'conversation').replace(/[^a-zA-Z0-9-_ ]/g, '').substring(0, 50).trim();
      const filename = `${title}-session-${sessionNumber}.md`;
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(md);
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Session history ────────────────────────────────────────────────────────
  router.get('/conversations/:id/sessions', async (req: Request, res: Response) => {
    try {
      const sessions = await chatService.getSessionHistory(param(req, 'id'));
      if (!sessions) return res.status(404).json({ error: 'Conversation not found' });
      res.json({ sessions });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Get session messages ───────────────────────────────────────────────────
  router.get('/conversations/:id/sessions/:num/messages', async (req: Request, res: Response) => {
    try {
      const sessionNumber = Number(param(req, 'num'));
      if (!sessionNumber || sessionNumber < 1) {
        return res.status(400).json({ error: 'Invalid session number' });
      }
      const messages = await chatService.getSessionMessages(param(req, 'id'), sessionNumber);
      if (!messages) return res.status(404).json({ error: 'Session not found' });
      res.json({ messages });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Reset session ──────────────────────────────────────────────────────────
  router.post('/conversations/:id/reset', csrfGuard, async (req: Request, res: Response) => {
    let releaseReset: (() => void) | null = null;
    try {
      const body = validateResetConversationRequest(req.body);
      const convId = param(req, 'id');
      if (hasInFlightTurn(convId)) {
        return res.status(409).json({ error: 'Cannot reset session while streaming' });
      }
      releaseReset = streamSupervisor.tryBeginSessionReset(convId);
      if (!releaseReset) return res.status(409).json({ error: 'Cannot reset session while streaming' });
      // Capture a usable runtime BEFORE resetting the session, so finalizers and
      // adapter cleanup use the reset-selected replacement when the stored
      // conversation profile has been deleted.
      const preConv = await chatService.getConversation(convId);
      let endingRuntime: Awaited<ReturnType<ChatService['resolveCliProfileRuntimeForSessionReset']>> | null = null;
      if (preConv) {
        try {
          endingRuntime = await chatService.resolveCliProfileRuntimeForSessionReset(preConv.cliProfileId, preConv.backend);
          if (body.cliProfileId && body.cliProfileId !== endingRuntime.cliProfileId) {
            return res.status(409).json({ error: 'Cannot switch CLI profile while resetting a session with a valid profile' });
          }
          if (body.backend && body.backend !== endingRuntime.backendId) {
            return res.status(400).json({ error: `CLI profile backend ${endingRuntime.backendId} does not match requested backend ${body.backend}` });
          }
        } catch (err: unknown) {
          if (isCliProfileResolutionError(err)) {
            if (!body.cliProfileId) {
              return res.status(400).json({ error: (err as Error).message });
            }
            const canRepairMissingProfile = await conversationHasMissingCliProfile(chatService, preConv);
            if (!canRepairMissingProfile) {
              return res.status(409).json({ error: 'Cannot switch CLI profile while resetting a session with a valid profile' });
            }
            endingRuntime = await chatService.resolveCliProfileRuntime(body.cliProfileId, body.backend || preConv.backend);
            if (body.backend && body.backend !== endingRuntime.backendId) {
              return res.status(400).json({ error: `CLI profile backend ${endingRuntime.backendId} does not match requested backend ${body.backend}` });
            }
          } else {
            throw err;
          }
        }
      }

      // Drain the ending backend before resetSession can switch the Git branch.
      // A deleted profile can select a replacement with a different backend.
      for (const backendId of new Set([preConv?.backend, endingRuntime?.backendId])) {
        if (backendId) await backendRegistry.get(backendId)?.onSessionReset(convId);
      }

      // Clear any stale event buffer so a subsequent WS connection
      // doesn't replay old-session events into the new session.
      clearWsBuffer(convId);
      const result = await chatService.resetSession(convId, {
        ...(endingRuntime ? { runtime: endingRuntime } : {}),
      });
      if (!result) return res.status(404).json({ error: 'Conversation not found' });

      const resetWorkspaceId = chatService.getWorkspaceIdForConv(convId);
      if (resetWorkspaceId) {
        await enqueueSessionSummaryFinalizer(resetWorkspaceId, convId, result.archivedSession.number, endingRuntime);
        await enqueueMemoryFinalizer(resetWorkspaceId, convId, result.archivedSession.number, endingRuntime);
        await enqueueWorkspaceContextFinalizer(resetWorkspaceId, convId, result.archivedSession.number, 'session_reset');
      }

      // Revoke any Memory / KB Search MCP tokens issued for this conversation.
      memoryMcp.revokeMemoryMcpSession(convId);
      kbSearchMcp.revokeKbSearchSession(convId);

      res.json(result);
    } catch (err: unknown) {
      if (isContractValidationError(err)) {
        return res.status(400).json({ error: err.message });
      }
      if (isCliProfileResolutionError(err)) {
        return res.status(400).json({ error: (err as Error).message });
      }
      if (isWorktreeIsolationError(err)) {
        return res.status(err.status).json({ error: err.message, code: err.code, blockers: err.blockers });
      }
      res.status(500).json({ error: (err as Error).message });
    } finally {
      releaseReset?.();
    }
  });


  return router;
}
