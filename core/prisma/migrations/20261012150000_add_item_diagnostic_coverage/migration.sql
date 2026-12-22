-- Expand only. Existing rows remain unknown until a successful measurement or sales rebuild.
ALTER TABLE "ItemPerformanceSnapshot"
  ADD COLUMN "ordersCount" INTEGER,
  ADD COLUMN "visitsMeasuredAt" TIMESTAMP(3);

-- O scheduler antes vinha sem padrão. Ativa a coleta diária somente se a
-- configuração ainda estiver habilitada e com o padrão vazio anterior.
UPDATE "SchedulerConfig"
SET "patterns" = ARRAY['30 11 * * *']::TEXT[]
WHERE "schedulerName" = 'scheduler.item-visits.refresh'
  AND "enabled" = true
  AND cardinality("patterns") = 0;
