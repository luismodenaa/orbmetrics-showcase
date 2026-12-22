import { BadRequestException, Injectable } from "@nestjs/common";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { MarketplaceAccountScopeService } from "../marketplace-accounts/marketplace-account-scope.service";
import type { DreLine } from "./financial-statement.types";
import { FinancialRepository } from "./financial.repository";
import { FinancialStatementSnapshotService } from "./financial-statement-snapshot.service";
import type {
  FinancialOverviewExpenseGroup,
  FinancialOverviewQueryInput,
  FinancialOverviewResponse,
  FinancialOverviewAttentionResponse,
  FinancialOverviewSeriesPoint,
} from "./financial-overview.types";

const DAY_MS = 86_400_000;
const MAX_SERIES_POINTS = 8;

@Injectable()
export class FinancialOverviewQuery {
  constructor(
    private readonly statementService: FinancialStatementSnapshotService,
    private readonly financialRepository: FinancialRepository,
    private readonly scopeService: MarketplaceAccountScopeService,
  ) {}

  async execute(
    userId: string,
    input: FinancialOverviewQueryInput,
  ): Promise<FinancialOverviewResponse> {
    if (input.periodStart > input.periodEnd) {
      throw new BadRequestException("periodStart não pode ser maior que periodEnd");
    }

    const timezone = input.timezone ?? "America/Sao_Paulo";
    const previous = this.previousPeriod(input.periodStart, input.periodEnd);
    const scope = {
      companyId: input.companyId,
      marketplace: input.marketplace,
      marketplaceAccountId: input.marketplaceAccountId,
    };
    const hasScopedAccounts = Boolean(
      input.companyId || input.marketplace || input.marketplaceAccountId,
    );
    const accountIds = hasScopedAccounts
      ? await this.scopeService.resolve(userId, scope)
      : undefined;
    const buckets = this.buildSeriesBuckets(input.periodStart, input.periodEnd);
    const [currentStatement, previousStatement, ...bucketStatements] =
      await this.statementService.calculateStatementsReadOnly(
        userId,
        [
          { periodStart: input.periodStart, periodEnd: input.periodEnd },
          { periodStart: previous.start, periodEnd: previous.end },
          ...buckets,
        ],
        {
          timezone,
          marketplace: input.marketplace,
          marketplaceAccountId: input.marketplaceAccountId,
          accountIds,
          useSnapshotMetadata: !input.companyId && !input.marketplace,
        },
      );

    const series: FinancialOverviewSeriesPoint[] = bucketStatements.map(
      (statement, index) => {
        const bucket = buckets[index];
        return {
          ...bucket,
          netRevenue: statement.kpis.netRevenue,
          expenses: this.round(
            statement.kpis.netRevenue - statement.kpis.netProfit,
          ),
          netProfit: statement.kpis.netProfit,
        };
      },
    );

    return {
      period: {
        start: input.periodStart,
        end: input.periodEnd,
        previousStart: previous.start,
        previousEnd: previous.end,
      },
      kpis: {
        netRevenue: currentStatement.kpis.netRevenue,
        contributionMargin: currentStatement.kpis.contributionMargin,
        operationalExpenses: currentStatement.kpis.operationalExpenses,
        netProfit: currentStatement.kpis.netProfit,
        netMarginPercent: currentStatement.kpis.netMarginPercent,
        netRevenueDelta: this.percentDelta(
          currentStatement.kpis.netRevenue,
          previousStatement.kpis.netRevenue,
        ),
        contributionMarginDelta: this.percentDelta(
          currentStatement.kpis.contributionMargin,
          previousStatement.kpis.contributionMargin,
        ),
        operationalExpensesDelta: this.percentDelta(
          currentStatement.kpis.operationalExpenses,
          previousStatement.kpis.operationalExpenses,
        ),
        netProfitDelta: this.percentDelta(
          currentStatement.kpis.netProfit,
          previousStatement.kpis.netProfit,
        ),
      },
      series,
      expenseComposition: this.expenseComposition(currentStatement.lines),
      statement: {
        status: currentStatement.status,
        computedAt: currentStatement.computedAt,
      },
    };
  }

  async executeAttention(
    userId: string,
    input: FinancialOverviewQueryInput,
  ): Promise<FinancialOverviewAttentionResponse> {
    if (input.periodStart > input.periodEnd) {
      throw new BadRequestException("periodStart não pode ser maior que periodEnd");
    }
    const hasScopedAccounts = Boolean(
      input.companyId || input.marketplace || input.marketplaceAccountId,
    );
    const accountIds = hasScopedAccounts
      ? await this.scopeService.resolve(userId, {
          companyId: input.companyId,
          marketplace: input.marketplace,
          marketplaceAccountId: input.marketplaceAccountId,
        })
      : undefined;
    const today = this.todayKey(input.timezone ?? "America/Sao_Paulo");
    return this.financialRepository.findOverviewAttention(userId, {
      accountIds,
      today,
      upcomingEnd: new Date(today.getTime() + 30 * DAY_MS),
    });
  }

  private previousPeriod(start: Date, end: Date): { start: Date; end: Date } {
    const days = Math.floor((end.getTime() - start.getTime()) / DAY_MS) + 1;
    const previousEnd = new Date(start.getTime() - DAY_MS);
    return {
      start: new Date(previousEnd.getTime() - (days - 1) * DAY_MS),
      end: previousEnd,
    };
  }

  private buildSeriesBuckets(
    start: Date,
    end: Date,
  ): Array<{ periodStart: Date; periodEnd: Date }> {
    const totalDays = Math.floor((end.getTime() - start.getTime()) / DAY_MS) + 1;
    const bucketDays = Math.max(1, Math.ceil(totalDays / MAX_SERIES_POINTS));
    const buckets: Array<{ periodStart: Date; periodEnd: Date }> = [];

    for (let offset = 0; offset < totalDays; offset += bucketDays) {
      const periodStart = new Date(start.getTime() + offset * DAY_MS);
      const lastOffset = Math.min(totalDays - 1, offset + bucketDays - 1);
      const periodEnd = new Date(start.getTime() + lastOffset * DAY_MS);
      buckets.push({ periodStart, periodEnd });
    }

    return buckets;
  }

  private expenseComposition(lines: DreLine[]): FinancialOverviewExpenseGroup[] {
    const variableCosts = lines.find((line) => line.key === "variableCosts");
    const baseLines = [
      ...(variableCosts?.children ?? []),
      ...lines.filter((line) =>
        ["operationalExpenses", "financialExpenses"].includes(line.key),
      ),
    ]
      .map((line) => ({
        key: line.key,
        label: line.label,
        amount: Math.abs(line.amount),
      }))
      .filter((line) => line.amount > 0)
      .sort((a, b) => b.amount - a.amount);
    const total = baseLines.reduce((sum, line) => sum + line.amount, 0);

    return baseLines.map((line) => ({
      ...line,
      amount: this.round(line.amount),
      percent: total > 0 ? this.round((line.amount / total) * 100) : 0,
    }));
  }

  private todayKey(timezone: string): Date {
    const key = format(toZonedTime(new Date(), timezone), "yyyy-MM-dd");
    return new Date(`${key}T00:00:00.000Z`);
  }

  private percentDelta(current: number, previous: number): number | null {
    if (previous === 0) return current === 0 ? 0 : null;
    return this.round(((current - previous) / Math.abs(previous)) * 100);
  }

  private round(value: number): number {
    return Math.round(value * 100) / 100;
  }
}
