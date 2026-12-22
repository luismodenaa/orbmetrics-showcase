import { FailClosedAudit } from "./fail-closed-audit";

const WINDOW_MS = 60_000;

/**
 * Unauthenticated denials never touch the authenticated budget and write at
 * most one journal record per fixed window. `resultCount` on that record
 * carries the previous window's suppressed denial count.
 */
export class DeniedAuditLimiter {
  private windowStart: number;
  private seen = 0;
  private suppressed = 0;

  constructor(
    private readonly audit: FailClosedAudit,
    private readonly clock: () => number,
  ) {
    this.windowStart = clock();
  }

  record(): void {
    const now = this.clock();
    if (now - this.windowStart >= WINDOW_MS) {
      this.suppressed = Math.max(0, this.seen - 1);
      this.windowStart = now;
      this.seen = 0;
    }
    if (++this.seen !== 1) {
      return;
    }
    try {
      this.audit.record({
        observedAt: new Date(now).toISOString(),
        credentialId: null,
        tool: null,
        durationMs: 0,
        outcome: "DENIED",
        resultCount: this.suppressed,
      });
    } catch {
      // No sensitive logging fallback.
    }
  }
}
