const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 60;
const MAX_ACTIVE_REQUESTS = 2;
const MAX_QUERIES_IN_FLIGHT = 2;

/** One process-wide gate shared by every stateless MCP request. */
export class AdmissionGate {
  private windowStart: number;
  private admitted = 0;
  private activeRequests = 0;
  private queriesInFlight = 0;

  constructor(private readonly clock: () => number) {
    this.windowStart = clock();
  }

  /** Fixed-window budget for authenticated requests; returns false once exhausted. */
  consumeRateBudget(): boolean {
    if (this.clock() - this.windowStart >= RATE_WINDOW_MS) {
      this.windowStart = this.clock();
      this.admitted = 0;
    }
    return ++this.admitted <= RATE_LIMIT;
  }

  hasCapacity(): boolean {
    return (
      this.activeRequests < MAX_ACTIVE_REQUESTS && this.queriesInFlight < MAX_QUERIES_IN_FLIGHT
    );
  }

  /**
   * Holds a request slot, including requests whose body has not arrived yet.
   * The returned release runs once; `onRelease` runs only on that first call.
   */
  acquireRequestSlot(onRelease: () => void): () => void {
    this.activeRequests++;
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      this.activeRequests--;
      onRelease();
    };
  }

  /**
   * Holds a query slot until the underlying work settles, even when the caller
   * already received a protocol timeout.
   */
  trackQuery<T>(work: () => Promise<T>): Promise<T> {
    this.queriesInFlight++;
    return Promise.resolve()
      .then(work)
      .finally(() => {
        this.queriesInFlight--;
      });
  }
}
