export const PERFORMANCE_SERVICE = Symbol("PerformanceService");

export interface IPerformanceService {
  databaseHealth(input: unknown, now?: Date): Promise<Record<string, unknown>>;
}
