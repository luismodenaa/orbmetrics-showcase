CREATE TABLE "OperationalSqlCapture" (
 "id" TEXT NOT NULL PRIMARY KEY, "capturedAt" TIMESTAMP(3) NOT NULL,
 "statsResetAt" TIMESTAMP(3) NOT NULL, "sourceKey" TEXT NOT NULL, "dealloc" BIGINT NOT NULL, "truncated" BOOLEAN NOT NULL
);
CREATE INDEX "OperationalSqlCapture_capturedAt_idx" ON "OperationalSqlCapture"("capturedAt");
CREATE TABLE "OperationalSqlMetric" (
 "captureId" TEXT NOT NULL, "queryId" TEXT NOT NULL, "calls" BIGINT NOT NULL,
 "totalExecMs" DOUBLE PRECISION NOT NULL, "sharedRead" BIGINT NOT NULL, "sharedHit" BIGINT NOT NULL,
 PRIMARY KEY ("captureId", "queryId"),
 CONSTRAINT "OperationalSqlMetric_captureId_fkey" FOREIGN KEY ("captureId") REFERENCES "OperationalSqlCapture"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "OperationalResourceSample" (
 "id" TEXT NOT NULL PRIMARY KEY, "sampledAt" TIMESTAMP(3) NOT NULL, "service" TEXT NOT NULL,
 "instanceId" TEXT NOT NULL, "startedAt" TIMESTAMP(3) NOT NULL, "serviceVersion" TEXT,
 "cpuUserMicros" BIGINT NOT NULL, "cpuSystemMicros" BIGINT NOT NULL,
 "elapsedMicros" BIGINT NOT NULL, "rssBytes" BIGINT NOT NULL,
 "heapUsedBytes" BIGINT NOT NULL, "heapTotalBytes" BIGINT NOT NULL
);
CREATE INDEX "OperationalResourceSample_service_sampledAt_idx" ON "OperationalResourceSample"("service", "sampledAt");
CREATE INDEX "OperationalResourceSample_sampledAt_idx" ON "OperationalResourceSample"("sampledAt");
