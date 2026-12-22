-- Expand phase: existing rows remain nullable and are backfilled online by the
-- retention backfill scheduler. The database default keeps old writers
-- compatible throughout a blue/green rollout.
ALTER TABLE "SyncEvent"
ADD COLUMN "expiresAt" TIMESTAMP(3);

ALTER TABLE "SyncEvent"
ALTER COLUMN "expiresAt" SET DEFAULT (CURRENT_TIMESTAMP + INTERVAL '90 days');

ALTER TABLE "SchedulerExecution"
ADD COLUMN "expiresAt" TIMESTAMP(3);

ALTER TABLE "SchedulerExecution"
ALTER COLUMN "expiresAt" SET DEFAULT (CURRENT_TIMESTAMP + INTERVAL '180 days');

CREATE TABLE "WorkerJobExecution" (
    "id" TEXT NOT NULL,
    "queueName" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "jobName" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "marketplaceAccountId" TEXT,
    "marketplace" "Marketplace",
    "source" TEXT,
    "phase" TEXT,
    "workerInstanceId" TEXT,
    "serviceVersion" TEXT,
    "traceId" TEXT,
    "spanId" TEXT,
    "errorType" TEXT,
    "errorMessage" TEXT,
    "errorStack" TEXT,
    "metadata" JSONB,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "expiresAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '90 days'),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkerJobExecution_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkerHeartbeat" (
    "instanceId" TEXT NOT NULL,
    "serviceName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "serviceVersion" TEXT,
    "hostname" TEXT NOT NULL,
    "processId" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "lastHeartbeatAt" TIMESTAMP(3) NOT NULL,
    "stoppedAt" TIMESTAMP(3),
    "metadata" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '30 days'),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkerHeartbeat_pkey" PRIMARY KEY ("instanceId")
);

CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "actorType" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorRole" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "outcome" TEXT NOT NULL,
    "reason" TEXT,
    "requestId" TEXT,
    "traceId" TEXT,
    "source" TEXT NOT NULL,
    "requestedChange" JSONB,
    "beforeState" JSONB,
    "afterState" JSONB,
    "metadata" JSONB,
    "integrityHash" TEXT NOT NULL,
    "integrityKeyId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '365 days'),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkerJobExecution_queueName_jobId_attempt_key"
ON "WorkerJobExecution"("queueName", "jobId", "attempt");

CREATE UNIQUE INDEX "AuditEvent_operationId_sequence_key"
ON "AuditEvent"("operationId", "sequence");

CREATE INDEX "WorkerJobExecution_queueName_status_startedAt_idx"
ON "WorkerJobExecution"("queueName", "status", "startedAt");

CREATE INDEX "WorkerJobExecution_jobId_startedAt_idx"
ON "WorkerJobExecution"("jobId", "startedAt");

CREATE INDEX "WorkerJobExecution_marketplaceAccountId_startedAt_idx"
ON "WorkerJobExecution"("marketplaceAccountId", "startedAt");

CREATE INDEX "WorkerJobExecution_status_startedAt_idx"
ON "WorkerJobExecution"("status", "startedAt");

CREATE INDEX "WorkerJobExecution_startedAt_idx"
ON "WorkerJobExecution"("startedAt");

CREATE INDEX "WorkerJobExecution_expiresAt_idx"
ON "WorkerJobExecution"("expiresAt");

CREATE INDEX "WorkerHeartbeat_serviceName_status_lastHeartbeatAt_idx"
ON "WorkerHeartbeat"("serviceName", "status", "lastHeartbeatAt");

CREATE INDEX "WorkerHeartbeat_expiresAt_idx"
ON "WorkerHeartbeat"("expiresAt");

CREATE INDEX "AuditEvent_actorUserId_occurredAt_idx"
ON "AuditEvent"("actorUserId", "occurredAt");

CREATE INDEX "AuditEvent_action_occurredAt_idx"
ON "AuditEvent"("action", "occurredAt");

CREATE INDEX "AuditEvent_targetType_targetId_occurredAt_idx"
ON "AuditEvent"("targetType", "targetId", "occurredAt");

CREATE INDEX "AuditEvent_outcome_occurredAt_idx"
ON "AuditEvent"("outcome", "occurredAt");

CREATE INDEX "AuditEvent_occurredAt_idx"
ON "AuditEvent"("occurredAt");

CREATE INDEX "AuditEvent_expiresAt_idx"
ON "AuditEvent"("expiresAt");

ALTER TABLE "WorkerJobExecution"
ADD CONSTRAINT "WorkerJobExecution_marketplaceAccountId_fkey"
FOREIGN KEY ("marketplaceAccountId")
REFERENCES "MarketplaceAccount"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;
