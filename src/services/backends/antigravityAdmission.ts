import { BackendCleanupError } from './base';

/** Shared failed-drain authority for one application backend and its login checks. */
export class AntigravityAdmission {
  private failed = false;
  get isFailed(): boolean { return this.failed; }
  assert(): void {
    if (this.failed) {
      throw new BackendCleanupError('Antigravity native cleanup failed; runtime admission is closed until server restart');
    }
  }
  fail(): void { this.failed = true; }
}
