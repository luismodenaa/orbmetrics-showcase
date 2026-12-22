import { Injectable } from "@nestjs/common";
import {
  FinancialCategory,
  FinancialDreGroup,
  FinancialEntryOrigin,
  FinancialEntryStatus,
  FinancialEntryType,
  Prisma,
} from "@prisma/client";
import type { FinancialRecurrence } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  CreateFinancialCategoryData,
  CreateFinancialEntryData,
  CreateFinancialRecurrenceData,
  FinancialCategoryFilters,
  FinancialEntryFilters,
  FinancialEntrySummary,
  FinancialOverviewAttention,
  FinancialOverviewAttentionFilters,
  FinancialRecurrenceMaterializationUpdate,
  FinancialRecurrenceFilters,
  FinancialRecurrenceWithCategory,
  GeneratedFinancialEntryData,
  IFinancialRepository,
  PaginatedFinancialEntries,
  UpdateFinancialCategoryData,
  UpdateFinancialEntryData,
  UpdateFinancialRecurrenceData,
} from "./interfaces/i-financial.repository";
import { ManualStatementTotals } from "./financial-statement.types";

@Injectable()
export class FinancialRepository implements IFinancialRepository {
  constructor(private readonly prisma: PrismaService) {}

  async ensureSystemCategories(data: CreateFinancialCategoryData[]): Promise<void> {
    const names = data.map((category) => category.name);
    const existing = await this.prisma.financialCategory.findMany({
      where: { userId: null, name: { in: names } },
      select: { name: true },
    });
    const existingNames = new Set(existing.map((category) => category.name));
    const missing = data.filter((category) => !existingNames.has(category.name));
    if (missing.length === 0) return;

    await this.prisma.financialCategory.createMany({
      data: missing.map((category) => ({
        ...category,
        isSystem: true,
        userId: null,
      })),
      skipDuplicates: true,
    });
  }

  findCategories(
    userId: string,
    filters: FinancialCategoryFilters,
  ): Promise<Array<FinancialCategory & { _count: { entries: number; recurrences: number } }>> {
    return this.findCategoriesWithUserScopedUsage(userId, filters);
  }

  private async findCategoriesWithUserScopedUsage(
    userId: string,
    filters: FinancialCategoryFilters,
  ): Promise<Array<FinancialCategory & { _count: { entries: number; recurrences: number } }>> {
    const categories = await this.prisma.financialCategory.findMany({
      where: {
        OR: [{ userId }, { userId: null }],
        ...(filters.type ? { type: filters.type } : {}),
        ...(filters.active !== undefined ? { active: filters.active } : {}),
      },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });

    const categoryIds = categories.map((category) => category.id);
    if (categoryIds.length === 0) return [];

    const [entryCounts, recurrenceCounts] = await Promise.all([
      this.prisma.financialEntry.groupBy({
        by: ["categoryId"],
        where: { userId, categoryId: { in: categoryIds } },
        _count: { _all: true },
      }),
      this.prisma.financialRecurrence.groupBy({
        by: ["categoryId"],
        where: { userId, categoryId: { in: categoryIds } },
        _count: { _all: true },
      }),
    ]);

    const entriesByCategory = new Map(
      entryCounts.map((row) => [row.categoryId, row._count._all]),
    );
    const recurrencesByCategory = new Map(
      recurrenceCounts.map((row) => [row.categoryId, row._count._all]),
    );

    return categories.map((category) => ({
      ...category,
      _count: {
        entries: entriesByCategory.get(category.id) ?? 0,
        recurrences: recurrencesByCategory.get(category.id) ?? 0,
      },
    }));
  }

  findCategoryForUser(
    userId: string,
    categoryId: string,
  ): Promise<FinancialCategory | null> {
    return this.prisma.financialCategory.findFirst({
      where: { id: categoryId, OR: [{ userId }, { userId: null }] },
    });
  }

  findCategoryByNameForUser(
    userId: string,
    name: string,
  ): Promise<FinancialCategory | null> {
    return this.prisma.financialCategory.findFirst({
      where: {
        name: { equals: name, mode: "insensitive" },
        OR: [{ userId }, { userId: null }],
      },
    });
  }

  createCategory(data: CreateFinancialCategoryData): Promise<FinancialCategory> {
    return this.prisma.financialCategory.create({ data });
  }

  updateCategory(
    id: string,
    data: UpdateFinancialCategoryData,
  ): Promise<FinancialCategory> {
    return this.prisma.financialCategory.update({ where: { id }, data });
  }

  async deleteCategory(id: string): Promise<void> {
    await this.prisma.financialCategory.delete({ where: { id } });
  }

  async countCategoryUsage(categoryId: string): Promise<number> {
    const [entries, recurrences] = await Promise.all([
      this.prisma.financialEntry.count({ where: { categoryId } }),
      this.prisma.financialRecurrence.count({ where: { categoryId } }),
    ]);
    return entries + recurrences;
  }

  async findEntries(
    userId: string,
    filters: FinancialEntryFilters,
  ): Promise<PaginatedFinancialEntries> {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 50;
    const where = this.buildEntryWhere(userId, filters);
    const skip = (page - 1) * limit;

    const [rows, total, summaryRows, pendingCount] = await Promise.all([
      this.prisma.financialEntry.findMany({
        where,
        include: { category: true },
        orderBy: [{ competenceDate: "desc" }, { createdAt: "desc" }],
        skip,
        take: limit,
      }),
      this.prisma.financialEntry.count({ where }),
      this.prisma.financialEntry.groupBy({
        by: ["type"],
        where,
        _sum: { amount: true },
      }),
      this.prisma.financialEntry.count({
        where: { ...where, status: FinancialEntryStatus.PENDING },
      }),
    ]);

    const summary = this.buildSummary(summaryRows, total, pendingCount);

    return {
      rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      summary,
    };
  }

  async findOverviewAttention(
    userId: string,
    filters: FinancialOverviewAttentionFilters,
  ): Promise<FinancialOverviewAttention> {
    const accountScope = filters.accountIds
      ? { marketplaceAccountId: { in: filters.accountIds } }
      : {};
    const [overdueEntries, upcomingEntries, pausedRecurrences, endingRecurrences, upcoming] =
      await Promise.all([
        this.prisma.financialEntry.count({
          where: {
            userId,
            ...accountScope,
            status: FinancialEntryStatus.PENDING,
            dueDate: { lt: filters.today },
          },
        }),
        this.prisma.financialEntry.count({
          where: {
            userId,
            ...accountScope,
            status: FinancialEntryStatus.PENDING,
            dueDate: { gte: filters.today, lte: filters.upcomingEnd },
          },
        }),
        this.prisma.financialRecurrence.count({
          where: {
            userId,
            ...accountScope,
            active: false,
            OR: [{ endDate: null }, { endDate: { gte: filters.today } }],
          },
        }),
        this.prisma.financialRecurrence.count({
          where: {
            userId,
            ...accountScope,
            active: true,
            endDate: { gte: filters.today, lte: filters.upcomingEnd },
          },
        }),
        this.prisma.financialEntry.findMany({
          where: {
            userId,
            ...accountScope,
            status: FinancialEntryStatus.PENDING,
            dueDate: { not: null, lte: filters.upcomingEnd },
          },
          select: {
            id: true,
            description: true,
            amount: true,
            dueDate: true,
            type: true,
            category: { select: { id: true, name: true } },
          },
          orderBy: { dueDate: "asc" },
          take: 6,
        }),
      ]);

    return {
      overdueEntries,
      upcomingEntries,
      pausedRecurrences,
      endingRecurrences,
      upcoming: upcoming.flatMap((entry) =>
        entry.dueDate ? [{ ...entry, dueDate: entry.dueDate }] : [],
      ),
    };
  }

  async aggregateManualStatementTotals(
    userId: string,
    filters: Required<Pick<FinancialEntryFilters, "periodStart" | "periodEnd">> &
      Pick<FinancialEntryFilters, "marketplaceAccountId" | "accountIds">,
  ): Promise<ManualStatementTotals> {
    const rows = await this.prisma.financialEntry.findMany({
      where: {
        userId,
        status: { not: FinancialEntryStatus.CANCELLED },
        ...(filters.accountIds
          ? { marketplaceAccountId: { in: filters.accountIds } }
          : filters.marketplaceAccountId
          ? { marketplaceAccountId: filters.marketplaceAccountId }
          : {}),
        competenceDate: {
          gte: filters.periodStart,
          lte: filters.periodEnd,
        },
      },
      select: {
        type: true,
        origin: true,
        amount: true,
        category: { select: { dreGroup: true } },
      },
    });

    return this.summarizeManualStatementRows(rows);
  }

  async aggregateManualStatementTotalsForPeriods(
    userId: string,
    filters: Pick<FinancialEntryFilters, "marketplaceAccountId" | "accountIds">,
    periods: Array<{ periodStart: Date; periodEnd: Date }>,
  ): Promise<ManualStatementTotals[]> {
    if (periods.length === 0) return [];
    if (filters.accountIds?.length === 0) {
      return periods.map(() => this.summarizeManualStatementRows([]));
    }
    const periodStart = periods.reduce(
      (earliest, period) => period.periodStart < earliest ? period.periodStart : earliest,
      periods[0].periodStart,
    );
    const periodEnd = periods.reduce(
      (latest, period) => period.periodEnd > latest ? period.periodEnd : latest,
      periods[0].periodEnd,
    );
    const rows = await this.prisma.financialEntry.findMany({
      where: {
        userId,
        status: { not: FinancialEntryStatus.CANCELLED },
        ...(filters.accountIds
          ? { marketplaceAccountId: { in: filters.accountIds } }
          : filters.marketplaceAccountId
            ? { marketplaceAccountId: filters.marketplaceAccountId }
            : {}),
        competenceDate: { gte: periodStart, lte: periodEnd },
      },
      select: {
        type: true,
        origin: true,
        amount: true,
        competenceDate: true,
        category: { select: { dreGroup: true } },
      },
    });
    return periods.map((period) =>
      this.summarizeManualStatementRows(
        rows.filter(
          (row) =>
            row.competenceDate >= period.periodStart &&
            row.competenceDate <= period.periodEnd,
        ),
      ),
    );
  }

  private summarizeManualStatementRows(
    rows: Array<{
      type: FinancialEntryType;
      origin: FinancialEntryOrigin;
      amount: number;
      category: { dreGroup: FinancialDreGroup };
    }>,
  ): ManualStatementTotals {
    const totals: ManualStatementTotals = {
      salesDeductions: 0,
      operationalExpenses: 0,
      financialExpenses: 0,
      otherIncome: 0,
      otherExpenses: 0,
      manualIncome: 0,
      manualExpenses: 0,
      importedAdjustments: 0,
      cogs: 0,
      taxes: 0,
    };

    for (const row of rows) {
      const group = row.category.dreGroup;
      const amount = row.amount;

      if (row.type === FinancialEntryType.REVENUE) {
        if (group === FinancialDreGroup.DEDUCTION) {
          totals.salesDeductions += amount;
        } else if (group === FinancialDreGroup.OTHER) {
          totals.manualIncome += amount;
          totals.otherIncome += amount;
        } else {
          totals.manualIncome += amount;
        }
        continue;
      }

      if (row.origin === FinancialEntryOrigin.IMPORTED) {
        totals.importedAdjustments += amount;
      }

      totals.manualExpenses += amount;
      if (group === FinancialDreGroup.COGS) {
        totals.cogs += amount;
      } else if (group === FinancialDreGroup.FINANCIAL_EXPENSE) {
        totals.financialExpenses += amount;
      } else if (group === FinancialDreGroup.OPERATING_EXPENSE) {
        totals.operationalExpenses += amount;
      } else {
        totals.otherExpenses += amount;
      }
    }

    return this.roundManualTotals(totals);
  }

  findEntryForUser(userId: string, id: string) {
    return this.prisma.financialEntry.findFirst({ where: { id, userId } });
  }

  createEntry(data: CreateFinancialEntryData) {
    return this.prisma.financialEntry.create({
      data,
      include: { category: true },
    });
  }

  updateEntry(id: string, data: UpdateFinancialEntryData) {
    return this.prisma.financialEntry.update({
      where: { id },
      data,
      include: { category: true },
    });
  }

  async deleteEntry(id: string): Promise<void> {
    await this.prisma.financialEntry.delete({ where: { id } });
  }

  findRecurrences(
    userId: string,
    filters: FinancialRecurrenceFilters,
  ): Promise<FinancialRecurrenceWithCategory[]> {
    return this.prisma.financialRecurrence.findMany({
      where: {
        userId,
        ...(filters.active !== undefined ? { active: filters.active } : {}),
        ...(filters.marketplaceAccountId
          ? { marketplaceAccountId: filters.marketplaceAccountId }
          : {}),
        ...(filters.type ? { type: filters.type } : {}),
        ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
        ...(filters.search
          ? {
              OR: [
                { description: { contains: filters.search, mode: "insensitive" } },
                { category: { is: { name: { contains: filters.search, mode: "insensitive" } } } },
              ],
            }
          : {}),
      },
      include: { category: true },
      orderBy: [{ active: "desc" }, { nextRunAt: "asc" }],
    });
  }

  findDueRecurrences(
    asOf: Date,
    userId?: string,
  ): Promise<FinancialRecurrence[]> {
    return this.prisma.financialRecurrence.findMany({
      where: {
        active: true,
        ...(userId ? { userId } : {}),
        nextRunAt: { lte: asOf },
      },
      orderBy: [{ userId: "asc" }, { nextRunAt: "asc" }],
    });
  }

  findRecurrenceForUser(userId: string, id: string) {
    return this.prisma.financialRecurrence.findFirst({ where: { id, userId } });
  }

  createRecurrence(data: CreateFinancialRecurrenceData) {
    return this.prisma.financialRecurrence.create({
      data,
      include: { category: true },
    });
  }

  updateRecurrence(id: string, data: UpdateFinancialRecurrenceData) {
    return this.prisma.financialRecurrence.update({
      where: { id },
      data,
      include: { category: true },
    });
  }

  async deleteRecurrence(id: string): Promise<void> {
    await this.prisma.financialRecurrence.delete({ where: { id } });
  }

  async createGeneratedEntryIfMissing(
    data: GeneratedFinancialEntryData,
  ): Promise<boolean> {
    const count = await this.createGeneratedEntriesIfMissing([data]);
    return count > 0;
  }

  async createGeneratedEntriesIfMissing(
    data: GeneratedFinancialEntryData[],
  ): Promise<number> {
    if (data.length === 0) return 0;

    const result = await this.prisma.financialEntry.createMany({
      data,
      skipDuplicates: true,
    });
    return result.count;
  }

  async updateRecurrenceMaterializationStates(
    updates: FinancialRecurrenceMaterializationUpdate[],
  ): Promise<void> {
    if (updates.length === 0) return;

    const grouped = new Map<string, FinancialRecurrenceMaterializationUpdate[]>();
    for (const update of updates) {
      const key = `${update.active ? "1" : "0"}|${update.nextRunAt.toISOString()}`;
      const bucket = grouped.get(key);
      if (bucket) bucket.push(update);
      else grouped.set(key, [update]);
    }

    await this.prisma.$transaction(
      [...grouped.values()].map((bucket) => {
        const first = bucket[0];
        return this.prisma.financialRecurrence.updateMany({
          where: { id: { in: bucket.map((update) => update.id) } },
          data: {
            nextRunAt: first.nextRunAt,
            active: first.active,
          },
        });
      }),
    );
  }

  private buildEntryWhere(
    userId: string,
    filters: FinancialEntryFilters,
  ): Prisma.FinancialEntryWhereInput {
    return {
      userId,
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.status
        ? { status: filters.status }
        : { status: { not: FinancialEntryStatus.CANCELLED } }),
      ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
      ...(filters.dreGroup ? { category: { is: { dreGroup: filters.dreGroup } } } : {}),
      ...(filters.accountIds
        ? { marketplaceAccountId: { in: filters.accountIds } }
        : filters.marketplaceAccountId
        ? { marketplaceAccountId: filters.marketplaceAccountId }
        : filters.marketplace
          ? { marketplaceAccount: { is: { marketplace: filters.marketplace } } }
          : {}),
      ...(filters.origin ? { origin: filters.origin } : {}),
      ...(filters.search
        ? {
            OR: [
              { description: { contains: filters.search, mode: "insensitive" } },
              { notes: { contains: filters.search, mode: "insensitive" } },
              { category: { is: { name: { contains: filters.search, mode: "insensitive" } } } },
            ],
          }
        : {}),
      ...(filters.periodStart || filters.periodEnd
        ? {
            competenceDate: {
              ...(filters.periodStart ? { gte: filters.periodStart } : {}),
              ...(filters.periodEnd ? { lte: filters.periodEnd } : {}),
            },
          }
        : {}),
    };
  }

  private buildSummary(
    rows: Array<{ type: FinancialEntryType; _sum: { amount: number | null } }>,
    count: number,
    pendingCount: number,
  ): FinancialEntrySummary {
    let totalRevenue = 0;
    let totalExpenses = 0;
    let adjustments = 0;

    for (const row of rows) {
      const amount = row._sum.amount ?? 0;
      if (row.type === FinancialEntryType.REVENUE) totalRevenue += amount;
      if (
        row.type === FinancialEntryType.EXPENSE ||
        row.type === FinancialEntryType.WITHDRAWAL
      ) {
        totalExpenses += amount;
      }
      if (row.type === FinancialEntryType.ADJUSTMENT) adjustments += amount;
    }

    const round = (value: number) => Math.round(value * 100) / 100;
    return {
      salesRevenue: 0,
      marketplaceContributionAfterAds: 0,
      manualRevenue: round(totalRevenue),
      totalRevenue: round(totalRevenue),
      totalExpenses: round(totalExpenses),
      balance: round(totalRevenue - totalExpenses + adjustments),
      count,
      pendingCount,
    };
  }

  private roundManualTotals(totals: ManualStatementTotals): ManualStatementTotals {
    const round = (value: number) => Math.round(value * 100) / 100;
    return {
      salesDeductions: round(totals.salesDeductions),
      operationalExpenses: round(totals.operationalExpenses),
      financialExpenses: round(totals.financialExpenses),
      otherIncome: round(totals.otherIncome),
      otherExpenses: round(totals.otherExpenses),
      manualIncome: round(totals.manualIncome),
      manualExpenses: round(totals.manualExpenses),
      importedAdjustments: round(totals.importedAdjustments),
      cogs: round(totals.cogs),
      taxes: round(totals.taxes),
    };
  }
}
