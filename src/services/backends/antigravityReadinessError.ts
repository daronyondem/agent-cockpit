import type { AntigravityReadinessReason } from '../../contracts/antigravity';

/** Only fixed local text/reasons may cross readiness boundaries. Never retain native data. */
export class AntigravityReadinessError extends Error {
  constructor(readonly reason: Exclude<AntigravityReadinessReason, 'verified'>, message: string) { super(message); }
}
