-- One concurrent index per migration: PostgreSQL forbids CONCURRENTLY inside a
-- transaction block and this keeps failure/retry isolated.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "SyncEvent_expiresAt_idx"
ON "SyncEvent"("expiresAt");
