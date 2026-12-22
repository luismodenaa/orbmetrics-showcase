import { BadRequestException, Injectable } from "@nestjs/common";
import {
  FinancialStatementGranularity,
  FinancialStatementSnapshot,
  FinancialStatementStatus,
  Marketplace,
} from "@prisma/client";
import { format } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { MarketplaceAccountScopeService } from "../marketplace-accounts/marketplace-account-scope.service";
import { OrderCostsQuery } from "../orders/order-costs.query";
import { SnapshotRepository } from "../snapshots/snapshot.repository";
import {
  DreLine,
  DreResponse,
  FINANCIAL_STATEMENT_SOURCE_VERSION,
  FinancialStatementJson,
  FinancialStatementSnapshotData,
} from "./financial-statement.types";
import { FinancialRepository } from "./financial.repository";
import { FinancialStatementSnapshotRepository } from "./financial-statement-snapshot.repository";

interface StatementPeriod {
  monthKey?: Date;
  periodStart: Date;
  periodEnd: Date;
}

interface DreQuery {
  companyId?: string;
  marketplace?: Marketplace;
  monthKey?: string;
  periodStart?: Date;
  periodEnd?: Date;
  marketplaceAccountId?: string;
  timezone?: string;
}

interface RecomputeInput {
  monthKey: string;
  marketplaceAccountId?: string | null;
  timezone?: string;
}

type StatementCalculation = Omit<
  FinancialStatementSnapshotData,
  "granularity" | "monthKey" | "sourceVersion"
>;

interface StatementSources {
  revenueRows: Awaited<ReturnType<SnapshotRepository["getDailyRevenue"]>>;
  adsSpend: number;
  cmvAndTaxes: Awaited<ReturnType<SnapshotRepository["getCmvAndTaxes"]>>;
  costs: { fees: number; shipping: number; accountTax: number };
  manualTotals: import("./financial-statement.types").ManualStatementTotals;
}

@Injectable()
export class FinancialStatementSnapshotService {
  constructor(
    private readonly statementRepository: FinancialStatementSnapshotRepository,
    private readonly financialRepository: FinancialRepository,
    private readonly snapshotRepository: SnapshotRepository,
    private readonly orderCostsQuery: OrderCostsQuery,
    private readonly scopeService: MarketplaceAccountScopeService,
  ) {}

  async getDre(userId: string, query: DreQuery): Promise<DreResponse> {
    const period = this.resolvePeriod(query);
    const timezone = query.timezone ?? "America/Sao_Paulo";
    const marketplaceAccountId = await this.resolveOptionalMarketplaceAccount(
      userId,
      query.marketplaceAccountId,
    );
    const hasAggregateScope = Boolean(query.companyId || query.marketplace);
    const accountIds =
      hasAggregateScope || marketplaceAccountId
        ? await this.scopeService.resolve(userId, {
            companyId: query.companyId,
            marketplace: query.marketplace,
            marketplaceAccountId: marketplaceAccountId ?? undefined,
          })
        : undefined;
    if (!period.monthKey || hasAggregateScope) {
      const data = await this.calculateStatement(
        userId,
        period,
        marketplaceAccountId,
        timezone,
        accountIds,
      );
      return this.toDreResponseFromCalculation(data);
    }

    const snapshot = await this.statementRepository.findByScope({
      userId,
      marketplaceAccountId,
      monthKey: period.monthKey,
      granularity: FinancialStatementGranularity.MONTH,
      sourceVersion: FINANCIAL_STATEMENT_SOURCE_VERSION,
    });

    if (
      await this.shouldRecomputeMonthlySnapshot(
        snapshot,
        userId,
        period,
        period.monthKey,
        marketplaceAccountId,
        timezone,
      )
    ) {
      const snapshot = await this.recomputeForPeriod(
        userId,
        period,
        period.monthKey,
        marketplaceAccountId,
        timezone,
      );
      return this.toDreResponse(snapshot);
    }

    return this.toDreResponse(snapshot);
  }

  /**
   * Stored monthly DRE for read-only consumers (customer MCP). It never
   * recomputes nor writes: a missing or stale snapshot is reported as such.
   */
  async getStoredMonthlyDre(
    userId: string,
    monthKey: string,
    marketplaceAccountId: string | null,
  ): Promise<DreResponse> {
    const period = this.periodFromMonthKey(monthKey);
    const snapshot = await this.statementRepository.findByScope({
      userId,
      marketplaceAccountId,
      monthKey: period.monthKey as Date,
      granularity: FinancialStatementGranularity.MONTH,
      sourceVersion: FINANCIAL_STATEMENT_SOURCE_VERSION,
    });
    return this.toDreResponse(snapshot);
  }

  async calculateStatementsReadOnly(
    userId: string,
    queries: Array<{
      periodStart: Date;
      periodEnd: Date;
    }>,
    options: {
      timezone: string;
      marketplace?: Marketplace;
      marketplaceAccountId?: string;
      accountIds?: string[];
      useSnapshotMetadata?: boolean;
    },
  ): Promise<DreResponse[]> {
    if (queries.length === 0) return [];
    const uniquePeriods: StatementPeriod[] = [];
    const periodIndex = new Map<string, number>();
    const queryIndexes = queries.map((query) => {
      const period = this.resolvePeriod(query);
      const key = `${period.periodStart.toISOString()}:${period.periodEnd.toISOString()}`;
      const existing = periodIndex.get(key);
      if (existing !== undefined) return existing;
      const index = uniquePeriods.length;
      uniquePeriods.push(period);
      periodIndex.set(key, index);
      return index;
    });
    const ranges = uniquePeriods.map((period) => ({
      dateFrom: period.periodStart,
      dateTo: period.periodEnd,
    }));
    const scope = {
      marketplace: options.marketplace,
      accountIds: options.accountIds,
    };
    const monthKeys = uniquePeriods.flatMap((period) =>
      period.monthKey ? [period.monthKey] : [],
    );
    const [revenue, ads, cmv, costs, manual, metadata] = await Promise.all([
      this.snapshotRepository.getDailyRevenueForPeriods(userId, scope, ranges),
      this.snapshotRepository.getAdSpendForPeriods(userId, scope, ranges),
      this.snapshotRepository.getCmvAndTaxesForPeriods(userId, scope, ranges),
      this.orderCostsQuery.getCostsForPeriods(
        userId,
        ranges,
        options.timezone,
        options.marketplace,
        options.accountIds,
      ),
      this.financialRepository.aggregateManualStatementTotalsForPeriods(
        userId,
        {
          accountIds: options.accountIds,
          marketplaceAccountId: options.marketplaceAccountId,
        },
        uniquePeriods.map((period) => ({
          periodStart: period.periodStart,
          periodEnd: period.periodEnd,
        })),
      ),
      options.useSnapshotMetadata && monthKeys.length > 0
        ? this.statementRepository.findMetadataForMonths({
            userId,
            marketplaceAccountId: options.marketplaceAccountId ?? null,
            monthKeys,
          })
        : Promise.resolve([]),
    ]);
    const metadataByMonth = new Map(
      metadata.map((row) => [row.monthKey.toISOString(), row]),
    );
    const computedAt = new Date();
    const statements = uniquePeriods.map((period, index) => {
      const response = this.toDreResponseFromCalculation(
        this.calculateStatementFromSources(
          userId,
          period,
          options.marketplaceAccountId ?? null,
          {
            revenueRows: revenue[index],
            adsSpend: ads[index],
            cmvAndTaxes: cmv[index],
            costs: costs[index],
            manualTotals: manual[index],
          },
          computedAt,
        ),
      );
      if (!options.useSnapshotMetadata || !period.monthKey) return response;
      const snapshotMetadata = metadataByMonth.get(period.monthKey.toISOString());
      return {
        ...response,
        status: snapshotMetadata?.status ?? "MISSING",
        computedAt: snapshotMetadata?.computedAt ?? null,
        shouldRecompute:
          !snapshotMetadata || snapshotMetadata.status === FinancialStatementStatus.STALE,
        recomputeReason: !snapshotMetadata
          ? "MISSING" as const
          : snapshotMetadata.status === FinancialStatementStatus.STALE
            ? "STALE" as const
            : null,
      };
    });
    return queryIndexes.map((index) => statements[index]);
  }

  async recompute(
    userId: string,
    input: RecomputeInput,
  ): Promise<FinancialStatementSnapshot> {
    const period = this.periodFromMonthKey(input.monthKey);
    const marketplaceAccountId = await this.resolveOptionalMarketplaceAccount(
      userId,
      input.marketplaceAccountId,
    );
    const timezone = input.timezone ?? "America/Sao_Paulo";
    return this.recomputeForPeriod(
      userId,
      period,
      period.monthKey,
      marketplaceAccountId,
      timezone,
    );
  }

  private async recomputeForPeriod(
    userId: string,
    period: Pick<StatementPeriod, "periodStart" | "periodEnd">,
    monthKey: Date,
    marketplaceAccountId: string | null,
    timezone: string,
  ): Promise<FinancialStatementSnapshot> {
    const calculation = await this.calculateStatement(
      userId,
      period,
      marketplaceAccountId,
      timezone,
    );

    const data: FinancialStatementSnapshotData = {
      ...calculation,
      monthKey,
      granularity: FinancialStatementGranularity.MONTH,
      sourceVersion: FINANCIAL_STATEMENT_SOURCE_VERSION,
    };

    return this.statementRepository.upsertByScope(data);
  }

  private isCurrentMonth(monthKey: Date, timezone: string): boolean {
    const currentMonthKey = format(toZonedTime(new Date(), timezone), "yyyy-MM");
    return monthKey.toISOString().slice(0, 7) === currentMonthKey;
  }

  private isFutureMonth(monthKey: Date, timezone: string): boolean {
    const currentMonthKey = format(toZonedTime(new Date(), timezone), "yyyy-MM");
    return monthKey.toISOString().slice(0, 7) > currentMonthKey;
  }

  private async shouldRecomputeMonthlySnapshot(
    snapshot: FinancialStatementSnapshot | null,
    userId: string,
    period: Pick<StatementPeriod, "periodStart" | "periodEnd">,
    monthKey: Date,
    marketplaceAccountId: string | null,
    timezone: string,
  ): Promise<boolean> {
    if (this.isCurrentMonth(monthKey, timezone)) return true;
    if (this.isFutureMonth(monthKey, timezone)) return false;
    if (!snapshot) return true;
    if (snapshot.status === FinancialStatementStatus.STALE) return true;
    if (snapshot.computedAt < this.monthClosedAt(monthKey, timezone)) return true;

    const accountIds = marketplaceAccountId ? [marketplaceAccountId] : undefined;
    const latestSourceUpdatedAt =
      await this.snapshotRepository.findLatestStatementSourceUpdatedAt(userId, {
        dateFrom: period.periodStart,
        dateTo: period.periodEnd,
        ...(accountIds ? { accountIds } : {}),
      });

    return latestSourceUpdatedAt !== null && latestSourceUpdatedAt > snapshot.computedAt;
  }

  private monthClosedAt(monthKey: Date, timezone: string): Date {
    const year = monthKey.getUTCFullYear();
    const monthIndex = monthKey.getUTCMonth();
    const month = String(monthIndex + 1).padStart(2, "0");
    const day = String(
      new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate(),
    ).padStart(2, "0");
    return fromZonedTime(`${year}-${month}-${day}T23:59:59.999`, timezone);
  }

  async markStaleForEntryDate(
    userId: string,
    date: Date,
    marketplaceAccountId?: string | null,
  ): Promise<void> {
    const monthKey = this.periodFromDate(date).monthKey;
    await Promise.all([
      marketplaceAccountId
        ? this.statementRepository.markStaleForMonth({
            userId,
            marketplaceAccountId,
            monthKey,
          })
        : Promise.resolve(0),
      this.statementRepository.markStaleForMonth({
        userId,
        marketplaceAccountId: null,
        monthKey,
      }),
    ]);
  }

  /** Marca DRE como STALE para cada escopo em `userId|marketplaceAccountId|YYYY-MM`. */
  async markStaleForStatementScopes(keys: Set<string>): Promise<void> {
    const scopes: Array<{
      userId: string;
      marketplaceAccountId: string | null;
      monthKey: Date;
    }> = [];

    for (const key of keys) {
      const parts = key.split("|");
      if (parts.length !== 3) continue;
      const [userId, accountIdStr, monthKeyStr] = parts;
      if (!/^\d{4}-\d{2}$/.test(monthKeyStr)) continue;
      const [yearRaw, monthRaw] = monthKeyStr.split("-");
      const monthKey = new Date(Date.UTC(Number(yearRaw), Number(monthRaw) - 1, 1, 0, 0, 0, 0));
      scopes.push({
        userId,
        marketplaceAccountId: accountIdStr === "" ? null : accountIdStr,
        monthKey,
      });
    }

    await this.statementRepository.markStaleForMonths(scopes);
  }

  monthKeyFromDate(date: Date): string {
    return date.toISOString().slice(0, 7);
  }

  nextMonthlyRun(date: Date, dayOfMonth: number): Date {
    return this.monthDate(date.getUTCFullYear(), date.getUTCMonth() + 1, dayOfMonth);
  }

  monthDate(year: number, monthIndex: number, dayOfMonth: number): Date {
    const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    const day = Math.min(dayOfMonth, lastDay);
    return new Date(Date.UTC(year, monthIndex, day, 0, 0, 0, 0));
  }

  private toDreResponse(snapshot: FinancialStatementSnapshot | null): DreResponse {
    if (!snapshot) {
      return {
        snapshot: null,
        kpis: {
          grossRevenue: 0,
          netRevenue: 0,
          contributionMargin: 0,
          operationalExpenses: 0,
          netProfit: 0,
          contributionMarginPercent: 0,
          netMarginPercent: 0,
        },
        lines: [],
        status: "MISSING",
        computedAt: null,
        shouldRecompute: true,
        recomputeReason: "MISSING",
      };
    }

    const statementJson = snapshot.statementJson as unknown as FinancialStatementJson;
    return {
      snapshot,
      kpis: {
        grossRevenue: snapshot.grossRevenue,
        netRevenue: snapshot.netRevenue,
        contributionMargin: snapshot.grossProfit,
        operationalExpenses: snapshot.operationalExpenses,
        netProfit: snapshot.netProfit,
        contributionMarginPercent: snapshot.contributionMarginPercent,
        netMarginPercent: snapshot.netMarginPercent,
      },
      lines: Array.isArray(statementJson.lines) ? statementJson.lines : [],
      status: snapshot.status,
      computedAt: snapshot.computedAt,
      shouldRecompute: snapshot.status === FinancialStatementStatus.STALE,
      recomputeReason:
        snapshot.status === FinancialStatementStatus.STALE ? "STALE" : null,
    };
  }

  private toDreResponseFromCalculation(data: StatementCalculation): DreResponse {
    return {
      snapshot: null,
      kpis: {
        grossRevenue: data.grossRevenue,
        netRevenue: data.netRevenue,
        contributionMargin: data.grossProfit,
        operationalExpenses: data.operationalExpenses,
        netProfit: data.netProfit,
        contributionMarginPercent: data.contributionMarginPercent,
        netMarginPercent: data.netMarginPercent,
      },
      lines: data.statementJson.lines,
      status: data.status,
      computedAt: data.computedAt,
      shouldRecompute: false,
      recomputeReason: null,
    };
  }

  private resolvePeriod(query: DreQuery): StatementPeriod {
    if (query.monthKey) return this.periodFromMonthKey(query.monthKey);
    if (query.periodStart && query.periodEnd) {
      if (query.periodStart > query.periodEnd) {
        throw new BadRequestException("periodStart não pode ser maior que periodEnd");
      }
      const startMonth = query.periodStart.toISOString().slice(0, 7);
      const endMonth = query.periodEnd.toISOString().slice(0, 7);
      if (startMonth === endMonth) return this.periodFromMonthKey(startMonth);
      return {
        periodStart: query.periodStart,
        periodEnd: query.periodEnd,
      };
    }
    if (query.periodStart) {
      return this.periodFromDate(query.periodStart);
    }
    return this.periodFromMonthKey(
      format(toZonedTime(new Date(), query.timezone ?? "America/Sao_Paulo"), "yyyy-MM"),
    );
  }

  private periodFromDate(date: Date): StatementPeriod {
    return this.periodFromMonthKey(date.toISOString().slice(0, 7));
  }

  private periodFromMonthKey(value: string): StatementPeriod {
    if (!/^\d{4}-\d{2}$/.test(value)) {
      throw new BadRequestException("monthKey deve estar no formato YYYY-MM");
    }
    const [yearRaw, monthRaw] = value.split("-");
    const year = Number(yearRaw);
    const month = Number(monthRaw);
    if (month < 1 || month > 12) {
      throw new BadRequestException("monthKey inválido");
    }
    const monthKey = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
    return {
      monthKey,
      periodStart: monthKey,
      periodEnd: new Date(
        Date.UTC(
          year,
          month,
          0,
          23,
          59,
          59,
          999,
        ),
      ),
    };
  }

  private async resolveOptionalMarketplaceAccount(
    userId: string,
    marketplaceAccountId: string | null | undefined,
  ): Promise<string | null> {
    if (!marketplaceAccountId) return null;
    await this.scopeService.resolve(userId, { marketplaceAccountId });
    return marketplaceAccountId;
  }

  private async calculateStatement(
    userId: string,
    period: Pick<StatementPeriod, "periodStart" | "periodEnd">,
    marketplaceAccountId: string | null,
    timezone: string,
    scopedAccountIds?: string[],
  ): Promise<StatementCalculation> {
    const accountIds = scopedAccountIds ??
      (marketplaceAccountId ? [marketplaceAccountId] : undefined);
    const filters = {
      dateFrom: period.periodStart,
      dateTo: period.periodEnd,
      ...(accountIds ? { accountIds } : {}),
    };

    const [
      revenueRows,
      adsSpend,
      cmvAndTaxes,
      marketplaceFees,
      shippingCosts,
      accountTaxes,
      manualTotals,
    ] = await Promise.all([
      this.snapshotRepository.getDailyRevenue(userId, filters),
      this.snapshotRepository.sumAdSpend(userId, filters),
      this.snapshotRepository.getCmvAndTaxes(userId, filters),
      this.orderCostsQuery.sumFees(
        userId,
        period.periodStart,
        period.periodEnd,
        timezone,
        undefined,
        accountIds,
      ),
      this.orderCostsQuery.sumShipping(
        userId,
        period.periodStart,
        period.periodEnd,
        timezone,
        undefined,
        accountIds,
      ),
      this.orderCostsQuery.sumAccountTax(
        userId,
        period.periodStart,
        period.periodEnd,
        timezone,
        undefined,
        accountIds,
      ),
      this.financialRepository.aggregateManualStatementTotals(userId, {
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        ...(accountIds ? { accountIds } : {}),
      }),
    ]);

    return this.calculateStatementFromSources(
      userId,
      period,
      marketplaceAccountId,
      {
        revenueRows,
        adsSpend,
        cmvAndTaxes,
        costs: {
          fees: marketplaceFees,
          shipping: shippingCosts,
          accountTax: accountTaxes,
        },
        manualTotals,
      },
      new Date(),
    );
  }

  private calculateStatementFromSources(
    userId: string,
    period: Pick<StatementPeriod, "periodStart" | "periodEnd">,
    marketplaceAccountId: string | null,
    sources: StatementSources,
    computedAt: Date,
  ): StatementCalculation {
    const { revenueRows, adsSpend, cmvAndTaxes, manualTotals } = sources;
    const marketplaceFees = sources.costs.fees;
    const shippingCosts = sources.costs.shipping;
    const accountTaxes = sources.costs.accountTax;
    const grossRevenue = this.round(
      revenueRows.reduce((sum, row) => sum + row.revenue, 0),
    );
    const salesDeductions = manualTotals.salesDeductions;
    const otherIncome = 0;
    const revenueManualIncome = manualTotals.manualIncome;
    const netRevenue = this.round(
      grossRevenue - salesDeductions + revenueManualIncome,
    );
    const cogs = this.round(cmvAndTaxes.cmv + manualTotals.cogs);
    const taxes = this.round(accountTaxes + cmvAndTaxes.taxes + manualTotals.taxes);
    const otherExpenses = manualTotals.otherExpenses;
    const variableCosts = this.round(
      marketplaceFees + shippingCosts + adsSpend + cogs + taxes + otherExpenses,
    );
    const grossProfit = this.round(netRevenue - variableCosts);
    const operationalExpenses = manualTotals.operationalExpenses;
    const financialExpenses = manualTotals.financialExpenses;
    const importedAdjustments = manualTotals.importedAdjustments;
    const netProfit = this.round(
      grossProfit -
        operationalExpenses -
        financialExpenses +
        otherIncome +
        importedAdjustments,
    );
    const contributionMarginPercent = this.percent(grossProfit, netRevenue);
    const netMarginPercent = this.percent(netProfit, netRevenue);
    const statusReasons = this.statusReasons(cmvAndTaxes.hasAllCostData);
    const status =
      statusReasons.length > 0
        ? FinancialStatementStatus.PARTIAL
        : FinancialStatementStatus.COMPLETE;
    const statementJson = this.buildStatementJson({
      grossRevenue,
      salesDeductions,
      netRevenue,
      marketplaceFees,
      shippingCosts,
      adsSpend,
      cogs,
      taxes,
      grossProfit,
      operationalExpenses,
      financialExpenses,
      otherIncome,
      otherExpenses,
      importedAdjustments,
      netProfit,
      statusReasons,
    });

    return {
      userId,
      marketplaceAccountId,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      status,
      computedAt,
      grossRevenue,
      salesDeductions,
      netRevenue,
      marketplaceFees,
      shippingCosts,
      adsSpend,
      cogs,
      taxes,
      grossProfit,
      operationalExpenses,
      financialExpenses,
      otherIncome,
      otherExpenses,
      manualIncome: manualTotals.manualIncome,
      manualExpenses: manualTotals.manualExpenses,
      importedAdjustments,
      netProfit,
      contributionMarginPercent,
      netMarginPercent,
      statementJson,
    };
  }

  private buildStatementJson(input: {
    grossRevenue: number;
    salesDeductions: number;
    netRevenue: number;
    marketplaceFees: number;
    shippingCosts: number;
    adsSpend: number;
    cogs: number;
    taxes: number;
    grossProfit: number;
    operationalExpenses: number;
    financialExpenses: number;
    otherIncome: number;
    otherExpenses: number;
    importedAdjustments: number;
    netProfit: number;
    statusReasons: string[];
  }): FinancialStatementJson {
    const line = (
      key: string,
      label: string,
      amount: number,
      level: number,
      kind: DreLine["kind"],
      children?: DreLine[],
    ): DreLine => ({
      key,
      label,
      amount: this.round(amount),
      percentOfRevenue: this.percent(amount, input.netRevenue),
      level,
      kind,
      ...(children ? { children } : {}),
    });

    const variableCostLines = [
      line("marketplaceFees", "Taxas de marketplace", input.marketplaceFees, 2, "line"),
      line("shippingCosts", "Frete e logística", input.shippingCosts, 2, "line"),
      line("adsSpend", "Publicidade e Ads", input.adsSpend, 2, "line"),
      line("cogs", "CMV", input.cogs, 2, "line"),
      line("taxes", "Impostos", input.taxes, 2, "line"),
      line("otherExpenses", "Outras despesas variáveis", input.otherExpenses, 2, "line"),
    ];

    return {
      sourceVersion: FINANCIAL_STATEMENT_SOURCE_VERSION,
      statusReasons: input.statusReasons,
      lines: [
        line("grossRevenue", "Receita Bruta", input.grossRevenue, 0, "line"),
        line("salesDeductions", "Deduções", -input.salesDeductions, 0, "line"),
        line("netRevenue", "Receita Líquida", input.netRevenue, 0, "total"),
        line(
          "variableCosts",
          "Custos Variáveis",
          -variableCostLines.reduce((sum, row) => sum + row.amount, 0),
          0,
          "section",
          variableCostLines.map((row) => ({ ...row, amount: -row.amount })),
        ),
        line("grossProfit", "Margem de Contribuição", input.grossProfit, 0, "total"),
        line("operationalExpenses", "Despesas Operacionais", -input.operationalExpenses, 0, "line"),
        line("financialExpenses", "Despesas Financeiras", -input.financialExpenses, 0, "line"),
        line("otherIncome", "Outras Receitas", input.otherIncome, 0, "line"),
        line("importedAdjustments", "Ajustes Importados", input.importedAdjustments, 0, "line"),
        line("netProfit", "Resultado Líquido", input.netProfit, 0, "total"),
      ],
    };
  }

  private statusReasons(hasAllCostData: boolean): string[] {
    return hasAllCostData ? [] : ["CMV_INCOMPLETO"];
  }

  private percent(value: number, base: number): number {
    if (base === 0) return 0;
    return this.round((value / base) * 100);
  }

  private round(value: number): number {
    return Math.round(value * 100) / 100;
  }
}
