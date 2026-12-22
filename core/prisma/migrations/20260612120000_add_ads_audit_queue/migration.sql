INSERT INTO "QueueConfig" ("id", "queueName", "concurrency", "intervalValue", "intervalUnit", "updatedAt")
SELECT 'queue_ads_audit_20260612120000', 'marketplace.ads.audit', 1, NULL, NULL, now()
WHERE NOT EXISTS (
  SELECT 1 FROM "QueueConfig"
  WHERE "queueName" = 'marketplace.ads.audit'
);

INSERT INTO "SchedulerConfig" ("id", "schedulerName", "patterns", "enabled", "updatedAt")
SELECT 'scheduler_ads_audit_20260612120000', 'scheduler.ads.audit', ARRAY['20 1 * * *']::TEXT[], true, now()
WHERE NOT EXISTS (
  SELECT 1 FROM "SchedulerConfig"
  WHERE "schedulerName" = 'scheduler.ads.audit'
);

UPDATE "SchedulerConfig"
SET "patterns" = ARRAY['0 14 * * *']::TEXT[],
    "enabled" = true,
    "updatedAt" = now()
WHERE "schedulerName" = 'scheduler.ads.refresh';
