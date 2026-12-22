import { Injectable } from "@nestjs/common";
import {
  FinancialStatementGranularity,
  FinancialStatementSnapshot,
  FinancialStatementStatus,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  FINANCIAL_STATEMENT_SOURCE_VERSION,
  FinancialStatementScope,
  FinancialStatementSnapshotData,
} from "./financial-statement.types";

@Injectable()
export class FinancialStatementSnapshotRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByScope(scope: FinancialStatementScope): Promise<FinancialStatementSnapshot | null> {
    return this.prisma.financialStatementSnapshot.findFirst({
      where: this.scopeWhere(scope),
    });
  }

  findMetadataForMonths(input: {
    userId: string;
    marketplaceAccountId?: string | null;
    monthKeys: Date[];
  }) {
    if (input.monthKeys.length === 0) return Promise.resolve([]);
    return this.prisma.financialStatementSnapshot.findMany({
      where: {
        userId: input.userId,
        marketplaceAccountId: input.marketplaceAccountId ?? null,
        monthKey: { in: input.monthKeys },
        granularity: FinancialStatementGranularity.MONTH,
        sourceVersion: FINANCIAL_STATEMENT_SOURCE_VERSION,
      },
      select: { monthKey: true, status: true, computedAt: true },
    });
  }

  async upsertByScope(
    data: FinancialStatementSnapshotData,
  ): Promise<FinancialStatementSnapshot> {
    const statementJson = data.statementJson as unknown as Prisma.InputJsonValue;
    const persistedData = {
      ...data,
      statementJson,
    };

    if (data.marketplaceAccountId) {
      return this.prisma.financialStatementSnapshot.upsert({
        where: {
          userId_marketplaceAccountId_monthKey_granularity_sourceVersion: {
            userId: data.userId,
            marketplaceAccountId: data.marketplaceAccountId,
            monthKey: data.monthKey,
            granularity:
              data.granularity ?? FinancialStatementGranularity.MONTH,
            sourceVersion:
              data.sourceVersion ?? FINANCIAL_STATEMENT_SOURCE_VERSION,
          },
        },
        create: persistedData,
        update: persistedData,
      });
    }

    try {
      return await this.prisma.financialStatementSnapshot.create({
        data: persistedData,
      });
    } catch (error) {
      if (!this.isAggregateScopeConflict(error)) {
        throw error;
      }

      const winner = await this.prisma.financialStatementSnapshot.findFirst({
        where: this.scopeWhere(data),
        select: { id: true },
      });
      if (!winner) {
        throw error;
      }

      return this.prisma.financialStatementSnapshot.update({
        where: { id: winner.id },
        data: persistedData,
      });
    }
  }

  async markStaleForMonth(input: {
    userId: string;
    marketplaceAccountId?: string | null;
    monthKey: Date;
  }): Promise<number> {
    const result = await this.prisma.financialStatementSnapshot.updateMany({
      where: {
        userId: input.userId,
        marketplaceAccountId: input.marketplaceAccountId ?? null,
        monthKey: input.monthKey,
        granularity: FinancialStatementGranularity.MONTH,
        sourceVersion: FINANCIAL_STATEMENT_SOURCE_VERSION,
        status: { not: FinancialStatementStatus.STALE },
      },
      data: { status: FinancialStatementStatus.STALE },
    });
    return result.count;
  }

  async markStaleForMonths(
    inputs: Array<{
      userId: string;
      marketplaceAccountId?: string | null;
      monthKey: Date;
    }>,
  ): Promise<number> {
    if (inputs.length === 0) return 0;

    const unique = new Map<string, {
      userId: string;
      marketplaceAccountId: string | null;
      monthKey: Date;
    }>();
    for (const input of inputs) {
      const marketplaceAccountId = input.marketplaceAccountId ?? null;
      unique.set(
        `${input.userId}|${marketplaceAccountId ?? ""}|${input.monthKey.toISOString()}`,
        {
          userId: input.userId,
          marketplaceAccountId,
          monthKey: input.monthKey,
        },
      );
    }

    const result = await this.prisma.financialStatementSnapshot.updateMany({
      where: {
        granularity: FinancialStatementGranularity.MONTH,
        sourceVersion: FINANCIAL_STATEMENT_SOURCE_VERSION,
        status: { not: FinancialStatementStatus.STALE },
        OR: [...unique.values()].map((input) => ({
          userId: input.userId,
          marketplaceAccountId: input.marketplaceAccountId,
          monthKey: input.monthKey,
        })),
      },
      data: { status: FinancialStatementStatus.STALE },
    });
    return result.count;
  }

  async markAllStaleForUser(userId: string): Promise<number> {
    const result = await this.prisma.financialStatementSnapshot.updateMany({
      where: {
        userId,
        status: { not: FinancialStatementStatus.STALE },
      },
      data: { status: FinancialStatementStatus.STALE },
    });
    return result.count;
  }

  private scopeWhere(scope: FinancialStatementScope) {
    return {
      userId: scope.userId,
      marketplaceAccountId: scope.marketplaceAccountId ?? null,
      monthKey: scope.monthKey,
      granularity: scope.granularity ?? FinancialStatementGranularity.MONTH,
      sourceVersion: scope.sourceVersion ?? FINANCIAL_STATEMENT_SOURCE_VERSION,
    };
  }

  private isAggregateScopeConflict(error: unknown): boolean {
    if (
      !(error instanceof Prisma.PrismaClientKnownRequestError) ||
      error.code !== "P2002"
    ) {
      return false;
    }

    const adapterError = error.meta?.driverAdapterError;
    const adapterCause =
      adapterError && typeof adapterError === "object"
        ? Reflect.get(adapterError, "cause")
        : undefined;
    const adapterConstraint =
      adapterCause && typeof adapterCause === "object"
        ? Reflect.get(adapterCause, "constraint")
        : undefined;
    const adapterFields =
      adapterConstraint && typeof adapterConstraint === "object"
        ? Reflect.get(adapterConstraint, "fields")
        : undefined;
    const adapterMessage =
      adapterCause && typeof adapterCause === "object"
        ? Reflect.get(adapterCause, "originalMessage")
        : undefined;
    const target = error.meta?.target ?? adapterFields;
    const normalizedTarget = Array.isArray(target)
      ? target.map((value) =>
          String(value).replace(/[^a-z0-9]/gi, "").toLowerCase(),
        )
      : [];
    return (
      target === "financial_statement_snapshot_all_accounts_key" ||
      (typeof adapterMessage === "string" &&
        adapterMessage.includes(
          'unique constraint "financial_statement_snapshot_all_accounts_key"',
        )) ||
      (normalizedTarget.length === 4 &&
        normalizedTarget.includes("userid") &&
        normalizedTarget.includes("monthkey") &&
        normalizedTarget.includes("granularity") &&
        normalizedTarget.includes("sourceversion"))
    );
  }
}
