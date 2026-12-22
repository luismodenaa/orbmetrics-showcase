export interface ReservedRateLimitSlot {
  key: string;
  intervalMs: number;
}

export class RecordingRateLimitCache {
  readonly reservations: ReservedRateLimitSlot[] = [];

  async reserveRateLimitSlot(key: string, intervalMs: number): Promise<number> {
    this.reservations.push({ key, intervalMs });
    return 0;
  }
}
