-- O preflight de duplicatas roda na migration imediatamente anterior. Instala
-- a unicidade case-insensitive antes de introduzir normalizedEmail.
-- Assim, instancias antigas continuam escrevendo em User.email sem abrir uma
-- janela entre o backfill e o indice definitivo.
CREATE UNIQUE INDEX CONCURRENTLY "User_email_normalized_guard_key"
ON "User" (lower(btrim("email")));
