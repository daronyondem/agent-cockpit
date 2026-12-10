import path from 'path';
import type { CliProfile } from '../types';
import { resolveAntigravityChatRuntime } from './backends/antigravityRuntime';
import { resolveAntigravityNativeHelper } from './backends/antigravityNativeHelper';
import { AntigravityReadinessError } from './backends/antigravityReadinessError';

export const ANTIGRAVITY_MIGRATION_WARNING = 'Google Antigravity executables, shared terminal keyring credentials and native session storage outside the data root are not included. Install the standalone Antigravity CLI on macOS arm64, authenticate in your terminal, and run Check login in CLI Profiles to verify fresh inference access.';

const ANTIGRAVITY_RUNTIME_SEGMENT = /^(?:agent-cockpit-antigravity-check-|cockpit-antigravity-(?:native|saved|fork-boundary|update|update-lifecycle)-|ag-(?:artifacts|chat|context|imagegen|images|install|kb|macos|mcp-app|mcp-gov|media|processors|restricted|routine|ui|updates)-|agy-(?:compat|packaging)-)[a-zA-Z0-9]{6}$/;

/** Reserved native mkdtemp folders, including when TMPDIR is inside the data root. */
export function isAntigravityMigrationRuntimePath(relativePath: string): boolean {
  return relativePath.split('/').some(part => ANTIGRAVITY_RUNTIME_SEGMENT.test(part));
}

/** Passive destination checks: never execute an imported command or start login/inference. */
export async function checkAntigravityMigrationProfile(
  profile: CliProfile,
  dataRoot: string,
  appRoot = path.resolve(__dirname, '../..'),
): Promise<{ status: 'warning'; message: string; detail?: string }> {
  const label = `${profile.name || profile.id} (antigravity)`;
  const warning = (message: string, detail?: string) => ({
    status: 'warning' as const,
    message: `${label}: ${message} Authentication has not been checked; run Check login in CLI Profiles on this machine.`,
    ...(detail ? { detail } : {}),
  });

  try {
    await resolveAntigravityChatRuntime({ profile, cwd: dataRoot, workspaceId: 'migration-check' });
  } catch (error) {
    const reason = error instanceof AntigravityReadinessError ? error.reason : undefined;
    if (reason === 'profile-unsupported') {
      return warning(
        'Google Antigravity requires shared terminal authentication without a separate configDir or authentication/home environment overrides; separate directories do not isolate OS keyring credentials.',
        profile.configDir || undefined,
      );
    }
    if (reason === 'executable-missing') {
      return warning('Google Antigravity executable was not found on this machine; install the standalone CLI or update the profile command.');
    }
    return warning('Google Antigravity executable or host platform is unsupported; local chat requires a standalone macOS arm64 binary.');
  }

  try {
    await resolveAntigravityNativeHelper(appRoot);
  } catch {
    return warning('Google Antigravity packaged process helper is unavailable or unverified in this application build; repair the installation before running local chat.');
  }

  return warning('The standalone Antigravity executable and packaged process helper are present. Shared terminal credentials and native session history are machine-dependent.');
}
