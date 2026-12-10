import type { ClaudeCodeMode, EffortLevel, ServiceTier } from '../../types';
import { cliHarnessForBackend, cliProfileIdForBackend } from '../cliProfiles';
import { CONTRACT_EFFORT_LEVELS } from '../../contracts/conversations';

export interface ConversationPolicyModelMetadata {
  id: string;
  supportedEffortLevels?: EffortLevel[];
}

export function effectiveEffort(
  model: string | undefined,
  requested: EffortLevel | undefined,
  modelOption: ConversationPolicyModelMetadata | undefined,
  backend?: string,
): EffortLevel | undefined {
  if (!requested || !model) return undefined;
  // CoCo's catalog is profile-local; its native configuration validates effort.
  if (backend === 'cortex-code' || backend === 'antigravity') return CONTRACT_EFFORT_LEVELS.includes(requested) ? requested : undefined;
  const supported = modelOption?.supportedEffortLevels;
  if (!supported || supported.length === 0) return undefined;
  if (supported.includes(requested)) return requested;
  if (supported.includes('high')) return 'high';
  return supported[0];
}

export function effectiveServiceTier(backend: string, requested: ServiceTier | undefined): ServiceTier | undefined {
  if (backend !== 'codex') return undefined;
  return requested === 'fast' ? 'fast' : undefined;
}

export function effectiveClaudeCodeMode(
  backend: string,
  model: string | undefined,
  requested: ClaudeCodeMode | undefined,
  modelOption: ConversationPolicyModelMetadata | undefined,
): ClaudeCodeMode | undefined {
  if (requested !== 'ultracode' || !model) return undefined;
  if (cliHarnessForBackend(backend) !== 'claude-code') return undefined;
  return modelOption?.supportedEffortLevels?.includes('xhigh') ? 'ultracode' : undefined;
}

/**
 * Model IDs belong to the catalog of the CLI profile and harness that offered
 * them. A selection survives only when both stay the same; the Claude Code
 * standard/interactive protocols share one harness catalog, and a missing
 * profile ID means the backend's server-configured profile.
 */
export function modelSelectionCarriesOver(
  previous: { backend?: string; cliProfileId?: string },
  next: { backend: string; cliProfileId?: string },
): boolean {
  const profile = (side: { backend?: string; cliProfileId?: string }) => side.cliProfileId || cliProfileIdForBackend(side.backend);
  const catalog = (backend: string | undefined) => cliHarnessForBackend(backend) || backend;
  return profile(previous) === profile(next) && catalog(previous.backend) === catalog(next.backend);
}

export function titleFallbackFromMessage(userMessage: string): string {
  return userMessage.substring(0, 80).replace(/\n/g, ' ').trim() || 'New Chat';
}

export function hardCutTitle(title: string, maxWords = 8): string {
  const words = title.trim().split(/\s+/);
  if (words.length <= maxWords) return title;
  return words.slice(0, maxWords).join(' ');
}
