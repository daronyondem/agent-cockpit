import type { CortexCodeProfileConfig } from '../types';
import { asRecord, contractError } from './validation';

export const ANTIGRAVITY_UNAVAILABLE_REASON = 'CLI profile harness is unavailable: Google Antigravity native compatibility and authentication eligibility remain unverified.';

/** Implementation status only; this does not check installation or authentication. */
export function isCliProfileRuntimeImplemented(_profile: { harness?: string }): boolean {
  return true;
}

/** Automatic defaults exclude opt-in local chat even when its runtime exists. */
export function isCliProfileAutomaticDefaultEligible(profile: { harness?: string }): boolean {
  return isCliProfileRuntimeImplemented(profile) && profile.harness !== 'antigravity';
}

/** Configuration only; installation and authentication require separate checks. */
export function hasRequiredCliProfileConfig(profile: {
  harness?: string; cortexCode?: unknown; authMode?: string; configDir?: string; env?: Record<string, string>;
}): boolean {
  if (profile.harness === 'antigravity') {
    return (profile.authMode === 'account' || profile.authMode === 'server-configured')
      && !profile.configDir
      && !Object.keys(profile.env || {}).some(key => /^(HOME$|GEMINI_|AGY_HOME$|AGY_CLI_|AUTO_UPDATER_TEST_MODE$)/i.test(key));
  }
  if (profile.harness !== 'cortex-code') return true;
  try { parseCortexCodeProfileConfig(profile.cortexCode); return true; }
  catch { return false; }
}

/** Shared request/persistence validation; error messages never include field values. */
export function parseCortexCodeProfileConfig(value: unknown): CortexCodeProfileConfig {
  const config = asRecord(value, 'cortexCode must be an object with a connection name');
  if (Object.keys(config).some(key => key !== 'connection')) {
    contractError('cortexCode accepts only a connection name');
  }
  if (typeof config.connection !== 'string' || !config.connection.trim()
    || /\p{Cc}/u.test(config.connection)) {
    contractError('cortexCode.connection must be a nonempty name without control characters');
  }
  return { connection: config.connection };
}
