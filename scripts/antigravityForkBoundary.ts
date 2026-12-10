/** Deprecated Seatbelt research only, not a supported production runtime. */
export function antigravityNoForkSandbox(base = '(version 1) (allow default)'): string {
  return `${base}\n(deny process-fork)`;
}

export function validateAntigravityNoForkProbe(env: NodeJS.ProcessEnv): boolean {
  if (env.ANTIGRAVITY_NO_FORK_PROBE !== '1') return false;
  if (env.ANTIGRAVITY_INFERENCE_PROBE !== '1' || Object.keys(env).some(key => key.startsWith('ANTIGRAVITY_')
    && key.endsWith('_PROBE') && env[key] === '1'
    && !['ANTIGRAVITY_NO_FORK_PROBE', 'ANTIGRAVITY_INFERENCE_PROBE', 'ANTIGRAVITY_SAVED_AUTH_PROBE'].includes(key))) {
    throw new Error('No-fork saved-auth research requires only the fresh inference scope');
  }
  return true;
}
