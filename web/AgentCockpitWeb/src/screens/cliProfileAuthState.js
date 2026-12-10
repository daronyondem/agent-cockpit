export function cliProfileAuthStateLabel(state){
  if (!state) return 'not checked';
  if (state.message) return state.message;
  if (state.error) return 'error';
  if (state.kind === 'check' && state.result) {
    const result = state.result;
    if (result.status === 'not-authenticated') {
      return (result.harness !== 'antigravity' && !result.antigravity) || (result.authenticated === false && result.antigravity?.reason === 'authentication-required')
        ? 'not authenticated' : 'authentication unknown';
    }
    if (result.status && result.status !== 'ok') return result.status;
    if (result.authenticated === true && result.modelsAvailable === false) return 'authenticated · catalog unavailable';
    if (result.authenticated === true) return 'authenticated';
    if (result.antigravity) return 'authentication unknown';
    return result.status || 'checked';
  }
  if (state.job) return state.job.status;
  return state.status || 'unknown';
}
