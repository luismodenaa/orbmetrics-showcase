/**
 * Bounds concurrent executions per credential and per process. A slot is released
 * only when the underlying work settles, never when a caller merely times out.
 */
export class ConcurrencyGate {
  private total = 0;
  private readonly perKey = new Map<string, number>();

  constructor(
    private readonly perKeyLimit: number,
    private readonly totalLimit: number,
  ) {}

  /** Returns a release function, or null when no slot is available. */
  acquire(key: string): (() => void) | null {
    const current = this.perKey.get(key) ?? 0;
    if (current >= this.perKeyLimit || this.total >= this.totalLimit) {
      return null;
    }
    this.perKey.set(key, current + 1);
    this.total += 1;
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      this.total -= 1;
      const remaining = (this.perKey.get(key) ?? 1) - 1;
      if (remaining <= 0) {
        this.perKey.delete(key);
      } else {
        this.perKey.set(key, remaining);
      }
    };
  }
}
