CREATE INDEX CONCURRENTLY IF NOT EXISTS "SyncEvent_jobId_createdAt_idx"
ON "SyncEvent"("jobId", "createdAt");
