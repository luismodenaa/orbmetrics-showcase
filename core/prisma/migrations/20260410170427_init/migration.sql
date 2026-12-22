-- CreateEnum
CREATE TYPE "Marketplace" AS ENUM ('MERCADO_LIVRE', 'SHOPEE', 'AMAZON', 'MAGALU');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('SYNC_COMPLETED', 'SYNC_FAILED', 'MARKETPLACE_CONNECTED', 'MARKETPLACE_DISCONNECTED', 'ORDER_CANCELLED', 'PROMOTION_INVITE');

-- CreateEnum
CREATE TYPE "SystemRole" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "AuthChallengeType" AS ENUM ('EMAIL_VERIFICATION', 'LOGIN_CHALLENGE', 'PASSWORD_RESET', 'EMAIL_CHANGE');

-- CreateEnum
CREATE TYPE "TaxRegime" AS ENUM ('SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "role" "SystemRole" NOT NULL DEFAULT 'USER',
    "emailVerifiedAt" TIMESTAMP(3),
    "pendingEmail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthChallenge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "AuthChallengeType" NOT NULL,
    "targetEmail" TEXT,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuthChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrustedDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userAgentHash" TEXT,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "trustedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastIpHash" TEXT,
    "lastCountry" TEXT,
    "lastRegion" TEXT,
    "lastCity" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrustedDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "permissions" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberInvite" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "data" JSONB,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "externalId" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "tokenExpiresAt" TIMESTAMP(3) NOT NULL,
    "sellerName" TEXT,
    "isRefreshing" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "syncStatus" TEXT NOT NULL DEFAULT 'pending',
    "syncProgress" INTEGER NOT NULL DEFAULT 0,
    "lastSyncAt" TIMESTAMP(3),
    "advertiserId" TEXT,
    "advertiserSiteId" TEXT,
    "hasProductAds" BOOLEAN NOT NULL DEFAULT false,
    "tokenStatus" TEXT NOT NULL DEFAULT 'unknown',
    "taxRegime" "TaxRegime",
    "taxRatePercent" DOUBLE PRECISION,
    "taxConfigNotes" TEXT,
    "taxIrpjPercent" DOUBLE PRECISION,
    "taxCsllPercent" DOUBLE PRECISION,
    "taxPisPercent" DOUBLE PRECISION,
    "taxCofinsPercent" DOUBLE PRECISION,
    "taxIcmsPercent" DOUBLE PRECISION,
    "taxIssPercent" DOUBLE PRECISION,
    "taxConfiguredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketplaceAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceAccountTaxHistory" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "taxRegime" "TaxRegime" NOT NULL,
    "taxRatePercent" DOUBLE PRECISION NOT NULL,
    "taxConfigNotes" TEXT,
    "taxIrpjPercent" DOUBLE PRECISION,
    "taxCsllPercent" DOUBLE PRECISION,
    "taxPisPercent" DOUBLE PRECISION,
    "taxCofinsPercent" DOUBLE PRECISION,
    "taxIcmsPercent" DOUBLE PRECISION,
    "taxIssPercent" DOUBLE PRECISION,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketplaceAccountTaxHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncEvent" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT,
    "userId" TEXT,
    "marketplace" "Marketplace",
    "source" TEXT NOT NULL,
    "queueName" TEXT,
    "eventType" TEXT NOT NULL,
    "phase" TEXT,
    "status" TEXT NOT NULL,
    "jobId" TEXT,
    "attempt" INTEGER,
    "message" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SyncEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceWebhookLog" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT,
    "userId" TEXT,
    "marketplace" "Marketplace",
    "providerDeliveryId" TEXT,
    "topic" TEXT,
    "resource" TEXT,
    "externalUserId" TEXT,
    "requestIp" TEXT,
    "requestHeaders" JSONB,
    "requestBody" JSONB,
    "processingStatus" TEXT NOT NULL,
    "queueJobId" TEXT,
    "processingError" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketplaceWebhookLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceApiExchangeLog" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT,
    "marketplace" "Marketplace" NOT NULL,
    "requestName" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "requestHeaders" JSONB,
    "requestQuery" JSONB,
    "requestBody" JSONB,
    "responseStatus" INTEGER,
    "responseHeaders" JSONB,
    "responseBody" JSONB,
    "durationMs" INTEGER,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketplaceApiExchangeLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchedulerExecution" (
    "id" TEXT NOT NULL,
    "schedulerName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "jobId" TEXT,
    "attempt" INTEGER,
    "jobsEnqueued" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT,
    "metadata" JSONB,
    "workerInstanceId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SchedulerExecution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketplaceOnboardingState" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'idle',
    "currentPhase" TEXT NOT NULL DEFAULT 'orders',
    "ordersWindowIndex" INTEGER NOT NULL DEFAULT 0,
    "itemsStatusIndex" INTEGER NOT NULL DEFAULT 0,
    "itemsSearchOffset" INTEGER NOT NULL DEFAULT 0,
    "itemIdsBuffer" JSONB,
    "itemsMultigetIndex" INTEGER NOT NULL DEFAULT 0,
    "snapshotsCompleted" BOOLEAN NOT NULL DEFAULT false,
    "adsHistoryBatchIndex" INTEGER NOT NULL DEFAULT 0,
    "adsHistoryCampaignOffset" INTEGER NOT NULL DEFAULT 0,
    "lastErrorPhase" TEXT,
    "lastErrorMessage" TEXT,
    "rateLimitRetries" INTEGER NOT NULL DEFAULT 0,
    "anchorStartedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "lastCheckpointAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketplaceOnboardingState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "buyerId" TEXT,
    "buyerNickname" TEXT,
    "status" TEXT NOT NULL,
    "totalAmount" DOUBLE PRECISION NOT NULL,
    "taxesAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shippingCost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "shippingId" TEXT,
    "currencyId" TEXT NOT NULL DEFAULT 'BRL',
    "orderItems" JSONB NOT NULL,
    "dateCreated" TIMESTAMP(3) NOT NULL,
    "dateClosed" TIMESTAMP(3),
    "dateLastUpdated" TIMESTAMP(3) NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Item" (
    "id" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "title" TEXT NOT NULL,
    "price" DOUBLE PRECISION NOT NULL,
    "currencyId" TEXT NOT NULL DEFAULT 'BRL',
    "status" TEXT NOT NULL,
    "thumbnail" TEXT,
    "categoryId" TEXT,
    "permalink" TEXT,
    "availableQty" INTEGER NOT NULL DEFAULT 0,
    "soldQty" INTEGER NOT NULL DEFAULT 0,
    "visits" INTEGER NOT NULL DEFAULT 0,
    "healthScore" DOUBLE PRECISION,
    "sku" TEXT,
    "cost" DOUBLE PRECISION,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DashboardSnapshot" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DashboardSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyRevenueSnapshot" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "orders" INTEGER NOT NULL DEFAULT 0,
    "totalUnits" INTEGER NOT NULL DEFAULT 0,
    "avgTicket" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cancelledOrders" INTEGER NOT NULL DEFAULT 0,
    "adSpend" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "grossProfit" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "profitMargin" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyRevenueSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeeklyRevenueSnapshot" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "weekStart" TIMESTAMP(3) NOT NULL,
    "revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "orders" INTEGER NOT NULL DEFAULT 0,
    "totalUnits" INTEGER NOT NULL DEFAULT 0,
    "avgTicket" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cancelledOrders" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeeklyRevenueSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonthlyRevenueSnapshot" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "monthStart" TIMESTAMP(3) NOT NULL,
    "revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "orders" INTEGER NOT NULL DEFAULT 0,
    "totalUnits" INTEGER NOT NULL DEFAULT 0,
    "avgTicket" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cancelledOrders" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MonthlyRevenueSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItemPerformanceSnapshot" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "revenue" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "soldQty" INTEGER NOT NULL DEFAULT 0,
    "visits" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItemPerformanceSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QueueConfig" (
    "id" TEXT NOT NULL,
    "queueName" TEXT NOT NULL,
    "concurrency" INTEGER NOT NULL,
    "intervalValue" INTEGER,
    "intervalUnit" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QueueConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchedulerConfig" (
    "id" TEXT NOT NULL,
    "schedulerName" TEXT NOT NULL,
    "patterns" TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SchedulerConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyAdSnapshot" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "adSpend" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "prints" INTEGER NOT NULL DEFAULT 0,
    "ctr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cpc" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "acos" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "roas" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cvr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "directAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "indirectAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "organicUnitsAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "sov" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyAdSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyAdCampaignSnapshot" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "campaignId" TEXT NOT NULL,
    "campaignName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "adSpend" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "prints" INTEGER NOT NULL DEFAULT 0,
    "ctr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cpc" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "acos" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "acosTarget" DOUBLE PRECISION,
    "roas" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "directAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "indirectAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unitsQuantity" INTEGER NOT NULL DEFAULT 0,
    "strategy" TEXT,
    "budget" DOUBLE PRECISION,
    "roasTarget" DOUBLE PRECISION,
    "organicUnitsQuantity" INTEGER NOT NULL DEFAULT 0,
    "organicUnitsAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "organicItemsQuantity" INTEGER NOT NULL DEFAULT 0,
    "advertisingItemsQuantity" INTEGER NOT NULL DEFAULT 0,
    "cvr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "sov" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyAdCampaignSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Promotion" (
    "id" TEXT NOT NULL,
    "mlId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "finishDate" TIMESTAMP(3) NOT NULL,
    "deadlineDate" TIMESTAMP(3),
    "subType" TEXT,
    "benefitType" TEXT,
    "benefitMeliPercent" DOUBLE PRECISION,
    "benefitSellerPercent" DOUBLE PRECISION,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Promotion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromotionItem" (
    "id" TEXT NOT NULL,
    "promotionId" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "mlItemId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "originalPrice" DOUBLE PRECISION NOT NULL,
    "dealPrice" DOUBLE PRECISION NOT NULL,
    "discountPercent" DOUBLE PRECISION NOT NULL,
    "minDiscountedPrice" DOUBLE PRECISION,
    "maxDiscountedPrice" DOUBLE PRECISION,
    "suggestedPrice" DOUBLE PRECISION,
    "topDealPrice" DOUBLE PRECISION,
    "stockMin" INTEGER,
    "stockMax" INTEGER,
    "remainingStock" INTEGER,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromotionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaitlistEntry" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaitlistEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyAdItemSnapshot" (
    "id" TEXT NOT NULL,
    "marketplaceAccountId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketplace" "Marketplace" NOT NULL,
    "itemId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "adSpend" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "prints" INTEGER NOT NULL DEFAULT 0,
    "ctr" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cpc" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "acos" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "roas" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "directAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "indirectAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unitsQuantity" INTEGER NOT NULL DEFAULT 0,
    "organicUnitsQuantity" INTEGER NOT NULL DEFAULT 0,
    "organicUnitsAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "organicItemsQuantity" INTEGER NOT NULL DEFAULT 0,
    "advertisingItemsQuantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyAdItemSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "AuthChallenge_userId_type_idx" ON "AuthChallenge"("userId", "type");

-- CreateIndex
CREATE INDEX "AuthChallenge_expiresAt_idx" ON "AuthChallenge"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "TrustedDevice_tokenHash_key" ON "TrustedDevice"("tokenHash");

-- CreateIndex
CREATE INDEX "TrustedDevice_userId_idx" ON "TrustedDevice"("userId");

-- CreateIndex
CREATE INDEX "TrustedDevice_expiresAt_idx" ON "TrustedDevice"("expiresAt");

-- CreateIndex
CREATE INDEX "Role_ownerId_idx" ON "Role"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "Member_userId_key" ON "Member"("userId");

-- CreateIndex
CREATE INDEX "Member_userId_idx" ON "Member"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Member_ownerId_userId_key" ON "Member"("ownerId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberInvite_token_key" ON "MemberInvite"("token");

-- CreateIndex
CREATE INDEX "MemberInvite_token_idx" ON "MemberInvite"("token");

-- CreateIndex
CREATE INDEX "MemberInvite_ownerId_idx" ON "MemberInvite"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberInvite_ownerId_email_key" ON "MemberInvite"("ownerId", "email");

-- CreateIndex
CREATE INDEX "Notification_userId_read_idx" ON "Notification"("userId", "read");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "MarketplaceAccount_userId_idx" ON "MarketplaceAccount"("userId");

-- CreateIndex
CREATE INDEX "MarketplaceAccount_marketplace_idx" ON "MarketplaceAccount"("marketplace");

-- CreateIndex
CREATE UNIQUE INDEX "MarketplaceAccount_userId_marketplace_externalId_key" ON "MarketplaceAccount"("userId", "marketplace", "externalId");

-- CreateIndex
CREATE INDEX "MarketplaceAccountTaxHistory_marketplaceAccountId_effective_idx" ON "MarketplaceAccountTaxHistory"("marketplaceAccountId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "SyncEvent_marketplaceAccountId_createdAt_idx" ON "SyncEvent"("marketplaceAccountId", "createdAt");

-- CreateIndex
CREATE INDEX "SyncEvent_userId_createdAt_idx" ON "SyncEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "SyncEvent_source_status_createdAt_idx" ON "SyncEvent"("source", "status", "createdAt");

-- CreateIndex
CREATE INDEX "MarketplaceWebhookLog_marketplaceAccountId_createdAt_idx" ON "MarketplaceWebhookLog"("marketplaceAccountId", "createdAt");

-- CreateIndex
CREATE INDEX "MarketplaceWebhookLog_marketplace_topic_createdAt_idx" ON "MarketplaceWebhookLog"("marketplace", "topic", "createdAt");

-- CreateIndex
CREATE INDEX "MarketplaceWebhookLog_externalUserId_createdAt_idx" ON "MarketplaceWebhookLog"("externalUserId", "createdAt");

-- CreateIndex
CREATE INDEX "MarketplaceWebhookLog_processingStatus_createdAt_idx" ON "MarketplaceWebhookLog"("processingStatus", "createdAt");

-- CreateIndex
CREATE INDEX "MarketplaceWebhookLog_expiresAt_idx" ON "MarketplaceWebhookLog"("expiresAt");

-- CreateIndex
CREATE INDEX "MarketplaceApiExchangeLog_marketplaceAccountId_createdAt_idx" ON "MarketplaceApiExchangeLog"("marketplaceAccountId", "createdAt");

-- CreateIndex
CREATE INDEX "MarketplaceApiExchangeLog_requestName_createdAt_idx" ON "MarketplaceApiExchangeLog"("requestName", "createdAt");

-- CreateIndex
CREATE INDEX "MarketplaceApiExchangeLog_responseStatus_createdAt_idx" ON "MarketplaceApiExchangeLog"("responseStatus", "createdAt");

-- CreateIndex
CREATE INDEX "MarketplaceApiExchangeLog_expiresAt_idx" ON "MarketplaceApiExchangeLog"("expiresAt");

-- CreateIndex
CREATE INDEX "SchedulerExecution_schedulerName_startedAt_idx" ON "SchedulerExecution"("schedulerName", "startedAt");

-- CreateIndex
CREATE INDEX "SchedulerExecution_status_startedAt_idx" ON "SchedulerExecution"("status", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MarketplaceOnboardingState_marketplaceAccountId_key" ON "MarketplaceOnboardingState"("marketplaceAccountId");

-- CreateIndex
CREATE INDEX "MarketplaceOnboardingState_status_currentPhase_idx" ON "MarketplaceOnboardingState"("status", "currentPhase");

-- CreateIndex
CREATE INDEX "MarketplaceOnboardingState_marketplace_idx" ON "MarketplaceOnboardingState"("marketplace");

-- CreateIndex
CREATE INDEX "Order_userId_marketplace_idx" ON "Order"("userId", "marketplace");

-- CreateIndex
CREATE INDEX "Order_userId_dateCreated_idx" ON "Order"("userId", "dateCreated");

-- CreateIndex
CREATE INDEX "Order_userId_dateClosed_idx" ON "Order"("userId", "dateClosed");

-- CreateIndex
CREATE INDEX "Order_userId_status_idx" ON "Order"("userId", "status");

-- CreateIndex
CREATE INDEX "Order_marketplaceAccountId_idx" ON "Order"("marketplaceAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "Order_marketplaceAccountId_externalId_key" ON "Order"("marketplaceAccountId", "externalId");

-- CreateIndex
CREATE INDEX "Item_userId_marketplace_idx" ON "Item"("userId", "marketplace");

-- CreateIndex
CREATE INDEX "Item_userId_status_idx" ON "Item"("userId", "status");

-- CreateIndex
CREATE INDEX "Item_marketplaceAccountId_idx" ON "Item"("marketplaceAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "Item_marketplaceAccountId_externalId_key" ON "Item"("marketplaceAccountId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "DashboardSnapshot_userId_key" ON "DashboardSnapshot"("userId");

-- CreateIndex
CREATE INDEX "DailyRevenueSnapshot_userId_date_idx" ON "DailyRevenueSnapshot"("userId", "date");

-- CreateIndex
CREATE INDEX "DailyRevenueSnapshot_userId_marketplace_date_idx" ON "DailyRevenueSnapshot"("userId", "marketplace", "date");

-- CreateIndex
CREATE INDEX "DailyRevenueSnapshot_marketplaceAccountId_date_idx" ON "DailyRevenueSnapshot"("marketplaceAccountId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "DailyRevenueSnapshot_marketplaceAccountId_date_key" ON "DailyRevenueSnapshot"("marketplaceAccountId", "date");

-- CreateIndex
CREATE INDEX "WeeklyRevenueSnapshot_userId_weekStart_idx" ON "WeeklyRevenueSnapshot"("userId", "weekStart");

-- CreateIndex
CREATE INDEX "WeeklyRevenueSnapshot_userId_marketplace_weekStart_idx" ON "WeeklyRevenueSnapshot"("userId", "marketplace", "weekStart");

-- CreateIndex
CREATE INDEX "WeeklyRevenueSnapshot_marketplaceAccountId_weekStart_idx" ON "WeeklyRevenueSnapshot"("marketplaceAccountId", "weekStart");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyRevenueSnapshot_marketplaceAccountId_weekStart_key" ON "WeeklyRevenueSnapshot"("marketplaceAccountId", "weekStart");

-- CreateIndex
CREATE INDEX "MonthlyRevenueSnapshot_userId_monthStart_idx" ON "MonthlyRevenueSnapshot"("userId", "monthStart");

-- CreateIndex
CREATE INDEX "MonthlyRevenueSnapshot_userId_marketplace_monthStart_idx" ON "MonthlyRevenueSnapshot"("userId", "marketplace", "monthStart");

-- CreateIndex
CREATE INDEX "MonthlyRevenueSnapshot_marketplaceAccountId_monthStart_idx" ON "MonthlyRevenueSnapshot"("marketplaceAccountId", "monthStart");

-- CreateIndex
CREATE UNIQUE INDEX "MonthlyRevenueSnapshot_marketplaceAccountId_monthStart_key" ON "MonthlyRevenueSnapshot"("marketplaceAccountId", "monthStart");

-- CreateIndex
CREATE INDEX "ItemPerformanceSnapshot_userId_marketplace_date_idx" ON "ItemPerformanceSnapshot"("userId", "marketplace", "date");

-- CreateIndex
CREATE INDEX "ItemPerformanceSnapshot_marketplaceAccountId_date_idx" ON "ItemPerformanceSnapshot"("marketplaceAccountId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "ItemPerformanceSnapshot_marketplaceAccountId_externalId_dat_key" ON "ItemPerformanceSnapshot"("marketplaceAccountId", "externalId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "QueueConfig_queueName_key" ON "QueueConfig"("queueName");

-- CreateIndex
CREATE UNIQUE INDEX "SchedulerConfig_schedulerName_key" ON "SchedulerConfig"("schedulerName");

-- CreateIndex
CREATE INDEX "DailyAdSnapshot_userId_date_idx" ON "DailyAdSnapshot"("userId", "date");

-- CreateIndex
CREATE INDEX "DailyAdSnapshot_userId_marketplace_date_idx" ON "DailyAdSnapshot"("userId", "marketplace", "date");

-- CreateIndex
CREATE INDEX "DailyAdSnapshot_marketplaceAccountId_date_idx" ON "DailyAdSnapshot"("marketplaceAccountId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "DailyAdSnapshot_marketplaceAccountId_date_key" ON "DailyAdSnapshot"("marketplaceAccountId", "date");

-- CreateIndex
CREATE INDEX "DailyAdCampaignSnapshot_userId_marketplace_date_idx" ON "DailyAdCampaignSnapshot"("userId", "marketplace", "date");

-- CreateIndex
CREATE INDEX "DailyAdCampaignSnapshot_userId_campaignId_date_idx" ON "DailyAdCampaignSnapshot"("userId", "campaignId", "date");

-- CreateIndex
CREATE INDEX "DailyAdCampaignSnapshot_marketplaceAccountId_date_idx" ON "DailyAdCampaignSnapshot"("marketplaceAccountId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "DailyAdCampaignSnapshot_marketplaceAccountId_campaignId_dat_key" ON "DailyAdCampaignSnapshot"("marketplaceAccountId", "campaignId", "date");

-- CreateIndex
CREATE INDEX "Promotion_marketplaceAccountId_idx" ON "Promotion"("marketplaceAccountId");

-- CreateIndex
CREATE INDEX "Promotion_userId_status_idx" ON "Promotion"("userId", "status");

-- CreateIndex
CREATE INDEX "Promotion_userId_startDate_idx" ON "Promotion"("userId", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "Promotion_mlId_marketplaceAccountId_key" ON "Promotion"("mlId", "marketplaceAccountId");

-- CreateIndex
CREATE INDEX "PromotionItem_promotionId_idx" ON "PromotionItem"("promotionId");

-- CreateIndex
CREATE INDEX "PromotionItem_marketplaceAccountId_mlItemId_idx" ON "PromotionItem"("marketplaceAccountId", "mlItemId");

-- CreateIndex
CREATE UNIQUE INDEX "PromotionItem_promotionId_mlItemId_key" ON "PromotionItem"("promotionId", "mlItemId");

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistEntry_email_key" ON "WaitlistEntry"("email");

-- CreateIndex
CREATE INDEX "DailyAdItemSnapshot_userId_marketplace_date_idx" ON "DailyAdItemSnapshot"("userId", "marketplace", "date");

-- CreateIndex
CREATE INDEX "DailyAdItemSnapshot_userId_campaignId_date_idx" ON "DailyAdItemSnapshot"("userId", "campaignId", "date");

-- CreateIndex
CREATE INDEX "DailyAdItemSnapshot_marketplaceAccountId_date_idx" ON "DailyAdItemSnapshot"("marketplaceAccountId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "DailyAdItemSnapshot_marketplaceAccountId_itemId_campaignId__key" ON "DailyAdItemSnapshot"("marketplaceAccountId", "itemId", "campaignId", "date");

-- AddForeignKey
ALTER TABLE "AuthChallenge" ADD CONSTRAINT "AuthChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrustedDevice" ADD CONSTRAINT "TrustedDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Role" ADD CONSTRAINT "Role_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberInvite" ADD CONSTRAINT "MemberInvite_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceAccount" ADD CONSTRAINT "MarketplaceAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceAccountTaxHistory" ADD CONSTRAINT "MarketplaceAccountTaxHistory_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncEvent" ADD CONSTRAINT "SyncEvent_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceWebhookLog" ADD CONSTRAINT "MarketplaceWebhookLog_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceApiExchangeLog" ADD CONSTRAINT "MarketplaceApiExchangeLog_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketplaceOnboardingState" ADD CONSTRAINT "MarketplaceOnboardingState_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Item" ADD CONSTRAINT "Item_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyRevenueSnapshot" ADD CONSTRAINT "DailyRevenueSnapshot_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyRevenueSnapshot" ADD CONSTRAINT "WeeklyRevenueSnapshot_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonthlyRevenueSnapshot" ADD CONSTRAINT "MonthlyRevenueSnapshot_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemPerformanceSnapshot" ADD CONSTRAINT "ItemPerformanceSnapshot_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyAdSnapshot" ADD CONSTRAINT "DailyAdSnapshot_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyAdCampaignSnapshot" ADD CONSTRAINT "DailyAdCampaignSnapshot_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Promotion" ADD CONSTRAINT "Promotion_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromotionItem" ADD CONSTRAINT "PromotionItem_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "Promotion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyAdItemSnapshot" ADD CONSTRAINT "DailyAdItemSnapshot_marketplaceAccountId_fkey" FOREIGN KEY ("marketplaceAccountId") REFERENCES "MarketplaceAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
