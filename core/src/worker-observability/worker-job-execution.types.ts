import { Marketplace, Prisma } from "@prisma/client";

export type StartWorkerJobExecutionInput = {
  queueName: string;
  jobId: string;
  jobName: string;
  attempt: number;
  marketplaceAccountId?: string | null;
  marketplace?: Marketplace | null;
  source?: string | null;
  phase?: string | null;
  workerInstanceId?: string | null;
  serviceVersion?: string | null;
  traceId?: string | null;
  spanId?: string | null;
  metadata?: Prisma.InputJsonValue;
  startedAt: Date;
  expiresAt: Date;
};

export type FinishWorkerJobExecutionInput = StartWorkerJobExecutionInput & {
  status: "completed" | "failed" | "stalled";
  finishedAt: Date;
  durationMs: number;
  errorType?: string | null;
  errorMessage?: string | null;
  errorStack?: string | null;
};

export type WorkerJobExecutionAdminFilters = {
  queueName?: string;
  jobId?: string;
  jobName?: string;
  marketplaceAccountId?: string;
  status?: string;
  source?: string;
  phase?: string;
  from?: Date;
  to?: Date;
};
