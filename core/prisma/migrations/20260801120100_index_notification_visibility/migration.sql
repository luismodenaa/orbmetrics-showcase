-- Separado da expansão para que o índice da tabela volumosa seja criado sem
-- bloquear writers durante o deploy blue/green.
CREATE INDEX CONCURRENTLY "Notification_inAppVisible_expiresAt_idx"
  ON "Notification"("inAppVisible", "expiresAt");
