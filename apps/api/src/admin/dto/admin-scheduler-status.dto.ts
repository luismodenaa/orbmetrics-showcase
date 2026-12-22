export interface AdminSchedulerExecutionDto {
  id: string;
  schedulerName: string;
  status: string;
  jobId: string | null;
  attempt: number | null;
  jobsEnqueued: number;
  message: string | null;
  workerInstanceId: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  durationMs: number | null;
  metadata: unknown;
}

export interface AdminSchedulerStatusRowDto {
  schedulerName: string;
  schedulerIds: string[];
  patterns: string[];
  enabled: boolean;
  description: string;
  owner: string;
  criticality: string;
  expectedIntervalSeconds: number;
  healthGraceSeconds: number;
  executionMode: "bullmq" | "cron";
  nextRunAt: Date | null;
  isRunning: boolean;
  healthStatus: "healthy" | "degraded" | "critical" | "unknown";
  lateByMs: number | null;
  last24h: {
    total: number;
    completed: number;
    skipped: number;
    failed: number;
    running: number;
    jobsEnqueued: number;
  };
  latestExecution: AdminSchedulerExecutionDto | null;
}

export interface AdminSchedulersDto {
  queue: {
    active: number;
    waiting: number;
    delayed: number;
    failed: number;
    completed: number;
  };
  schedulers: AdminSchedulerStatusRowDto[];
  recentExecutions: AdminSchedulerExecutionDto[];
}

export interface SchedulerConfigDto {
  schedulerName: string;
  patterns: string[];
  enabled: boolean;
  updatedAt: Date;
}
