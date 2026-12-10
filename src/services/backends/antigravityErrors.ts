import type { ErrorEvent } from '../../types';
import { AntigravityRpcError } from './antigravityProtocol';
import { AntigravityReadinessError } from './antigravityReadinessError';

export function antigravityReadinessError(error: unknown, message: string): AntigravityReadinessError {
  if (error instanceof AntigravityReadinessError) return new AntigravityReadinessError(error.reason, message);
  if (error instanceof AntigravityRpcError && error.code === -32000 && error.message === 'Authentication required') {
    return new AntigravityReadinessError('authentication-required', 'Antigravity requires existing terminal authentication.');
  }
  return new AntigravityReadinessError('request-failed', message);
}

/** Native RPC text/data are private; only exact known signatures are classified. */
export function antigravityRuntimeError(error: unknown): ErrorEvent {
  if (error instanceof AntigravityReadinessError && error.reason === 'authentication-required'
    || error instanceof AntigravityRpcError && error.code === -32000 && error.message === 'Authentication required') {
    return { type: 'error', error: 'Antigravity requires native authentication for this session.', source: 'backend' };
  }
  if (error instanceof AntigravityRpcError) return { type: 'error', error: 'Antigravity rejected the native request.', source: 'backend' };
  return { type: 'error', error: 'Antigravity runtime stopped unexpectedly.', source: 'transport' };
}
