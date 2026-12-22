-- Um índice concorrente por migration mantém falha e retry isolados.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "ShippingCostObservation_probe_planning_idx"
ON "ShippingCostObservation"(
  "marketplaceAccountId",
  "externalItemId",
  "variationKey",
  "quantity",
  "updatedAt"
);
