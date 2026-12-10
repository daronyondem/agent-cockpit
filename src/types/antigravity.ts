import type { CliProfile } from './cliProfiles';

export type AntigravityRecord = Record<string, unknown>;
export type AntigravityRpcId = string | number;

export interface AntigravityRpcMessage {
  jsonrpc: '2.0';
  id?: AntigravityRpcId;
  method?: string;
  params?: AntigravityRecord;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface AntigravityRpcDiagnostics {
  stdoutBytes: number;
  stderrBytes: number;
}

export interface AntigravityReply {
  readonly id: AntigravityRpcId;
  respond(result: unknown): boolean;
  reject(message?: string): boolean;
}

export interface AntigravityExecutablePin {
  readonly path: string;
  readonly sha256: string;
  readonly identity: string;
}

export interface AntigravityRuntimeOptions {
  profile: CliProfile;
  cwd: string;
  workspaceId: string;
  contextKey?: string;
  baseEnv?: NodeJS.ProcessEnv;
  managedEnv?: NodeJS.ProcessEnv;
}

/** Passive preparation only; native update-suppression runtime acceptance is pending. */
export interface AntigravityRuntimeCandidate {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<NodeJS.ProcessEnv>;
  readonly executable: AntigravityExecutablePin;
  readonly fingerprint: string;
  readonly launchPolicy: 'blocked-unverified-update-policy' | 'local-reviewed-chat';
}

export interface AntigravityProcessIdentity {
  pid: number;
  parent: number;
  group: number;
  uid: number;
  realUid?: number;
  started: string;
  startMicros?: string;
  zombie: boolean;
  stopped?: boolean;
  marked: boolean;
}

export interface AntigravityProcessInspector {
  snapshot(trackedPids: readonly number[]): Promise<AntigravityProcessIdentity[]>;
  signal(identity: AntigravityProcessIdentity, signal: 'SIGSTOP' | 'SIGTERM' | 'SIGKILL'): Promise<void>;
}

/** Factory ownership is registered before asynchronous native preparation. */
export interface AntigravityManagedRuntime {
  readonly isClosed: boolean;
  readonly client?: { readonly closed: Promise<Error> };
  close(): Promise<void>;
}

export interface AntigravityProcessorJob {
  done: Promise<string[]>;
  cancel(message: string): void;
}

export type AntigravityRuntimeFactory = (
  candidate: AntigravityRuntimeCandidate,
  signal: AbortSignal,
  own: (runtime: AntigravityManagedRuntime) => void,
) => Promise<AntigravityManagedRuntime>;

export interface AntigravityRuntimeLease {
  readonly runtime: AntigravityManagedRuntime;
  release(): boolean;
}

export interface AntigravityConfigOption {
  id: string;
  currentValue: string;
  options: Array<{ value: string; name: string }>;
}

export interface AntigravityConfigSession {
  readonly sessionId: string;
  configOptions: AntigravityConfigOption[];
  readonly defaults: Readonly<Record<string, string>>;
  effortDefaults?: Record<string, string>;
  request(method: string, params: AntigravityRecord): Promise<unknown>;
  close(): Promise<void>;
}

export interface AntigravityUsageCounters {
  inputTokens: number;
  outputTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
  thoughtTokens: number;
  totalTokens: number;
}
