UPDATE "QueueConfig"
SET "queueName" = 'marketplace.orders.recent.reconcile'
WHERE "queueName" = 'marketplace.orders.reconcile'
  AND NOT EXISTS (
    SELECT 1 FROM "QueueConfig"
    WHERE "queueName" = 'marketplace.orders.recent.reconcile'
  );

INSERT INTO "QueueConfig" ("id", "queueName", "concurrency", "intervalValue", "intervalUnit", "updatedAt")
SELECT 'queue_orders_audit_reconcile_20260509131000', 'marketplace.orders.audit.reconcile', 2, NULL, NULL, now()
WHERE NOT EXISTS (
  SELECT 1 FROM "QueueConfig"
  WHERE "queueName" = 'marketplace.orders.audit.reconcile'
);

UPDATE "QueueConfig"
SET "queueName" = 'marketplace.visits.reconcile'
WHERE "queueName" = 'marketplace.item-visits.reconcile'
  AND NOT EXISTS (
    SELECT 1 FROM "QueueConfig"
    WHERE "queueName" = 'marketplace.visits.reconcile'
  );

INSERT INTO "QueueConfig" ("id", "queueName", "concurrency", "intervalValue", "intervalUnit", "updatedAt")
SELECT 'queue_item_visits_refresh_20260509131000', 'marketplace.item-visits.refresh', 1, NULL, NULL, now()
WHERE NOT EXISTS (
  SELECT 1 FROM "QueueConfig"
  WHERE "queueName" = 'marketplace.item-visits.refresh'
);

DELETE FROM "QueueConfig"
WHERE "queueName" IN (
  'marketplace.orders.reconcile',
  'marketplace.item-visits.reconcile'
);

UPDATE "SchedulerConfig"
SET "schedulerName" = 'scheduler.orders.recent.reconcile'
WHERE "schedulerName" = 'scheduler.orders.recent'
  AND NOT EXISTS (
    SELECT 1 FROM "SchedulerConfig"
    WHERE "schedulerName" = 'scheduler.orders.recent.reconcile'
  );

UPDATE "SchedulerConfig"
SET "schedulerName" = 'scheduler.orders.audit.reconcile'
WHERE "schedulerName" = 'scheduler.orders.audit'
  AND NOT EXISTS (
    SELECT 1 FROM "SchedulerConfig"
    WHERE "schedulerName" = 'scheduler.orders.audit.reconcile'
  );

UPDATE "SchedulerConfig"
SET "schedulerName" = 'scheduler.visits.reconcile'
WHERE "schedulerName" = 'scheduler.item-visits.reconcile'
  AND NOT EXISTS (
    SELECT 1 FROM "SchedulerConfig"
    WHERE "schedulerName" = 'scheduler.visits.reconcile'
  );

INSERT INTO "SchedulerConfig" ("id", "schedulerName", "patterns", "updatedAt")
SELECT 'scheduler_item_visits_refresh_20260509131000', 'scheduler.item-visits.refresh', ARRAY[]::TEXT[], now()
WHERE NOT EXISTS (
  SELECT 1 FROM "SchedulerConfig"
  WHERE "schedulerName" = 'scheduler.item-visits.refresh'
);

DELETE FROM "SchedulerConfig"
WHERE "schedulerName" IN (
  'scheduler.orders.reconcile',
  'scheduler.orders.recent',
  'scheduler.orders.audit',
  'scheduler.item-visits.reconcile'
);
