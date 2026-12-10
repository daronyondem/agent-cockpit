import express from 'express';
import path from 'path';
import { csrfGuard } from '../../middleware/csrf';
import type { ChatService } from '../../services/chatService';
import type { BackendRegistry } from '../../services/backends/registry';
import { BackendCleanupError, type BaseBackendAdapter } from '../../services/backends/base';
import { assertCopilotSelection } from '../../services/backends/copilotCatalog';
import { copilotChatTransport, resolveCopilotCliRuntime } from '../../services/backends/copilotRuntime';
import { copilotMessageInput } from '../../services/backends/copilotMedia';
import { AntigravityAdapter, preflightAntigravityChat } from '../../services/backends/antigravity';
import { antigravityImageVerified, antigravityReadImages } from '../../services/backends/antigravityAttachments';
import { ACTIVE_STREAM_JOB_STATES } from '../../services/streamJobRegistry';
import { StreamJobSupervisor, type PendingMessageSend } from '../../services/streamJobSupervisor';
import type { MemoryMcpServer } from '../../services/memoryMcp';
import type { KbSearchMcpServer } from '../../services/kbSearchMcp';
import { validateConversationInputRequest, validateSendMessageRequest } from '../../contracts/streams';
import { resolveConversationAttachments } from '../../services/chat/attachments';
import { isContractValidationError } from '../../contracts/validation';
import type {
  ActiveStreamEntry,
  ClaudeCodeMode,
  EffortLevel,
  McpServerConfig,
  Request,
  Response,
  SendMessageResult,
  ServiceTier,
  StreamJobRuntimeInfo,
  StreamJobState,
} from '../../types';
import { logger } from '../../utils/logger';
import { buildMemoryMcpAddendum, buildMemoryMcpResumeReminder } from './memoryPrompt';
import { conversationHasMissingCliProfile, isCliProfileResolutionError, param, sendError } from './routeUtils';

const log = logger.child({ module: 'stream-routes' });

type Conversation = NonNullable<Awaited<ReturnType<ChatService['getConversation']>>>;
type CliRuntime = Awaited<ReturnType<ChatService['resolveCliProfileRuntime']>>;

function conversationExecutionDir(conv: Conversation): string | null {
  return conv.executionDir || conv.workingDir || null;
}

export interface AttachAndPipeStreamArgs {
  convId: string;
  conv: Conversation;
  backendId: string;
  runtime: CliRuntime;
  adapter: BaseBackendAdapter;
  sendResult: SendMessageResult;
  jobId: string;
  needsTitleUpdate: boolean;
  titleUpdateMessage: string | null;
  model: string | null;
  effort: EffortLevel | null;
  claudeCodeMode?: ClaudeCodeMode | null;
  serviceTier?: ServiceTier | null;
  logUserMessageId?: string | null;
  logUserMessageTimestamp?: string | null;
}

export interface StreamRoutesOptions {
  chatService: ChatService;
  backendRegistry: BackendRegistry;
  streamSupervisor: StreamJobSupervisor;
  streamJobs: StreamJobSupervisor['registry'];
  activeStreams: Map<string, ActiveStreamEntry>;
  pendingMessageSends: Map<string, PendingMessageSend>;
  memoryMcp: MemoryMcpServer;
  kbSearchMcp: KbSearchMcpServer;
  hasInFlightTurn: (convId: string) => boolean;
  requestPendingAbort: (convId: string) => Promise<boolean>;
  abortActiveStream: (convId: string) => Promise<boolean>;
  finalizePendingAbortIfRequested: (convId: string, backend: string, pending: PendingMessageSend) => Promise<boolean>;
  attachAndPipeStream: (args: AttachAndPipeStreamArgs) => Promise<void>;
  isWsConnected: (convId: string) => boolean;
}

export function createStreamRouter(opts: StreamRoutesOptions): express.Router {
  const {
    chatService,
    backendRegistry,
    streamSupervisor,
    streamJobs,
    activeStreams,
    pendingMessageSends,
    memoryMcp,
    kbSearchMcp,
    hasInFlightTurn,
    requestPendingAbort,
    abortActiveStream,
    finalizePendingAbortIfRequested,
    attachAndPipeStream,
    isWsConnected,
  } = opts;
  const router = express.Router();

  // ── Active streams ─────────────────────────────────────────────────────────
  // Lets the frontend rehydrate sidebar "streaming" dots after a page refresh.
  // `activeStreams` is the in-memory registry of CLI streams whose generator
  // has not yet returned — a conversation is listed here while its stream is
  // running OR paused awaiting user input (plan approval / question).
  router.get('/active-streams', async (_req: Request, res: Response) => {
    try {
      const streamsById = new Map<string, {
        id: string;
        jobId?: string | null;
        state?: string;
        backend: string;
        startedAt: string | null;
        lastEventAt: string | null;
        connected: boolean;
        runtimeAttached: boolean;
        pending: boolean;
        runtime: StreamJobRuntimeInfo | null;
      }>();

      for (const job of await streamJobs.listActive()) {
        streamsById.set(job.conversationId, {
          id: job.conversationId,
          jobId: job.id,
          state: job.state,
          backend: job.backend,
          startedAt: job.startedAt || job.createdAt || null,
          lastEventAt: job.lastEventAt || job.startedAt || job.createdAt || null,
          connected: isWsConnected(job.conversationId),
          runtimeAttached: activeStreams.has(job.conversationId),
          pending: pendingMessageSends.has(job.conversationId),
          runtime: job.runtime || null,
        });
      }

      for (const [id, entry] of activeStreams.entries()) {
        const existing = streamsById.get(id);
        streamsById.set(id, {
          id,
          jobId: entry.jobId || existing?.jobId || null,
          state: existing?.state || 'running',
          backend: entry.backend,
          startedAt: entry.startedAt || existing?.startedAt || null,
          lastEventAt: entry.lastEventAt || entry.startedAt || existing?.lastEventAt || null,
          connected: isWsConnected(id),
          runtimeAttached: true,
          pending: existing?.pending || false,
          runtime: existing?.runtime || null,
        });
      }

      const streams = Array.from(streamsById.values())
        .filter((stream) => ACTIVE_STREAM_JOB_STATES.has((stream.state || 'running') as StreamJobState));
      res.json({ ids: streams.map(s => s.id), streams });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });


  router.post('/conversations/:id/abort', csrfGuard, async (req: Request, res: Response) => {
    try {
      const convId = param(req, 'id');
      const conv = await chatService.getConversation(convId);
      if (!conv) return res.status(404).json({ error: 'Conversation not found' });

      let aborted = await abortActiveStream(convId);
      if (!aborted) aborted = await requestPendingAbort(convId);
      if (!aborted) {
        return res.json({ ok: true, aborted: false });
      }
      res.json({ ok: true, aborted: true });
    } catch (err: unknown) {
      res.status(500).json({ error: (err as Error).message });
    }
  });


  router.post('/conversations/:id/message', csrfGuard, async (req: Request, res: Response) => {
    const convId = param(req, 'id');
    let body: ReturnType<typeof validateSendMessageRequest>;
    try {
      body = validateSendMessageRequest(req.body);
    } catch (err: unknown) {
      if (isContractValidationError(err)) {
        return res.status(400).json({ error: err.message });
      }
      throw err;
    }
    const { content, backend, model, effort, claudeCodeMode, cliProfileId, serviceTier } = body;
    log.debug('POST /message accepted', { conversationId: convId, contentLength: content.length, activeStream: activeStreams.has(convId), wsConnected: isWsConnected(convId) });

    let conv = await chatService.getConversation(convId);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });
    let executionDir = conversationExecutionDir(conv);
    if (streamSupervisor.isResetting(convId, chatService.getWorkspaceIdForConv(convId))) {
      return res.set('Retry-After', '1').status(503).json({ error: 'Session is resetting. Try again shortly.' });
    }
    if (hasInFlightTurn(convId)) {
      return res.status(409).json({ error: 'Conversation is already streaming' });
    }

    const attachmentRoot = path.join(chatService.artifactsDir, convId);
    let attachments: Awaited<ReturnType<typeof resolveConversationAttachments>>;
    let attachmentImageBytes: Buffer[] | undefined;
    let jobHandedOff = false;
    let pendingMessageSend: PendingMessageSend | null = null;
    try {
      pendingMessageSend = await streamSupervisor.beginAcceptedTurn({
        conversationId: convId,
        sessionId: conv.currentSessionId,
        backend: conv.backend,
        cliProfileId: conv.cliProfileId || cliProfileId || null,
        model: model !== undefined ? (model || null) : (conv.model || null),
        effort: effort !== undefined ? (effort || null) : (conv.effort || null),
        claudeCodeMode: claudeCodeMode !== undefined ? claudeCodeMode : (conv.claudeCodeMode || null),
        serviceTier: serviceTier !== undefined ? serviceTier : (conv.serviceTier || null),
        workingDir: executionDir,
      });
      const jobId = pendingMessageSend.jobId;
      // Resolve uploads only after the pending send is registered, so the
      // in-flight check and registration above stay one synchronous step.
      try {
        attachments = await resolveConversationAttachments(attachmentRoot, body.attachments || []);
      } catch (err) {
        return res.status(400).json({ error: (err as Error).message });
      }

      try {
        if (cliProfileId) {
          const profileOrProviderChanged = cliProfileId !== conv.cliProfileId || (backend && backend !== conv.backend);
          if (profileOrProviderChanged) {
            const canRepairMissingProfile = conv.messages.length > 0
              ? await conversationHasMissingCliProfile(chatService, conv)
              : false;
            if (conv.messages.length > 0 && !canRepairMissingProfile) {
              return res.status(409).json({ error: 'Cannot switch CLI profile after the active session has messages' });
            }
            await chatService.updateConversationCliProfile(convId, cliProfileId, backend || conv.backend);
            // The switch drops a model/effort chosen from the previous profile's catalog.
            conv = (await chatService.getConversation(convId))!;
          }
        } else if (backend && backend !== conv.backend) {
          await chatService.updateConversationBackend(convId, backend);
          conv = (await chatService.getConversation(convId))!;
        }
      } catch (err: unknown) {
        if (isCliProfileResolutionError(err)) {
          return res.status(400).json({ error: (err as Error).message });
        }
        throw err;
      }
    if (model !== undefined && model !== (conv.model || undefined)) {
      await chatService.updateConversationModel(convId, model || null);
    }
    if (effort !== undefined && effort !== (conv.effort || undefined)) {
      await chatService.updateConversationEffort(convId, effort || null);
    }
    if (claudeCodeMode !== undefined && claudeCodeMode !== (conv.claudeCodeMode || null)) {
      await chatService.updateConversationClaudeCodeMode(convId, claudeCodeMode || null);
    }
    if (serviceTier !== undefined && serviceTier !== (conv.serviceTier || null)) {
      await chatService.updateConversationServiceTier(convId, serviceTier);
    }
    conv = (await chatService.getConversation(convId))!;
    executionDir = conversationExecutionDir(conv);

    let runtime: Awaited<ReturnType<ChatService['resolveCliProfileRuntime']>>;
    try {
      runtime = await chatService.resolveCliProfileRuntime(conv.cliProfileId, conv.backend);
    } catch (err: unknown) {
      if (isCliProfileResolutionError(err)) {
        return res.status(400).json({ error: (err as Error).message });
      }
      throw err;
    }
    const backendId = runtime.backendId;
    if (cliProfileId && backend && backend !== backendId) {
      return res.status(400).json({ error: `CLI profile backend ${backendId} does not match requested backend ${backend}` });
    }
    if (backendId === 'copilot') {
      try {
        const metadata = await backendRegistry.get(backendId)!.getMetadata({ cliProfile: runtime.profile });
        assertCopilotSelection(metadata, { model: conv.model, effort: conv.effort }, resolveCopilotCliRuntime(runtime.profile).env);
        copilotMessageInput(content, metadata.models || [], conv.model, resolveCopilotCliRuntime(runtime.profile).env, copilotChatTransport(runtime.profile));
      } catch (error) { return sendError(res, 400, error); }
    }
    if (backendId === 'antigravity') {
      try {
        const current = backendRegistry.get('antigravity');
        if (current instanceof AntigravityAdapter) current.assertSendAdmission();
        if (attachments.length) {
          if (!antigravityImageVerified(conv.model || undefined)) throw new Error('Antigravity image input requires the verified model');
          attachmentImageBytes = await antigravityReadImages(attachments, attachmentRoot);
        }
        if (!runtime.profile || !executionDir) throw new Error('Antigravity requires an explicit profile and workspace');
        await preflightAntigravityChat(runtime.profile, executionDir, chatService.getWorkspaceIdForConv(convId) || convId);
      } catch (error) {
        return error instanceof BackendCleanupError || (error instanceof Error && /admission is closed/.test(error.message))
          ? res.status(503).json({ error: error.message })
          : sendError(res, 400, error);
      }
    }
    await streamSupervisor.markPreparing(jobId, {
      backend: backendId,
      sessionId: conv.currentSessionId,
      cliProfileId: runtime.cliProfileId || conv.cliProfileId || null,
      model: conv.model || null,
      effort: conv.effort || null,
      claudeCodeMode: conv.claudeCodeMode || null,
      serviceTier: conv.serviceTier || null,
      workingDir: executionDir,
    });
    const recoveryMessageLimit = conv.messages.length;
    const userMsg = await chatService.addMessage(convId, 'user', content.trim(), backendId);
    await streamSupervisor.markPreparing(jobId, {
      userMessageId: userMsg?.id || null,
    });
    if (await finalizePendingAbortIfRequested(convId, backendId, pendingMessageSend)) {
      return res.json({ userMessage: userMsg, streamReady: false, aborted: true });
    }

    const isNewSession = conv.messages.length === 0;

    const workspaceIdForSend = chatService.getWorkspaceIdForConv(convId);
    const memoryEnabledForSend = workspaceIdForSend
      ? await chatService.getWorkspaceMemoryEnabled(workspaceIdForSend)
      : false;
    // All memory-enabled sessions get the Memory MCP stub so they can
    // search memory and persist notes. Kiro spawns it over ACP's
    // `mcpServers`; Claude Code spawns it via `--mcp-config`.
    const needsMemoryMcp = memoryEnabledForSend && !!workspaceIdForSend;
    const kbEnabledForSend = workspaceIdForSend
      ? await chatService.getWorkspaceKbEnabled(workspaceIdForSend)
      : false;
    const needsKbMcp = kbEnabledForSend && !!workspaceIdForSend;
    let cliMessage = content.trim();
    if (isNewSession) {
      // Build the user-message prefix: workspace discussion history
      // pointer, then workspace memory pointer (read-side access to the
      // merged memory store), then workspace KB pointer (read-side
      // access to the knowledge pipeline state and entries). All live
      // in the user message — not the system prompt — so they survive
      // `--resume` via the CLI's own conversation history on subsequent
      // turns.
      const prefixes: string[] = [];
      const ctx = chatService.getWorkspaceDiscussionHistoryPointer(convId);
      if (ctx) prefixes.push(ctx);
      if (workspaceIdForSend) {
        const memPointer = await chatService.getWorkspaceMemoryPointer(workspaceIdForSend);
        if (memPointer) prefixes.push(memPointer);
        const kbPointer = await chatService.getWorkspaceKbPointer(workspaceIdForSend);
        if (kbPointer) prefixes.push(kbPointer);
      }
      if (prefixes.length > 0) {
        cliMessage = prefixes.join('\n\n') + '\n\n' + cliMessage;
      }
    } else if (needsMemoryMcp) {
      cliMessage = buildMemoryMcpResumeReminder() + '\n\n' + cliMessage;
    }

    let systemPrompt = '';
    if (isNewSession || backendId === 'cortex-code' || backendId === 'antigravity') {
      const settings = await chatService.getSettings();
      const globalPrompt = settings.systemPrompt || '';
      const wsInstructions = workspaceIdForSend ? (await chatService.getWorkspaceInstructions(workspaceIdForSend)) || '' : '';
      // Append an addendum that teaches the CLI to use memory MCP tools
      // for targeted recall and durable writes. Runs for
      // Claude Code too: its native `#` flow covers explicit saves, but
      // `memory_note` captures incidental durable facts mentioned
      // conversationally.
      const memoryMcpAddendum = needsMemoryMcp ? buildMemoryMcpAddendum() : '';
      const kbMcpAddendum = needsKbMcp
        ? (() => {
            const kbPath = path.resolve(chatService.getKbKnowledgeDir(workspaceIdForSend));
            return [
              '# Knowledge Base',
              'You have access to a workspace knowledge base via MCP tools (from the `agent-cockpit-kb-search` server) and the local filesystem.',
              '',
              '## Search tools (use these to find relevant knowledge)',
              '- `search_topics(query)` — semantic + keyword search across all synthesized topics. Returns topic IDs, titles, summaries, and scores.',
              '- `search_entries(query)` — semantic + keyword search across all digested entries. Returns entry IDs, titles, summaries, and scores.',
              '- `get_topic(topic_id)` — full topic content, connections, and assigned entry list.',
              '- `get_topic_neighborhood(topic_id, depth?, limit?, min_confidence?, include_entries?)` — graph neighbors connected through synthesized relationships.',
              '- `find_similar_topics(topic_id)` — topics with similar embeddings.',
              '- `find_unconnected_similar(topic_id)` — similar topics with no existing connection.',
              '- `list_documents(query?)` — list converted source documents and unit counts.',
              '- `get_document_structure(raw_id)` — inspect page, slide, section, or fallback ranges without reading full content.',
              '- `get_source_range(raw_id, start_unit, end_unit)` — read a bounded converted source range with referenced media paths.',
              '- `kb_ingest(file_path)` — ingest a local file into the knowledge base.',
              '',
              '## Reading full content (use after search narrows results)',
              `- Entries: \`${kbPath}/entries/<entryId>/entry.md\` — YAML frontmatter (title, tags, source) + digested markdown body.`,
              `- Synthesis: \`${kbPath}/synthesis/*.md\` — cross-entry topic synthesis.`,
              `- Reflections: \`${kbPath}/synthesis/reflections/*.md\` — cross-topic insights, patterns, contradictions, and gaps (generated during dreaming).`,
              `- DB: \`${kbPath}/state.db\` — SQLite index of raw files, folders, and entries.`,
              '',
              '## Workflow',
              'Use search tools first to find relevant topics and entries by semantic meaning. For large source documents, inspect structure first, then fetch only the needed source ranges. Search narrows the space; targeted reads give you depth.',
            ].join('\n');
          })()
        : '';
      const fileDeliveryAddendum = [
        '# File delivery',
        'When the user explicitly asks you to create, generate, or give them a downloadable file (e.g. "give me a CSV", "create a report file", "export this as JSON"), follow these steps:',
        '1. Create the file in the current working directory.',
        '2. After creating the file, output a reference on its own line using this exact format:',
        '   <!-- FILE_DELIVERY:/absolute/path/to/file.ext -->',
        '3. You may include multiple FILE_DELIVERY markers if the user asks for multiple files.',
        '',
        'Do NOT use FILE_DELIVERY for files you create as part of normal coding tasks (editing source code, config files, etc.). Only use it when the user explicitly wants a deliverable file to download.',
      ].join('\n');
      const parts = [globalPrompt, wsInstructions, memoryMcpAddendum, kbMcpAddendum, fileDeliveryAddendum].filter(Boolean);
      systemPrompt = parts.join('\n\n');
    }

    if (await finalizePendingAbortIfRequested(convId, backendId, pendingMessageSend)) {
      return res.json({ userMessage: userMsg, streamReady: false, aborted: true });
    }

    const adapter = backendRegistry.get(backendId);
    if (!adapter) {
      return res.status(400).json({ error: `Unknown backend: ${backendId}` });
    }

    // Mint MCP tokens for Memory and KB Search when their respective
    // features are enabled. Both use the same pattern: session-scoped
    // bearer tokens revoked on session reset or conversation delete.
    let mcpServers: McpServerConfig[] | undefined;
    if (needsMemoryMcp && workspaceIdForSend) {
      const issued = memoryMcp.issueMemoryMcpSession(convId, workspaceIdForSend, { activeChatRuntime: runtime });
      mcpServers = issued.mcpServers;
      log.debug('Issued memory MCP token', { conversationId: convId, backend: backendId });
    }
    if (needsKbMcp && workspaceIdForSend) {
      const kbIssued = kbSearchMcp.issueKbSearchSession(convId, workspaceIdForSend);
      mcpServers = [...(mcpServers || []), ...kbIssued.mcpServers];
      log.debug('Issued KB Search MCP token', { conversationId: convId, backend: backendId });
    }
    if (await finalizePendingAbortIfRequested(convId, backendId, pendingMessageSend)) {
      return res.json({ userMessage: userMsg, streamReady: false, aborted: true });
    }

    log.info('Starting CLI stream', { conversationId: convId, sessionId: conv.currentSessionId, isNewSession, backend: backendId, workingDir: executionDir || 'default' });
    // Re-fetch conversation so we pick up any effort downgrade triggered by a
    // model change in this same request.
    const refreshedConv = await chatService.getConversation(convId);
    if (await finalizePendingAbortIfRequested(convId, backendId, pendingMessageSend)) {
      return res.json({ userMessage: userMsg, streamReady: false, aborted: true });
    }
    const effectiveEffort = effort !== undefined
      ? (refreshedConv?.effort || undefined)
      : (conv.effort || undefined);
    const effectiveClaudeCodeMode = refreshedConv?.claudeCodeMode || undefined;
    const effectiveServiceTier = serviceTier !== undefined
      ? (refreshedConv?.serviceTier || undefined)
      : (conv.serviceTier || undefined);
    const sendResult = adapter.sendMessage(cliMessage, {
        ...(attachments.length ? { attachments, attachmentRoot, attachmentImageBytes } : {}),
      sessionId: conv.currentSessionId,
      conversationId: convId,
      workspaceId: workspaceIdForSend || undefined,
      cliProfileId: runtime.cliProfileId || refreshedConv?.cliProfileId || conv.cliProfileId || undefined,
      cliProfile: runtime.profile,
      isNewSession,
      workingDir: executionDir,
      systemPrompt,
      externalSessionId: conv.externalSessionId || null,
      sessionRecovery: !isNewSession
        ? {
            createSnapshot: ({ previousNativeSessionId, reason }) => chatService.createSessionRecoverySnapshot(convId, {
              backend: backendId,
              previousNativeSessionId,
              reason,
              messageLimit: recoveryMessageLimit,
            }),
          }
        : undefined,
      model: model || conv.model || undefined,
      effort: effectiveEffort,
      claudeCodeMode: effectiveClaudeCodeMode,
      serviceTier: effectiveServiceTier,
      mcpServers,
    });
    const needsTitleUpdate = isNewSession && !conv.titleManuallySet;
    await attachAndPipeStream({
      convId,
      conv,
      backendId,
      runtime,
      adapter,
      sendResult,
      jobId,
      needsTitleUpdate,
      titleUpdateMessage: needsTitleUpdate ? content.trim() : null,
      model: model || conv.model || null,
      effort: effectiveEffort || null,
      claudeCodeMode: effectiveClaudeCodeMode || null,
      serviceTier: effectiveServiceTier || null,
      logUserMessageId: userMsg?.id || null,
      logUserMessageTimestamp: userMsg?.timestamp || null,
    });
    jobHandedOff = true;

    res.json({ userMessage: userMsg, streamReady: true });
    } finally {
      if (pendingMessageSend) {
        streamSupervisor.clearPending(convId, pendingMessageSend);
      }
      if (!jobHandedOff) {
        try {
          if (pendingMessageSend) await streamSupervisor.completeJob(pendingMessageSend.jobId);
        } catch (err: unknown) {
          log.warn('Failed to delete unstarted stream job', { conversationId: convId, error: err });
        }
      }
    }
  });

  router.post('/conversations/:id/input', csrfGuard, async (req: Request, res: Response) => {
    const convId = param(req, 'id');
    let body: ReturnType<typeof validateConversationInputRequest>;
    try {
      body = validateConversationInputRequest(req.body);
    } catch (err: unknown) {
      if (isContractValidationError(err)) {
        return res.status(400).json({ error: err.message });
      }
      throw err;
    }
    const { text, streamActive, decisionId } = body;

    const conv = await chatService.getConversation(convId);
    if (!conv) return res.status(404).json({ error: 'Conversation not found' });

    const entry = activeStreams.get(convId);
    const correlated = body.requestId !== undefined || body.turnId !== undefined;
    if (entry?.deliverInput && (streamActive || correlated)) {
      if (entry.abortRequested || entry.abortFinalizing || entry.terminalFinalizing) return res.status(409).json({ error: 'This input is no longer active.' });
      try {
        const result = await entry.deliverInput(body);
        return result.accepted ? res.json({ mode: 'stdin' }) : res.status(result.status).json({ error: result.error });
      } catch { return res.status(503).json({ error: 'Input delivery failed. Do not automatically resend this input.' }); }
    }
    if (correlated || entry?.backend === 'copilot') return res.status(409).json({ error: 'This input is no longer active; your draft was preserved.' });
    if (streamActive && entry?.sendInput) {
      log.debug('Delivering interaction input via active stream', { conversationId: convId });
      if (entry.deferPlanApprovalInput) {
        entry.pendingPlanApprovalInput = text.trim();
        if (!entry.pendingPlanApprovalTimer) {
          entry.pendingPlanApprovalTimer = setTimeout(() => {
            const current = activeStreams.get(convId);
            if (current !== entry || !entry.pendingPlanApprovalInput || !entry.sendInput) return;
            const deferred = entry.pendingPlanApprovalInput;
            entry.pendingPlanApprovalInput = null;
            entry.deferPlanApprovalInput = false;
            entry.pendingPlanApprovalTimer = null;
            entry.sendInput(deferred);
          }, 3_000);
          entry.pendingPlanApprovalTimer.unref?.();
        }
        return res.json({ mode: 'stdin' });
      }
      if (entry.sendInput(text.trim(), decisionId) === false) {
        return res.status(409).json({ error: 'This interaction is no longer active or its answer is invalid.' });
      }
      return res.json({ mode: 'stdin' });
    }

    if (decisionId && backendRegistry.get(conv.backend)?.decisionsRequireActiveTurn) {
      return res.status(409).json({ error: 'This interaction is no longer active.' });
    }

    return res.json({ mode: 'message' });
  });


  return router;
}
