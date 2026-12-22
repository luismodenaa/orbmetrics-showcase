INSERT INTO "QueueConfig" ("id", "queueName", "concurrency", "intervalValue", "intervalUnit", "updatedAt")
VALUES
  ('queue_webhook_ml_20260904120000', 'marketplace.webhook.mercadolivre.ingest', 1, NULL, NULL, CURRENT_TIMESTAMP),
  ('queue_webhook_shopee_20260904120000', 'marketplace.webhook.shopee.ingest', 1, NULL, NULL, CURRENT_TIMESTAMP),
  ('queue_webhook_promotions_20260904120000', 'marketplace.webhook.promotions.ingest', 1, NULL, NULL, CURRENT_TIMESTAMP)
ON CONFLICT ("queueName") DO NOTHING;
