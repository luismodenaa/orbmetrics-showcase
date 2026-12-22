export type CpuUsageMicros = { user: number; system: number };
export type ProcessMemoryBytes = { rss: number; heapUsed: number; heapTotal: number };
export interface IResourceMetricsProvider {
  cpuUsage(): CpuUsageMicros;
  memoryUsage(): ProcessMemoryBytes;
  monotonicNanoseconds(): bigint;
  now(): Date;
  instanceId(): string;
  serviceVersion(): string | null;
}
export const RESOURCE_METRICS_PROVIDER = Symbol("RESOURCE_METRICS_PROVIDER");
