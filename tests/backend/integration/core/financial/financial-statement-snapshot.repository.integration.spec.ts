import * as assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  FinancialStatementGranularity,
  FinancialStatementStatus,
  Marketplace,
  PrismaClient,
} from "@prisma/client";
import { randomUUID } from "node:crypto";
import { FinancialStatementSnapshotRepository } from "@orbmetrics/core/financial/financial-statement-snapshot.repository";
import { FINANCIAL_STATEMENT_SOURCE_VERSION } from "@orbmetrics/core/financial/financial-statement.types";

const integrationDatabaseUrl = process.env.TEST_DATABASE_URL!;
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: integrationDatabaseUrl }),
});

describe(
  "FinancialStatementSnapshotRepository (PostgreSQL)",
  () => {
    beforeEach(async () => {
      await prisma.user.deleteMany({
        where: { id: { startsWith: "financial-concurrency-" } },
      });
    });

    after(async () => {
      await prisma.$disconnect();
    });

    it("AC-FIN-01/02 mantém uma linha em 20 upserts paralelos por escopo", async () => {
      const suffix = randomUUID();
      const userId = `financial-concurrency-${suffix}`;
      const companyId = `financial-company-${suffix}`;
      const accountId = `financial-account-${suffix}`;
      await prisma!.user.create({
        data: {
          id: userId,
          email: `${suffix}@financial.integration.test`,
          normalizedEmail: `${suffix}@financial.integration.test`,
          name: "Financial concurrency",
          password: null,
        },
      });
      await prisma!.company.create({
        data: {
          id: companyId,
          userId,
          name: "Integration",
          normalizedName: `integration-${suffix}`,
        },
      });
      await prisma!.marketplaceAccount.create({
        data: {
          id: accountId,
          userId,
          companyId,
          marketplace: Marketplace.MERCADO_LIVRE,
          externalId: suffix,
          accessToken: "integration-token",
          refreshToken: "integration-refresh",
          tokenExpiresAt: new Date(Date.now() + 60_000),
        },
      });

      const repository = new FinancialStatementSnapshotRepository(prisma as never);
      const monthKey = new Date("2026-08-01T00:00:00.000Z");
      const base = {
        userId,
        periodStart: monthKey,
        periodEnd: new Date("2026-08-31T23:59:59.999Z"),
        monthKey,
        granularity: FinancialStatementGranularity.MONTH,
        sourceVersion: FINANCIAL_STATEMENT_SOURCE_VERSION,
        status: FinancialStatementStatus.COMPLETE,
        computedAt: new Date(),
        grossRevenue: 1,
        salesDeductions: 0,
        netRevenue: 1,
        marketplaceFees: 0,
        shippingCosts: 0,
        adsSpend: 0,
        cogs: 0,
        taxes: 0,
        grossProfit: 1,
        operationalExpenses: 0,
        financialExpenses: 0,
        otherIncome: 0,
        otherExpenses: 0,
        manualIncome: 0,
        manualExpenses: 0,
        importedAdjustments: 0,
        netProfit: 1,
        contributionMarginPercent: 100,
        netMarginPercent: 100,
        statementJson: {
          sourceVersion: FINANCIAL_STATEMENT_SOURCE_VERSION,
          statusReasons: [],
          lines: [],
        },
      };

      await Promise.all(
        Array.from({ length: 20 }, () =>
          repository.upsertByScope({ ...base, marketplaceAccountId: accountId }),
        ),
      );
      await Promise.all(
        Array.from({ length: 20 }, () =>
          repository.upsertByScope({ ...base, marketplaceAccountId: null }),
        ),
      );

      assert.equal(
        await prisma!.financialStatementSnapshot.count({
          where: { userId, marketplaceAccountId: accountId, monthKey },
        }),
        1,
      );
      assert.equal(
        await prisma!.financialStatementSnapshot.count({
          where: { userId, marketplaceAccountId: null, monthKey },
        }),
        1,
      );
    });
  },
);
