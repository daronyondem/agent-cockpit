import path from 'path';
import type { AntigravityConfigOption, AntigravityConfigSession, EffortLevel, McpServerConfig } from '../../types';
import type { AntigravityAcpClient } from './antigravityProtocol';
import { antigravityRecord, isValidAntigravityVersion } from './antigravityProtocol';
import { antigravityConfigOptions, antigravityModels, configureAntigravity } from './antigravityModels';
import { antigravityMcpServers } from './antigravityMcp';
import { antigravityReadinessError } from './antigravityErrors';
import { AntigravityReadinessError } from './antigravityReadinessError';

const METADATA = new Set(['available_commands_update', 'config_option_update', 'usage_update', 'session_info_update', 'current_mode_update']);
const validId = (value: unknown): value is string => typeof value === 'string' && value.length > 0
  && value.length <= 500 && !/[\x00-\x1f\x7f]/.test(value);

function validateAntigravitySessionCatalog(value: unknown): AntigravityConfigOption[] {
  const config = antigravityConfigOptions(value);
  antigravityModels(config);
  const mode = config.find(option => option.id === 'mode');
  if (!mode || !mode.options.some(option => option.value === 'default')) {
    throw new AntigravityReadinessError('configuration-unavailable', 'Antigravity session configuration drifted');
  }
  return config;
}

export function validateAntigravitySessionConfig(value: unknown, expected?: readonly AntigravityConfigOption[]): AntigravityConfigOption[] {
  const config = validateAntigravitySessionCatalog(value);
  if (config.find(option => option.id === 'mode')?.currentValue !== 'default'
    || expected && (config.length !== expected.length || expected.some(option =>
      config.find(item => item.id === option.id)?.currentValue !== option.currentValue))) {
    throw new AntigravityReadinessError('configuration-unavailable', 'Antigravity session configuration drifted');
  }
  return config;
}

/** Retain through async config work; transfer synchronously to the turn observer. */
export function guardAntigravitySessionPreparation(client: AntigravityAcpClient, sessionId: string,
  expected: () => readonly AntigravityConfigOption[] | undefined = () => undefined): () => void {
  let count = 0;
  return client.subscribe((message, reply) => {
    const update = antigravityRecord(message.params?.update);
    if (++count > 1000 || reply || message.method !== 'session/update' || message.params?.sessionId !== sessionId
      || !METADATA.has(String(update.sessionUpdate))) throw new Error('Unexpected Antigravity session preparation activity');
    if (update.sessionUpdate === 'current_mode_update' && expected() && update.currentModeId !== 'default') {
      throw new Error('Unexpected Antigravity session preparation activity');
    }
    if (update.sessionUpdate === 'config_option_update') validateAntigravitySessionConfig(update.configOptions, expected());
  });
}

/** Intentional mutation can change selections; seal its response before later metadata. */
export async function configureAntigravitySession(client: AntigravityAcpClient, session: AntigravityConfigSession,
  selection: { model?: string; effort?: EffortLevel },
  onExpected?: (expected: readonly AntigravityConfigOption[] | undefined) => void): Promise<string> {
  let confirmed: readonly AntigravityConfigOption[] | undefined = session.configOptions;
  onExpected?.(confirmed);
  const remove = guardAntigravitySessionPreparation(client, session.sessionId, () => confirmed);
  const scoped: AntigravityConfigSession = { ...session, request: (method, params) => {
    confirmed = undefined;
    onExpected?.(confirmed);
    return client.request(method, params, 45_000, value => {
      confirmed = validateAntigravitySessionConfig(antigravityRecord(value).configOptions);
      onExpected?.(confirmed);
    });
  } };
  try {
    const model = await configureAntigravity(scoped, selection);
    if (client.isClosed) throw new Error('Antigravity configuration was interrupted');
    return model;
  } catch (error) {
    try { await client.close(); }
    catch { throw new Error('Antigravity configuration cleanup failed'); }
    throw antigravityReadinessError(error, 'Antigravity session configuration failed');
  } finally {
    session.configOptions = scoped.configOptions;
    session.effortDefaults = scoped.effortDefaults;
    onExpected?.(session.configOptions);
    remove();
  }
}

/** New/resume without history replay or missing-session recovery; normalizes mode to default and keeps client MCP tools eager. */
export async function openAntigravitySession(client: AntigravityAcpClient,
  options: { version: string; cwd: string; savedSessionId?: string; mcpServers?: readonly McpServerConfig[];
    instructionAppend?: string; onConfirmed?: (session: AntigravityConfigSession) => void }): Promise<AntigravityConfigSession> {
  if (!isValidAntigravityVersion(options.version) || !path.isAbsolute(options.cwd)
    || options.savedSessionId !== undefined && !validId(options.savedSessionId)) {
    throw new Error('Antigravity session continuity options are unavailable');
  }
  if (options.instructionAppend !== undefined && (typeof options.instructionAppend !== 'string'
    || options.instructionAppend.includes('\0') || Buffer.byteLength(options.instructionAppend) > 64 * 1024)) {
    throw new Error('Antigravity session instructions are invalid');
  }
  const mcpServers = antigravityMcpServers(options.mcpServers);
  const antigravityMeta: Record<string, unknown> = {
    ...(options.instructionAppend !== undefined ? { systemPrompt: { append: options.instructionAppend } } : {}),
    ...(mcpServers.length ? { eagerMcpServers: mcpServers.map(server => server.name), forceAllToolsEager: true } : {}),
  };
  let sessionId = options.savedSessionId;
  let count = 0;
  let confirmed: AntigravityConfigOption[] | undefined;
  let pendingInitial: { sessionId: string; defaults: Readonly<Record<string, string>> } | undefined;
  const remove = client.subscribe((message, reply) => {
    if (++count > 1000 || reply || message.method !== 'session/update' || !validId(message.params?.sessionId)
      || sessionId !== undefined && message.params?.sessionId !== sessionId
      || !METADATA.has(String(antigravityRecord(message.params?.update).sessionUpdate))) {
      throw new Error('Unexpected Antigravity session preparation activity');
    }
    sessionId ??= message.params.sessionId;
    const update = antigravityRecord(message.params.update);
    if (update.sessionUpdate === 'current_mode_update' && confirmed && update.currentModeId !== 'default') {
      throw new Error('Unexpected Antigravity session preparation activity');
    }
    if (update.sessionUpdate === 'config_option_update') {
      if (confirmed) validateAntigravitySessionConfig(update.configOptions, confirmed);
      else validateAntigravitySessionCatalog(update.configOptions);
    }
  });
  try {
    let session: AntigravityConfigSession | undefined;
    const accept = (value: unknown) => {
      const result = antigravityRecord(value);
      if (!validId(result.sessionId) || sessionId !== undefined && result.sessionId !== sessionId) {
        throw new Error('Antigravity session identity was not confirmed');
      }
      sessionId = result.sessionId;
      const catalog = validateAntigravitySessionCatalog(result.configOptions);
      const defaults = Object.freeze(Object.fromEntries(catalog.map(option => [option.id, option.currentValue])));
      if (catalog.find(option => option.id === 'mode')?.currentValue === 'default') {
        const configOptions = validateAntigravitySessionConfig(result.configOptions);
        confirmed = configOptions;
        session = { sessionId, configOptions, defaults,
          request: (method, params) => client.request(method, params), close: () => client.close() };
        options.onConfirmed?.(session);
      } else {
        pendingInitial = { sessionId, defaults };
      }
    };
    const result = await client.request(options.savedSessionId === undefined ? 'session/new' : 'session/resume', {
      cwd: options.cwd, mcpServers, ...(options.savedSessionId !== undefined ? { sessionId: options.savedSessionId } : {}),
      ...(Object.keys(antigravityMeta).length ? { _meta: { antigravity: antigravityMeta } } : {}),
    }, 45_000, accept);
    if (!session && !pendingInitial) accept(result);
    if (!session && pendingInitial) {
      const target = pendingInitial;
      const confirmMode = (modeResult: unknown) => {
        const configOptions = validateAntigravitySessionConfig(antigravityRecord(modeResult).configOptions);
        confirmed = configOptions;
        session = { sessionId: target.sessionId, configOptions,
          defaults: Object.freeze({ ...target.defaults, mode: 'default' }),
          request: (method, params) => client.request(method, params), close: () => client.close() };
        options.onConfirmed?.(session);
      };
      const modeResult = await client.request('session/set_config_option', {
        sessionId: target.sessionId, configId: 'mode', value: 'default',
      }, 45_000, confirmMode);
      if (!session) confirmMode(modeResult);
    }
    if (client.isClosed) throw new Error('Antigravity session preparation was interrupted');
    if (!session) throw new Error('Antigravity session confirmation is unavailable');
    return session;
  } catch (error) {
    try { await client.close(); }
    catch { throw new Error('Antigravity session preparation cleanup failed'); }
    throw antigravityReadinessError(error, 'Antigravity session preparation failed');
  } finally { remove(); }
}
