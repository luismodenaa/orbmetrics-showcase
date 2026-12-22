-- Isolado porque PostgreSQL proibe CONCURRENTLY na transacao da migration
-- mista anterior. A coluna ja foi preenchida e o trigger mantem novos writes
-- normalizados enquanto o indice e construido online.
CREATE UNIQUE INDEX CONCURRENTLY "User_normalizedEmail_key"
ON "User"("normalizedEmail");
