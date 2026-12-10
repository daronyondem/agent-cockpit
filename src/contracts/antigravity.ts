/** Readiness describes evidence from one owned check, not configuration or discovery. */
export type AntigravityReadinessReason = 'verified' | 'executable-missing' | 'runtime-unsupported' | 'profile-unsupported'
  | 'helper-unavailable' | 'authentication-required' | 'configuration-unavailable' | 'request-failed' | 'verification-failed' | 'cancelled' | 'cleanup-failed';

export interface AntigravityReadiness {
  reason: AntigravityReadinessReason;
}
