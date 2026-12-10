import { hasRequiredCliProfileConfig, isCliProfileRuntimeImplemented } from '../../../../src/contracts/cliProfiles';

interface ResetProfile { id: string; name?: string; harness?: string; disabled?: boolean; cortexCode?: unknown; authMode?: string; configDir?: string; env?: Record<string, string> }

export function runnableResetProfiles<T extends ResetProfile>(profiles: T[]): T[] {
  return profiles.filter(profile => !profile.disabled && hasRequiredCliProfileConfig(profile) && isCliProfileRuntimeImplemented(profile));
}

/** An existing unavailable identity needs an explicit choice, never missing-profile fallback. */
export function storedResetProfileUnavailable(profiles: ResetProfile[], conversation: { cliProfileId?: string; backend?: string }): boolean {
  const stored = profiles.find(profile => profile.id === conversation.cliProfileId);
  if (stored?.harness === 'antigravity' || conversation.backend === 'antigravity') {
    return !stored || Boolean(stored.disabled) || !hasRequiredCliProfileConfig(stored);
  }
  return !isCliProfileRuntimeImplemented(stored || { harness: conversation.backend });
}

export async function chooseUnavailableResetProfile<T extends ResetProfile>(
  profiles: T[], choose: (choices: Array<{ id: string; label: string }>) => Promise<string | null>,
): Promise<T | null> {
  const runnable = runnableResetProfiles(profiles);
  if (!runnable.length) return null;
  const selected = await choose(runnable.map(profile => ({ id: profile.id, label: profile.name || profile.id })));
  return runnable.find(profile => profile.id === selected) || null;
}
