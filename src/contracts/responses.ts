import type { ExplorerEntry, ExplorerPreviewResponse, ExplorerTreeResponse, FilePreviewResponse } from './explorer';
import type { CopilotUsage, ContextWindowUsage } from './copilotUsage';

export type EffortLevel = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra';
export type ServiceTier = 'fast';
export type ClaudeCodeMode = 'ultracode';
export type AttachmentKind = 'image' | 'pdf' | 'text' | 'code' | 'md' | 'folder' | 'file';

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  costSource?: 'reported' | 'estimated' | 'none';
  estimatedCostUsd?: number;
  costSnapshot?: {
    catalogVersion: string;
    pricedAt: string;
    provider: 'openai' | 'anthropic' | 'kiro';
    model: string;
    pricingTier?: string;
    pricingEntryId: string;
    sourceUrl: string;
    verifiedAt: string;
    effectiveDate: string;
    currency: 'USD';
    unit: 'tokens' | 'credits';
    ratesPerMillion?: {
      input: number;
      output: number;
      cachedInput?: number;
      cacheWrite?: number;
    };
    longContextThresholdTokens?: number;
    usdPerCredit?: number;
  };
  credits?: number;
  pricingTier?: string;
  contextUsagePercentage?: number;
  contextWindow?: ContextWindowUsage;
  copilot?: CopilotUsage;
}

export interface UsageLedgerRecord {
  backend: string;
  model: string;
  pricingTier?: string;
  usage: Usage;
}

export interface UsageLedgerDay {
  date: string;
  records: UsageLedgerRecord[];
}

export interface UsageLedger {
  days: UsageLedgerDay[];
}

export interface ToolActivity {
  tool: string;
  description: string;
  id: string | null;
  duration?: number | null;
  startTime: number;
  isAgent?: boolean;
  subagentType?: string;
  parentAgentId?: string;
  outcome?: string;
  summary?: string;
  status?: string;
  batchIndex?: number;
}

export interface AttachmentMeta {
  name: string;
  path: string;
  size?: number;
  kind: AttachmentKind;
  meta?: string;
}

export interface QueuedMessage {
  content: string;
  attachments?: AttachmentMeta[];
}

export type ContentBlock =
  | { type: 'text'; content: string }
  | { type: 'thinking'; content: string }
  | { type: 'tool'; activity: ToolActivity }
  | { type: 'artifact'; artifact: ConversationArtifact };

export interface ConversationArtifact {
  filename: string;
  path: string;
  kind: AttachmentKind;
  size?: number;
  mimeType?: string;
  title?: string;
  sourceToolId?: string | null;
}

export interface StreamError {
  message: string;
  source?: 'backend' | 'transport' | 'abort' | 'server';
}

export interface SessionRecoveryMetadata {
  backend: string;
  reason: string;
  previousNativeSessionId?: string | null;
  newNativeSessionId?: string | null;
  snapshotPath?: string | null;
  sourceSessionPath?: string | null;
  sourceSessionNumber?: number | null;
  snapshotMessageCount?: number | null;
  recoveryCount: number;
  occurredAt: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  backend: string;
  timestamp: string;
  thinking?: string;
  toolActivity?: ToolActivity[];
  contentBlocks?: ContentBlock[];
  streamError?: StreamError;
  goalEvent?: GoalEvent;
  sessionRecovery?: SessionRecoveryMetadata;
  turn?: 'progress' | 'final';
  pinned?: boolean;
}

export interface ConversationMessageWindow {
  messages: Message[];
  total: number;
  startIndex: number;
  endIndex: number;
  hasOlder: boolean;
  hasNewer: boolean;
}

export interface ConversationPinnedMessage {
  index: number;
  message: Message;
}

export interface ConversationListItem {
  id: string;
  title: string;
  updatedAt: string;
  backend: string;
  cliProfileId?: string;
  model?: string;
  effort?: EffortLevel;
  claudeCodeMode?: ClaudeCodeMode;
  serviceTier?: ServiceTier;
  workingDir: string;
  executionDir?: string;
  checkout?: ConversationCheckout;
  workspaceId: string;
  workspaceHash: string;
  workspaceKbEnabled: boolean;
  messageCount: number;
  lastMessage: string | null;
  usage: Usage | null;
  archived?: boolean;
  unread?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  backend: string;
  cliProfileId?: string;
  model?: string;
  effort?: EffortLevel;
  claudeCodeMode?: ClaudeCodeMode;
  serviceTier?: ServiceTier;
  workingDir: string;
  executionDir?: string;
  checkout?: ConversationCheckout;
  workspaceId: string;
  workspaceHash: string;
  currentSessionId: string;
  sessionNumber: number;
  messages: Message[];
  messageWindow?: ConversationMessageWindow;
  pinnedMessages?: ConversationPinnedMessage[];
  usage?: Usage;
  sessionUsage?: Usage;
  externalSessionId?: string;
  messageQueue?: QueuedMessage[];
  archived?: boolean;
}

export interface ConversationCheckout {
  mode: 'shared' | 'worktree';
  repoRoot?: string;
  worktreeRoot?: string;
  executionDir?: string;
  workspaceRelPath?: string;
  currentBranch?: string;
  remoteBaseRef?: string;
  updatedAt?: string;
}

export interface SessionHistoryItem {
  number: number;
  sessionId: string | null;
  startedAt: string;
  endedAt: string | null;
  messageCount: number;
  summary: string | null;
  isCurrent: boolean;
}

export interface ResetSessionResponse {
  conversation: Conversation;
  newSessionNumber: number;
  archivedSession?: {
    number: number;
    sessionId?: string | null;
    startedAt: string;
    endedAt: string;
    messageCount: number;
    summary?: string | null;
  };
}

export interface CurrentUserResponse {
  displayName: string | null;
  email: string | null;
  provider: 'local' | 'google' | 'github' | null;
}

export interface CliProfile {
  id: string;
  name: string;
  harness: 'codex' | 'claude-code' | 'kiro' | 'opencode' | 'grok-build' | 'cortex-code' | 'copilot' | 'antigravity';
  protocol?: 'standard' | 'interactive';
  opencode?: {
    provider?: string;
  };
  cortexCode?: { connection: string };
  disabled?: boolean;
}

export interface ModelOption {
  id: string;
  label: string;
  default?: boolean;
  supportedEffortLevels?: EffortLevel[];
  capabilities?: ModelCapabilities;
}

export interface BackendGoalCapability {
  set: boolean;
  clear: boolean;
  pause: boolean;
  resume: boolean;
  status: 'native' | 'transcript' | 'none';
}

export type ModelInputModality = 'text' | 'image' | 'audio' | 'pdf' | 'video';
export type ModelOutputModality = 'text' | 'image' | 'audio' | 'pdf' | 'video';
export type OneShotMediaTransport = 'explicit-attachment' | 'native-file-tool';
export type OneShotMediaInputCapabilities = Partial<Record<ModelInputModality, OneShotMediaTransport[]>>;

export interface ModelCapabilities {
  input?: Partial<Record<ModelInputModality, boolean>>;
  output?: Partial<Record<ModelOutputModality, boolean>>;
  attachment?: boolean;
  toolcall?: boolean;
  reasoning?: boolean;
}

export interface BackendCapabilities {
  thinking?: boolean;
  planMode?: boolean;
  agents?: boolean;
  toolActivity?: boolean;
  userQuestions?: boolean;
  stdinInput?: boolean;
  planRevision?: boolean;
  oneShot?: BackendOneShotCapabilities;
  oneShotMediaInput?: OneShotMediaInputCapabilities;
  goals?: boolean | BackendGoalCapability;
}

export interface BackendOneShotCapabilities {
  restrictedText: boolean;
  toolEnabled: boolean;
  sequential: boolean;
}

export interface BackendMetadata {
  id: string;
  label: string;
  icon?: string;
  capabilities?: BackendCapabilities;
  models?: ModelOption[];
  modelCatalog?: {
    source: 'runtime' | 'fallback';
    reason?: string;
    fetchedAt?: string;
  };
}

export interface WorkspaceContextGlobalSettings {
  cliProfileId?: string;
  cliBackend?: string;
  cliModel?: string;
  cliEffort?: EffortLevel;
  scanIntervalMinutes?: number;
  cliConcurrency?: number;
  maintenanceIntervalHours?: number;
  maintenanceCliConcurrency?: number;
}

export interface Settings {
  theme?: 'light' | 'dark' | 'system';
  sendBehavior?: 'enter' | 'ctrlEnter';
  systemPrompt?: string;
  defaultBackend?: string;
  cliProfiles?: CliProfile[];
  defaultCliProfileId?: string;
  defaultModel?: string;
  defaultEffort?: EffortLevel;
  defaultServiceTier?: ServiceTier;
  workingDirectory?: string;
  memory?: Record<string, unknown>;
  knowledgeBase?: Record<string, unknown>;
  workspaceContext?: WorkspaceContextGlobalSettings;
}

export interface BasicOkResponse {
  ok: boolean;
}

export interface SendMessageResponse {
  userMessage: Message;
  streamReady: boolean;
}

export interface ConversationInputResponse {
  mode: 'stdin' | 'message';
}

export type ThreadGoalBackend = 'codex' | 'claude-code' | 'claude-code-interactive' | 'grok-build' | 'copilot';
export type ThreadGoalStatus = 'active' | 'paused' | 'budgetLimited' | 'complete' | 'cleared' | 'unknown';
export type ThreadGoalSource = 'native' | 'transcript' | 'runtime' | 'unknown';

export interface ThreadGoalSupportedActions {
  clear: boolean;
  stopTurn: boolean;
  pause: boolean;
  resume: boolean;
}

export interface ThreadGoal {
  backend?: ThreadGoalBackend;
  threadId?: string | null;
  sessionId?: string | null;
  objective: string;
  status: ThreadGoalStatus;
  supportedActions?: ThreadGoalSupportedActions;
  /** Native Copilot objective identity within this session. */
  objectiveId?: number;
  /** Copilot AI-credit window; independent of token budgets and USD. */
  aiCreditLimit?: number | null;
  aiCreditsUsed?: number | null;
  tokenBudget?: number | null;
  tokensUsed?: number | null;
  timeUsedSeconds?: number | null;
  turns?: number | null;
  iterations?: number | null;
  lastReason?: string | null;
  createdAt?: number | null;
  updatedAt?: number | null;
  source?: ThreadGoalSource;
}

export type GoalEventKind = 'set' | 'resumed' | 'paused' | 'achieved' | 'budget_limited' | 'cleared' | 'updated' | 'unknown';

export interface GoalEvent {
  kind: GoalEventKind;
  backend?: ThreadGoalBackend | string;
  objective?: string;
  status?: ThreadGoalStatus;
  reason?: string | null;
  goal?: ThreadGoal | null;
}

export type CodexThreadGoalStatus = Extract<ThreadGoalStatus, 'active' | 'paused' | 'budgetLimited' | 'complete'>;

export type CodexThreadGoal = ThreadGoal & {
  threadId: string;
  status: CodexThreadGoalStatus;
  tokenBudget: number | null;
  tokensUsed: number;
  timeUsedSeconds: number;
  createdAt: number;
  updatedAt: number;
};

export interface StreamJobRuntimeInfo {
  externalSessionId?: string;
  activeTurnId?: string;
  processId?: number;
}

export interface ActiveStreamResponse {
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
}

export interface ActiveStreamsResponse {
  ids: string[];
  streams: ActiveStreamResponse[];
}

export interface UpdateStatus {
  localVersion: string;
  remoteVersion: string | null;
  updateAvailable: boolean;
  lastCheckedAt: string | null;
  lastError: string | null;
  inProgress: boolean;
  installChannel: 'production' | 'dev';
  installSource: 'github-release' | 'git-main' | 'unknown';
  installStateSource: 'stored' | 'inferred' | 'legacy' | 'corrupt';
}

export interface CliUpdateStatus {
  id: string;
  label: string;
  currentVersion: string | null;
  latestVersion: string | null;
  updateAvailable: boolean;
  installMethod: 'npm-global' | 'self-update' | 'unknown' | 'missing';
  commandPath?: string | null;
  lastCheckedAt?: string | null;
  lastError?: string | null;
  updateInProgress?: boolean;
  interactiveCompatibility?: CliCompatibilityStatus[];
  blocksAutoUpdate?: boolean;
  updateCaution?: string | null;
}

export interface CliCompatibilityStatus {
  providerId: 'claude-code-interactive';
  command: string;
  currentVersion: string | null;
  testedVersion: string;
  status: 'supported' | 'newer' | 'older' | 'unknown' | 'missing';
  severity: 'none' | 'warning' | 'error';
  message: string | null;
}

export interface CliUpdatesResponse {
  items: CliUpdateStatus[];
  lastCheckedAt: string | null;
}

export type { BrowserStreamFrame as StreamEvent } from './streamFrames';

export type {
  ExplorerEntry,
  ExplorerPreviewResponse,
  ExplorerTreeResponse,
  FilePreviewResponse,
};
