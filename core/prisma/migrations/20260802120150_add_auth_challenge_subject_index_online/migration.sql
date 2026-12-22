-- Isolado para que CREATE INDEX CONCURRENTLY nao seja agrupado com outra
-- instrucao pelo runner de migrations.
CREATE INDEX CONCURRENTLY "AuthChallenge_subjectHash_type_idx"
ON "AuthChallenge"("subjectHash", "type");
