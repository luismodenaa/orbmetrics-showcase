-- O indice definitivo ja protege writes normalizados; o guard funcional pode
-- ser removido sem janela de unicidade. Esta operacao fica isolada porque
-- PostgreSQL nao permite DROP INDEX CONCURRENTLY dentro de transacao.
DROP INDEX CONCURRENTLY IF EXISTS "User_email_normalized_guard_key";
