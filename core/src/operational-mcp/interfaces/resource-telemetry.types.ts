export type ResourceSample = {
  id: string;
  sampledAt: Date;
  service: string;
  instanceId: string;
  startedAt: Date;
  serviceVersion: string | null;
  cpuUserMicros: bigint;
  cpuSystemMicros: bigint;
  elapsedMicros: bigint;
  rssBytes: bigint;
  heapUsedBytes: bigint;
  heapTotalBytes: bigint;
};

export type ResourceSampleFilter = { from: Date; to: Date; service?: string; limit: number };
