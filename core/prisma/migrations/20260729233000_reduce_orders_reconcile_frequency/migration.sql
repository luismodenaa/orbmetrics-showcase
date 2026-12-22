-- Preserva configurações customizadas pelo admin: somente o antigo default
-- diário é migrado para o novo default a cada quatro dias.
UPDATE "SchedulerConfig"
SET
  "patterns" = ARRAY['0 6 */4 * *']::TEXT[],
  "updatedAt" = CURRENT_TIMESTAMP
WHERE
  "schedulerName" = 'scheduler.orders.audit.reconcile'
  AND "patterns" = ARRAY['0 6 * * *']::TEXT[];
