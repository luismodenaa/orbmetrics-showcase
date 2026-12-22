-- Expand-only: colunas nullable. Linhas existentes e escritas por código anterior ficam NULL (desconhecido):
-- o writer de ItemSalesCostSnapshot apaga e recria as linhas da conta, então nenhuma estimativa antiga sobrevive a uma
-- reconstrução feita por código que não conhece estas colunas.
ALTER TABLE "ItemSalesCostSnapshot"
  ADD COLUMN "estimatedCmv" DOUBLE PRECISION,
  ADD COLUMN "cmvBasis" VARCHAR(40),
  ADD COLUMN "cmvComputedAt" TIMESTAMP(3),
  ADD COLUMN "contributionProfit" DOUBLE PRECISION;
