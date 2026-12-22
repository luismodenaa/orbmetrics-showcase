-- A Order é volumosa: o índice do preflight precisa ser criado online e
-- isolado porque PostgreSQL não permite CONCURRENTLY em transação.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "Order_marketplaceAccountId_shippingId_idx"
ON "Order"("marketplaceAccountId", "shippingId");
