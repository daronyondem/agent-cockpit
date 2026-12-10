import type { AntigravityConfigOption, AntigravityConfigSession, EffortLevel, ModelOption } from '../../types';
import { antigravityRecord } from './antigravityProtocol';
import { antigravityImageVerified } from './antigravityAttachments';
import { AntigravityReadinessError } from './antigravityReadinessError';
import { antigravityReadinessError } from './antigravityErrors';

const EFFORTS = new Set<EffortLevel>(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);

/** Native catalog validation fails rather than repairing ambiguous selections. */
export function antigravityConfigOptions(value: unknown): AntigravityConfigOption[] {
  if (!Array.isArray(value)) throw new AntigravityReadinessError('configuration-unavailable', 'Antigravity configuration catalog is unavailable');
  const ids = new Set<string>();
  return value.map(value => {
    const row = antigravityRecord(value);
    if (typeof row.id !== 'string' || !row.id || ids.has(row.id) || row.type !== 'select'
      || typeof row.currentValue !== 'string' || !Array.isArray(row.options) || !row.options.length) {
      throw new AntigravityReadinessError('configuration-unavailable', 'Antigravity configuration catalog is invalid');
    }
    ids.add(row.id);
    const choices = new Set<string>();
    const options = row.options.map(value => {
      const item = antigravityRecord(value);
      if (typeof item.value !== 'string' || !item.value || choices.has(item.value) || typeof item.name !== 'string' || !item.name) {
        throw new AntigravityReadinessError('configuration-unavailable', 'Antigravity configuration choice is invalid');
      }
      choices.add(item.value);
      return { value: item.value, name: item.name };
    });
    if (!choices.has(row.currentValue)) throw new AntigravityReadinessError('configuration-unavailable', 'Antigravity configuration current selection is unavailable');
    return { id: row.id, currentValue: row.currentValue, options };
  });
}

export function antigravityModels(
  options: AntigravityConfigOption[],
  nativeImage = false,
  defaultModel?: string,
  version?: string,
): ModelOption[] {
  const model = options.find(option => option.id === 'model');
  if (!model) throw new AntigravityReadinessError('configuration-unavailable', 'Antigravity model catalog is unavailable');
  const effort = options.find(option => option.id === 'thought_level');
  const supported = (effort?.options || []).map(option => option.value).filter((value): value is EffortLevel => EFFORTS.has(value as EffortLevel));
  return model.options.map(option => ({ id: option.value, label: option.name, family: 'antigravity',
    default: option.value === (defaultModel ?? model.currentValue),
    // The effort catalog belongs only to the model selected in this session.
    ...(option.value === model.currentValue && supported.length ? { supportedEffortLevels: supported } : {}),
    capabilities: { input: { text: true, ...(nativeImage && antigravityImageVerified(option.value, version) ? { image: true } : {}) }, output: { text: true } },
  }));
}

/** Omitted values restore captured native session defaults, never invented auto. */
export async function configureAntigravity(session: AntigravityConfigSession,
  selection: { model?: string; effort?: EffortLevel }): Promise<string> {
  let mutated = false;
  const targetModel = selection.model ?? session.defaults.model;
  session.effortDefaults = Object.assign(Object.create(null) as Record<string, string>, session.effortDefaults);
  if (session.defaults.model && session.defaults.thought_level) {
    session.effortDefaults[session.defaults.model] ||= session.defaults.thought_level;
  }
  const set = async (id: string, selected?: string) => {
    const value = selected;
    const option = session.configOptions.find(option => option.id === id);
    if (value === undefined && !option) return;
    if (!value || !option?.options.some(choice => choice.value === value)) throw new Error('Antigravity selection is unavailable in this session');
    if (option.currentValue === value) return;
    mutated = true;
    const result = antigravityRecord(await session.request('session/set_config_option', { sessionId: session.sessionId, configId: id, value }));
    const options = antigravityConfigOptions(result.configOptions);
    if (options.find(option => option.id === id)?.currentValue !== value
      || options.find(option => option.id === 'model')?.currentValue !== targetModel) {
      throw new Error('Antigravity selection was not confirmed');
    }
    session.configOptions = options;
  };
  try {
    await set('model', targetModel);
    const nativeEffort = session.configOptions.find(option => option.id === 'thought_level')?.currentValue;
    if (targetModel && nativeEffort) session.effortDefaults[targetModel] ??= nativeEffort;
    await set('thought_level', selection.effort ?? (targetModel ? session.effortDefaults[targetModel] : undefined));
    const model = session.configOptions.find(option => option.id === 'model')?.currentValue;
    if (!model || model !== targetModel) throw new Error('Antigravity model selection is unavailable');
    return model;
  } catch (error) {
    if (!mutated) throw error;
    session.configOptions = [];
    try { await session.close(); }
    catch { throw new Error('Antigravity configuration cleanup failed'); }
    throw antigravityReadinessError(error, 'Antigravity session configuration failed');
  }
}
