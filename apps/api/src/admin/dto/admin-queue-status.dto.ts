export class ActiveJobDto {
  id: string;
  queueName: string;
  source: string;
  phase: string | null;
  status: string;
  marketplaceAccountId: string | null;
  userId: string | null;
  attemptsMade: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  delayMs: number;
  failedReason: string | null;
  parentContext: string | null;
  correlationKey: string;
  data: Record<string, unknown>;
  timestamp: number;
  processedOn: number | null;
}

export class DelayedJobDto {
  id: string;
  queueName: string;
  source: string;
  phase: string | null;
  status: string;
  marketplaceAccountId: string | null;
  userId: string | null;
  attemptsMade: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  delayMs: number;
  failedReason: string | null;
  parentContext: string | null;
  correlationKey: string;
  data: Record<string, unknown>;
  timestamp: number;
  delay: number;
  runAt: number; // timestamp absoluto de quando vai rodar
}

export class QueueCountsDto {
  name: string;
  active: number;
  waiting: number;
  delayed: number;
  failed: number;
  completed: number;
  completedRetained: number;
  processedLast24h: number | null;
  activeJobs: ActiveJobDto[];
  delayedJobs: DelayedJobDto[];
}

export class FailedJobDto {
  id: string;
  queue: string;
  source: string;
  phase: string | null;
  status: string;
  marketplaceAccountId: string | null;
  userId: string | null;
  failedReason: string;
  parentContext: string | null;
  correlationKey: string;
  stacktrace: string[];
  data: Record<string, unknown>;
  timestamp: number;
  attemptsMade: number;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  delayMs: number;
}

export class AdminQueuesDto {
  queues: QueueCountsDto[];
  recentFailedJobs: FailedJobDto[];
}

export class AdminFailedJobsDto {
  jobs: FailedJobDto[];
  total: number;
  page: number;
  pageSize: number;
}
