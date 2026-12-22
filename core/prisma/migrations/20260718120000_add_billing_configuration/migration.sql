-- CreateTable
CREATE TABLE "BillingConfiguration" (
    "id" VARCHAR(32) NOT NULL,
    "paidModeActivatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BillingConfiguration_pkey" PRIMARY KEY ("id")
);

-- The environment variable requests activation; this row persists its one-way state.
INSERT INTO "BillingConfiguration" ("id", "createdAt", "updatedAt")
VALUES ('orbmetrics', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
