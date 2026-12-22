-- Preserva agendas customizadas pelo admin: somente o antigo default diário
-- é migrado para a limpeza horária e limitada de observabilidade.
UPDATE "SchedulerConfig"
SET
  "patterns" = ARRAY['37 * * * *']::TEXT[],
  "updatedAt" = CURRENT_TIMESTAMP
WHERE
  "schedulerName" = 'scheduler.audit.logs.cleanup'
  AND "patterns" = ARRAY['0 2 * * *']::TEXT[];
