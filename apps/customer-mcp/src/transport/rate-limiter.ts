const WINDOW_MS = 60_000;
const DEFAULT_MAX_KEYS = 10_000;

/**
 * Fixed-window counters keyed by verified identifiers (never by a bearer token).
 * Live counters are never cleared in bulk: when the table is full, only expired
 * windows are pruned, and a new key is refused (fail closed) if none can be freed.
 */
export class FixedWindowRateLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly limit: number,
    private readonly clock: () => number,
    private readonly maxKeys: number = DEFAULT_MAX_KEYS,
  ) {}

  /** Counts one hit; returns true when `key` is still within its limit. */
  allow(key: string): boolean {
    const now = this.clock();
    const current = this.windows.get(key);
    if (current && now - current.start < WINDOW_MS) {
      current.count += 1;
      return current.count <= this.limit;
    }
    if (!current && !this.hasRoom(now)) {
      return false;
    }
    this.windows.set(key, { start: now, count: 1 });
    return true;
  }

  /** Read-only check: true when `key` is over its limit, or unknown while the table is saturated. */
  isLimited(key: string): boolean {
    const now = this.clock();
    const current = this.windows.get(key);
    if (current && now - current.start < WINDOW_MS) {
      return current.count >= this.limit;
    }
    return !current && !this.hasRoom(now);
  }

  get size(): number {
    return this.windows.size;
  }

  private hasRoom(now: number): boolean {
    if (this.windows.size < this.maxKeys) {
      return true;
    }
    for (const [key, window] of this.windows) {
      if (now - window.start >= WINDOW_MS) {
        this.windows.delete(key);
      }
    }
    return this.windows.size < this.maxKeys;
  }
}
