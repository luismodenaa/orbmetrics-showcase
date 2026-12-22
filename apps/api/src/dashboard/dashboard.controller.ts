import {
  Controller,
  ForbiddenException,
  Get,
  ParseEnumPipe,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { DashboardService } from "./dashboard.service";
import { JwtAuthGuard } from "../auth/auth.guard";
import { PermissionGuard } from "../common/permission.guard";
import { Permissions } from "../common/permissions.decorator";
import {
  getScreenPermission,
  hasScreenPermission,
} from "../common/permissions.types";
import {
  DashboardPeriod,
  DASHBOARD_PERIOD_VALUES,
  type DashboardAbcMetric,
} from "@orbmetrics/core/dashboard-analytics/interfaces/i-dashboard.service";
import { resolveFiltersDateRange } from "@orbmetrics/core/dashboard-analytics/dashboard.helpers";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { RequiresBillingFeature } from "../common/billing-feature.decorator";
import { RevenueForecastFiltersDto } from "./dto/revenue-forecast-filters.dto";

@Controller("dashboard")
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequiresBillingFeature(BILLING_FEATURES.CORE_ANALYTICS)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get("revenue-forecast")
  @Permissions({ screen: "dashboard.overview", access: "read" })
  async revenueForecast(
    @Request() req: any,
    @Query() filters: RevenueForecastFiltersDto,
  ) {
    if (req.user.isMember &&
      getScreenPermission(req.user.permissions, "dashboard.overview")
        ?.hiddenMetrics?.includes("revenue")) {
      throw new ForbiddenException("Faturamento indisponível para esta função");
    }
    return this.dashboardService.getRevenueForecast(
      req.user.ownerId ?? req.user.id,
      { ...filters, timezone: req.user.timezone ?? "America/Sao_Paulo" },
    );
  }

  /**
   * GET /dashboard/overview?period=1d&marketplace=MERCADO_LIVRE
   * Retorna KPIs, chartData, topItems, byMarketplace do período.
   * Período: 1d | 7d | 14d | 30d
   */
  @Get("overview")
  @Permissions({ screen: "dashboard.overview", access: "read" })
  async overview(
    @Request() req: any,
    @Query("companyId") companyId?: string,
    // GAP 17: ParseEnumPipe rejeita valores inválidos com 400 Bad Request
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    // GAP 19: valida período aceitando apenas os presets suportados
    @Query(
      "period",
      new ParseEnumPipe(DASHBOARD_PERIOD_VALUES, { optional: true }),
    )
    period?: DashboardPeriod,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("abcMetric") abcMetric?: string,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    // Funcionários acessam dados do dono
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";
    const validAbcMetrics: DashboardAbcMetric[] = ["revenue", "soldQty"];

    const result = await this.dashboardService.getOverview(userId, {
      companyId,
      marketplace,
      marketplaceAccountId,
      period,
      abcMetric: validAbcMetrics.includes(
        (abcMetric ?? "") as DashboardAbcMetric,
      )
        ? (abcMetric as DashboardAbcMetric)
        : "revenue",
      timezone,
      dateFrom,
      dateTo,
    });

    // Filtra métricas ocultas para funcionários
    if (req.user.isMember) {
      const hidden: string[] =
        getScreenPermission(req.user.permissions, "dashboard.overview")
          ?.hiddenMetrics ?? [];
      const s = result.summary as unknown as Record<string, unknown>;
      if (hidden.includes("revenue")) s.totalRevenue = null;
      if (hidden.includes("profit")) {
        s.grossProfit = null;
        s.contributionProfit = null;
        s.netProfitAfterAds = null;
      }
      if (hidden.includes("margin")) {
        s.profitMargin = null;
        s.contributionMargin = null;
        s.netMarginAfterAds = null;
      }
      if (hidden.includes("cost")) {
        s.cmv = null;
        s.fees = null;
        s.shippingCosts = null;
        s.adSpend = null;
      }
      if (hidden.includes("tax")) s.taxes = null;
      if (hidden.includes("avgTicket")) s.avgTicket = null;
    }

    return result;
  }

  /**
   * GET /dashboard/sales-heatmap?period=1d&marketplace=MERCADO_LIVRE
   * Retorna matriz 7×24 (dias da semana × horas) com concentração de pedidos.
   * Quando período > 7 dias, os valores são médias por ocorrência de dia da semana.
   */
  @Get("sales-heatmap")
  @Permissions({ screen: "dashboard.overview", access: "read" })
  async salesHeatmap(
    @Request() req: any,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query(
      "period",
      new ParseEnumPipe(DASHBOARD_PERIOD_VALUES, { optional: true }),
    )
    period?: DashboardPeriod,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";

    return this.dashboardService.getSalesHeatmap(userId, {
      companyId,
      marketplace,
      marketplaceAccountId,
      period,
      timezone,
      dateFrom,
      dateTo,
    });
  }

  @Get("sales-by-state")
  @Permissions({ screen: "dashboard.overview", access: "read" })
  async salesByState(
    @Request() req: any,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query(
      "period",
      new ParseEnumPipe(DASHBOARD_PERIOD_VALUES, { optional: true }),
    )
    period?: DashboardPeriod,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";

    return this.dashboardService.getSalesByState(userId, {
      companyId,
      marketplace,
      marketplaceAccountId,
      period,
      timezone,
      dateFrom,
      dateTo,
    });
  }

  @Get("account-awards")
  @Permissions({ screen: "dashboard.overview", access: "read" })
  async accountAwards(
    @Request() req: any,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;

    return this.dashboardService.getAccountAwards(userId, {
      companyId,
      marketplace,
      marketplaceAccountId,
    });
  }

  @Get("missing-costs-notice")
  @Permissions({ screen: "dashboard.overview", access: "read" })
  async missingCostsNotice(
    @Request() req: any,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query(
      "period",
      new ParseEnumPipe(DASHBOARD_PERIOD_VALUES, { optional: true }),
    )
    period?: DashboardPeriod,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";

    return this.dashboardService.getMissingProductCostsNotice(userId, {
      companyId,
      marketplace,
      marketplaceAccountId,
      period,
      timezone,
      dateFrom,
      dateTo,
    });
  }

  @Get("shipping-cost-alert")
  @RequiresBillingFeature(BILLING_FEATURES.FREIGHT_MANAGEMENT)
  @Permissions({ screen: "dashboard.overview", access: "read" })
  async shippingCostAlert(
    @Request() req: any,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query(
      "period",
      new ParseEnumPipe(DASHBOARD_PERIOD_VALUES, { optional: true }),
    )
    period?: DashboardPeriod,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    if (
      req.user.isMember &&
      !hasScreenPermission(
        req.user.permissions,
        "management.freightMonitoring",
        "read",
      )
    ) {
      const emptyRange = resolveFiltersDateRange({
        period,
        timezone: req.user.timezone ?? "America/Sao_Paulo",
        dateFrom,
        dateTo,
      });
      return {
        count: 0,
        estimatedMonthlyImpactCents: 0,
        dateFrom: emptyRange.dateFrom.toISOString().slice(0, 10),
        dateTo: emptyRange.dateTo.toISOString().slice(0, 10),
      };
    }

    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";
    return this.dashboardService.getShippingCostAlert(userId, {
      companyId,
      marketplace,
      marketplaceAccountId,
      period,
      timezone,
      dateFrom,
      dateTo,
    });
  }

  @Get("abc")
  @RequiresBillingFeature(BILLING_FEATURES.SALES_ABC_CURVE)
  @Permissions({ screen: "sales.abc", access: "read" })
  async abc(
    @Request() req: any,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query(
      "period",
      new ParseEnumPipe(DASHBOARD_PERIOD_VALUES, { optional: true }),
    )
    period?: DashboardPeriod,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";
    const result = await this.dashboardService.getOverview(userId, {
      companyId,
      marketplace,
      marketplaceAccountId,
      period,
      abcMetric: "soldQty",
      timezone,
      dateFrom,
      dateTo,
    });

    return { abcItems: result.abcItems };
  }
}
