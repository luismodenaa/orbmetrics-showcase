-- Expand-only: novas tabelas isoladas; nenhuma tabela existente é reescrita.
CREATE TABLE "McpConnection" (
    "id" TEXT NOT NULL,
    "publicId" VARCHAR(16) NOT NULL,
    "ownerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "McpConnection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "McpConnectionAccount" (
    "connectionId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    CONSTRAINT "McpConnectionAccount_pkey" PRIMARY KEY ("connectionId","marketplaceAccountId")
);

CREATE TABLE "McpAuditEvent" (
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tool" VARCHAR(40) NOT NULL,
    "outcome" VARCHAR(24) NOT NULL,
    "errorCode" VARCHAR(32),
    "durationMs" INTEGER NOT NULL,
    "resultCount" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "McpAuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "McpConnection_publicId_key" ON "McpConnection"("publicId");
CREATE UNIQUE INDEX "McpConnection_tokenHash_key" ON "McpConnection"("tokenHash");
CREATE INDEX "McpConnection_ownerId_revokedAt_expiresAt_idx" ON "McpConnection"("ownerId", "revokedAt", "expiresAt");
CREATE INDEX "McpConnection_userId_idx" ON "McpConnection"("userId");
CREATE INDEX "McpConnectionAccount_marketplaceAccountId_idx" ON "McpConnectionAccount"("marketplaceAccountId");
CREATE INDEX "McpAuditEvent_expiresAt_idx" ON "McpAuditEvent"("expiresAt");
CREATE INDEX "McpAuditEvent_connectionId_createdAt_idx" ON "McpAuditEvent"("connectionId", "createdAt");

ALTER TABLE "McpConnection" ADD CONSTRAINT "McpConnection_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "McpConnection" ADD CONSTRAINT "McpConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "McpConnectionAccount" ADD CONSTRAINT "McpConnectionAccount_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "McpConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "McpConnectionAccount" ADD CONSTRAINT "McpConnectionAccount_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "McpAuditEvent" ADD CONSTRAINT "McpAuditEvent_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "McpConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
