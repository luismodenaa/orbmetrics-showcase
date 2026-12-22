import { Injectable, Logger } from "@nestjs/common";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import {
  NotificationDeliveryChannel,
  SalesDigestDeliveryStatus,
  SalesDigestSlot,
  type Marketplace,
  type SalesDigestReport,
  type User,
} from "@prisma/client";
import { MarketplaceAccountRepository } from "../marketplace-accounts/marketplace-account.repository";
import { NotificationService } from "../notifications/notification.service";
import type { ConfirmedOrderMetricsRow } from "../orders/interfaces/i-order.repository";
import { OrderCostsQuery } from "../orders/order-costs.query";
import { OrderRepository } from "../orders/order.repository";
import type { RevenueSnapshotRow } from "../snapshots/interfaces/i-snapshot.repository";
import { SnapshotRepository } from "../snapshots/snapshot.repository";
import { UsersRepository } from "../users/users.repository";
import { UserPreferencesRepository } from "../users/user-preferences.repository";
import { WebPushRepository } from "../web-push/web-push.repository";
import {
  buildEveningDigestEmail,
  buildMorningDigestEmail,
  marketplaceLabel,
  pctDelta,
  type DigestAccountAgg,
  type DigestAgg,
  type HourBucket,
} from "./sales-digest-email.builder";
import { SalesDigestReportRepository } from "./sales-digest-report.repository";
import { buildSalesDigestPushCopy } from "./sales-digest-push.builder";
import type {
  SalesDigestReportPayload,
  SalesDigestReportView,
} from "./sales-digest.types";
import {
  localCalendarDateKey,
  localDayUtcBounds,
  shiftCalendarDayKey,
  snapshotUtcMidnightFromDayKey,
  yesterdayLocalDateKey,
} from "./sales-digest.utils";

@Injectable()
export class SalesDigestService {
  private readonly logger = new Logger(SalesDigestService.name);
  private readonly reportRetentionMs = 90 * 24 * 60 * 60 * 1000;

  constructor(
    private readonly snapshotRepository: SnapshotRepository,
    private readonly orderRepository: OrderRepository,
    private readonly notificationService: NotificationService,
    private readonly usersRepository: UsersRepository,
    private readonly userPreferencesRepository: UserPreferencesRepository,
    private readonly orderCostsQuery: OrderCostsQuery,
    private readonly marketplaceAccountRepository: MarketplaceAccountRepository,
    private readonly reportRepository: SalesDigestReportRepository,
    private readonly webPushRepository: WebPushRepository,
  ) {}

  async processDigestJob(
    userId: string,
    slot: "morning" | "evening",
    runKey?: string,
  ): Promise<void> {
    const accounts = await this.marketplaceAccountRepository.findAllByUserId(userId);
    if (!accounts.some((account) => account.isActive)) {
      this.logger.debug(`digest skipped: user ${userId} has no active marketplace`);
      return;
    }

    const user = await this.usersRepository.findById(userId);
    let prefs =
      await this.userPreferencesRepository.findSalesDigestPreferencesByUserId(userId);

    if (!user) {
      this.logger.warn(`digest skipped: user ${userId} not found`);
      return;
    }

    prefs ??=
      await this.userPreferencesRepository.upsertSalesDigestPreferences(
        userId,
        {},
      );

    const tz = user.timezone ?? "America/Sao_Paulo";
    const todayKey = localCalendarDateKey(new Date(), tz);

    const slotEnabled =
      slot === "morning"
        ? prefs.salesDigestMorningEnabled
        : prefs.salesDigestEveningEnabled;
    if (!slotEnabled) return;

    const emailEnabled =
      slot === "morning"
        ? prefs.salesDigestMorningEmailEnabled
        : prefs.salesDigestEveningEmailEnabled;
    const pushEnabled =
      slot === "morning"
        ? prefs.salesDigestMorningPushEnabled
        : prefs.salesDigestEveningPushEnabled;
    if (!emailEnabled && !pushEnabled) return;

    try {
      const report = await this.getOrCreateReport(
        user,
        slot,
        todayKey,
        prefs.notificationTone,
        runKey ?? `${slot}:${todayKey}`,
      );
      const payload = this.payloadFromReport(report);
      const failures: unknown[] = [];

      if (emailEnabled) {
        try {
          await this.deliverEmail(report, payload, user);
        } catch (error) {
          failures.push(error);
        }
      }
      if (pushEnabled) {
        try {
          await this.deliverWebPush(report, payload, userId);
        } catch (error) {
          failures.push(error);
        }
      }

      if (failures.length > 0) throw failures[0];
      await this.userPreferencesRepository.markDigestSentForSlot(
        userId,
        slot,
        todayKey,
      );
    } catch (err) {
      this.logger.error(
        `digest failed user=${userId} slot=${slot}: ${err instanceof Error ? err.message : err}`,
      );
      throw err;
    }
  }

  async getReportForUser(
    userId: string,
    reportId: string,
  ): Promise<SalesDigestReportView | null> {
    const report = await this.reportRepository.findByIdForUser(reportId, userId);
    if (!report) return null;
    return {
      id: report.id,
      slot: report.slot,
      reportDayKey: report.reportDayKey,
      timezone: report.timezone,
      generatedAt: report.generatedAt.toISOString(),
      expiresAt: report.expiresAt.toISOString(),
      payload: this.payloadFromReport(report),
    };
  }

  private async getOrCreateReport(
    user: User,
    slot: "morning" | "evening",
    scheduledDayKey: string,
    tone: "SERIOUS" | "CASUAL",
    runKey: string,
  ): Promise<SalesDigestReport> {
    const slotEnum =
      slot === "morning" ? SalesDigestSlot.MORNING : SalesDigestSlot.EVENING;
    const existing = await this.reportRepository.findByIdentity(
      user.id,
      runKey,
    );
    if (existing) return existing;

    const payload =
      slot === "morning"
        ? await this.buildMorningDigestReport(user, tone)
        : await this.buildEveningDigestReport(user, tone);
    return this.reportRepository.upsertReport({
      userId: user.id,
      slot: slotEnum,
      runKey,
      scheduledDayKey,
      reportDayKey: payload.reportDayKey,
      timezone: user.timezone ?? "America/Sao_Paulo",
      tone,
      payload,
      expiresAt: new Date(Date.now() + this.reportRetentionMs),
    });
  }

  private async deliverEmail(
    report: SalesDigestReport,
    payload: SalesDigestReportPayload,
    user: User,
  ): Promise<void> {
    const delivery = await this.reportRepository.ensureDelivery(
      report.id,
      NotificationDeliveryChannel.EMAIL,
    );
    if (
      delivery.status === SalesDigestDeliveryStatus.SENT ||
      delivery.status === SalesDigestDeliveryStatus.SKIPPED
    ) {
      return;
    }
    if (!user.emailVerifiedAt || !user.email) {
      await this.reportRepository.markDeliverySkipped(
        delivery.id,
        "email_not_verified",
      );
      return;
    }
    if (!(await this.reportRepository.markDeliveryProcessing(delivery.id))) {
      throw new Error("digest email delivery is already processing");
    }

    try {
      const content =
        payload.slot === SalesDigestSlot.MORNING
          ? buildMorningDigestEmail({
              name: payload.name,
              reportDayLabel: payload.reportDayLabel,
              consolidated: payload.consolidated,
              prevDayDelta: payload.comparison,
              accounts: payload.accounts,
              hourlyBuckets: payload.hourlyBuckets,
            })
          : buildEveningDigestEmail({
              name: payload.name,
              reportDayLabel: payload.reportDayLabel,
              consolidated: payload.consolidated,
              accounts: payload.accounts,
              hourlyBuckets: payload.hourlyBuckets,
            });
      await this.notificationService.sendEmailStrict(
        user.email,
        content.subject,
        content.html,
        "noreply",
        undefined,
        `sales-digest-email-${report.id}`,
      );
      await this.reportRepository.markDeliverySent(delivery.id);
    } catch (error) {
      await this.reportRepository.markDeliveryFailed(delivery.id, "email_failed");
      throw error;
    }
  }

  private async deliverWebPush(
    report: SalesDigestReport,
    payload: SalesDigestReportPayload,
    userId: string,
  ): Promise<void> {
    const delivery = await this.reportRepository.ensureDelivery(
      report.id,
      NotificationDeliveryChannel.WEB_PUSH,
    );
    if (
      delivery.status === SalesDigestDeliveryStatus.SENT ||
      delivery.status === SalesDigestDeliveryStatus.SKIPPED
    ) {
      return;
    }
    if (
      process.env.WEB_PUSH_ENABLED !== "true" ||
      !(await this.webPushRepository.hasActiveSubscription(userId))
    ) {
      await this.reportRepository.markDeliverySkipped(
        delivery.id,
        "web_push_unavailable",
      );
      return;
    }
    if (!(await this.reportRepository.markDeliveryProcessing(delivery.id))) {
      throw new Error("digest push delivery is already processing");
    }

    try {
      const copy = buildSalesDigestPushCopy(payload, report.tone);
      const notificationType =
        report.slot === SalesDigestSlot.MORNING
          ? "SALES_DIGEST_MORNING"
          : "SALES_DIGEST_EVENING";
      await this.notificationService.createPushOnlyOnce(
        userId,
        notificationType,
        copy.title,
        copy.body,
        `sales-digest:${report.id}`,
        { actionUrl: `/dashboard?salesDigestReport=${report.id}` },
      );
      await this.reportRepository.markDeliverySent(delivery.id);
    } catch (error) {
      await this.reportRepository.markDeliveryFailed(delivery.id, "push_failed");
      throw error;
    }
  }

  private payloadFromReport(
    report: SalesDigestReport,
  ): SalesDigestReportPayload {
    return report.payload as unknown as SalesDigestReportPayload;
  }

  private reportDayLabelFromKey(dayKey: string): string {
    const [y, m, d] = dayKey.split("-").map(Number);
    return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
  }

  private aggregateSnapshotRows(rows: RevenueSnapshotRow[]): DigestAgg {
    let revenue = 0;
    let orders = 0;
    let units = 0;
    let cancelled = 0;
    let visits = 0;
    let adSpend = 0;
    let grossProfit = 0;
    for (const r of rows) {
      revenue += r.revenue;
      orders += r.orders;
      units += r.totalUnits ?? 0;
      cancelled += r.cancelledOrders ?? 0;
      visits += r.visits ?? 0;
      adSpend += r.adSpend ?? 0;
      grossProfit += r.grossProfit ?? 0;
    }
    const avgTicket = orders > 0 ? revenue / orders : 0;
    return {
      revenue,
      orders,
      units,
      cancelled,
      visits,
      adSpend,
      grossProfit,
      contributionProfit: grossProfit,
      contributionMargin: revenue > 0 ? (grossProfit / revenue) * 100 : 0,
      avgTicket,
    };
  }

  private groupAggByAccount(rows: RevenueSnapshotRow[]): Map<string, DigestAgg> {
    const groups = new Map<string, RevenueSnapshotRow[]>();
    for (const r of rows) {
      const list = groups.get(r.marketplaceAccountId) ?? [];
      list.push(r);
      groups.set(r.marketplaceAccountId, list);
    }
    const out = new Map<string, DigestAgg>();
    for (const [marketplaceAccountId, list] of groups) {
      out.set(marketplaceAccountId, this.aggregateSnapshotRows(list));
    }
    return out;
  }

  private async applyDashboardProfitMetrics(
    userId: string,
    timezone: string,
    dayKey: string,
    agg: DigestAgg,
    marketplace?: Marketplace,
    accountIds?: string[],
  ): Promise<DigestAgg> {
    const date = snapshotUtcMidnightFromDayKey(dayKey);
    const previousDate = snapshotUtcMidnightFromDayKey(
      shiftCalendarDayKey(dayKey, -1),
    );
    const currentFilter = { dateFrom: date, dateTo: date, marketplace, accountIds };
    const previousFilter = {
      dateFrom: previousDate,
      dateTo: previousDate,
      marketplace,
      accountIds,
    };

    const [itemPerformance, costs, adSpend] = await Promise.all([
      this.snapshotRepository.getDashboardItemPerformanceForRanges(userId, {
        current: currentFilter,
        previous: previousFilter,
        limit: 100,
      }),
      this.orderCostsQuery.getDashboardCostsForRanges(
        userId,
        currentFilter,
        previousFilter,
        timezone,
        marketplace,
        accountIds,
      ),
      this.snapshotRepository.sumAdSpend(userId, currentFilter),
    ]);

    const { fees, shipping, accountTax } = costs.current;
    const contributionProfit =
      agg.revenue - fees - shipping - itemPerformance.current.cmv - accountTax;

    return {
      ...agg,
      adSpend,
      grossProfit: contributionProfit - adSpend,
      contributionProfit,
      contributionMargin:
        agg.revenue > 0 ? (contributionProfit / agg.revenue) * 100 : 0,
    };
  }

  private async buildAccountBreakdown(
    userId: string,
    timezone: string,
    dayKey: string,
    rows: RevenueSnapshotRow[],
  ): Promise<DigestAccountAgg[]> {
    const perAccount = this.groupAggByAccount(rows);
    const accountIds = Array.from(perAccount.keys());
    if (accountIds.length === 0) return [];

    const accounts = (await this.marketplaceAccountRepository.findAllByUserId(
      userId,
    )).filter((account) => accountIds.includes(account.id));

    const accountMap = new Map(
      (accounts ?? []).map((account) => [account.id, account]),
    );

    return Promise.all(
      Array.from(perAccount.entries()).map(async ([marketplaceAccountId, agg]) => {
        const account = accountMap.get(marketplaceAccountId);
        const rowMarketplace =
          rows.find((row) => row.marketplaceAccountId === marketplaceAccountId)
            ?.marketplace ?? "MERCADO_LIVRE";
        const marketplace = account?.marketplace ?? rowMarketplace;
        const enrichedAgg = await this.applyDashboardProfitMetrics(
          userId,
          timezone,
          dayKey,
          agg,
          marketplace,
          [marketplaceAccountId],
        );

        return {
          marketplaceAccountId,
          label:
            account?.sellerName ??
            `${marketplaceLabel(marketplace)} ${account?.externalId ?? marketplaceAccountId.slice(0, 6)}`,
          marketplace,
          agg: enrichedAgg,
        };
      }),
    );
  }

  private orderGmv(row: ConfirmedOrderMetricsRow): number {
    const orderItemsList = row.orderItems as Array<{
      unitPrice?: number;
      quantity?: number;
    }>;
    if (Array.isArray(orderItemsList) && orderItemsList.length > 0) {
      return orderItemsList.reduce(
        (sum, i) => sum + (i.unitPrice ?? 0) * (i.quantity ?? 1),
        0,
      );
    }
    return row.totalAmount;
  }

  /** Materializa a série horária no snapshot imutável do digest; a API nunca relê orders. */
  private async computeHourBuckets(
    userId: string,
    timezone: string,
    dayKey: string,
    upperUtc: Date,
  ): Promise<HourBucket[]> {
    const { from, to } = localDayUtcBounds(dayKey, timezone);
    const effectiveTo = upperUtc.getTime() < to.getTime() ? upperUtc : to;
    const buckets: HourBucket[] = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      orderCount: 0,
      revenue: 0,
    }));
    if (effectiveTo < from) return buckets;

    const orders = await this.orderRepository.findConfirmedOrdersForMetrics(
      userId,
      from,
      effectiveTo,
    );

    for (const o of orders) {
      const ref = o.dateClosed ?? o.dateCreated;
      const hour = Number(format(toZonedTime(ref, timezone), "H"));
      if (hour >= 0 && hour <= 23) {
        buckets[hour].orderCount += 1;
        buckets[hour].revenue += this.orderGmv(o);
      }
    }
    return buckets;
  }

  private async buildMorningDigestReport(
    user: User,
    tone: "SERIOUS" | "CASUAL",
  ): Promise<SalesDigestReportPayload> {
    const tz = user.timezone ?? "America/Sao_Paulo";
    const yesterdayKey = yesterdayLocalDateKey(new Date(), tz);
    const snapDate = snapshotUtcMidnightFromDayKey(yesterdayKey);
    const rows = await this.snapshotRepository.getDailyRevenue(user.id, {
      dateFrom: snapDate,
      dateTo: snapDate,
    });
    const consolidated = await this.applyDashboardProfitMetrics(
      user.id,
      tz,
      yesterdayKey,
      this.aggregateSnapshotRows(rows),
    );
    const accounts = await this.buildAccountBreakdown(user.id, tz, yesterdayKey, rows);

    const dayBeforeYesterdayKey = shiftCalendarDayKey(yesterdayKey, -1);
    const prevSnap = snapshotUtcMidnightFromDayKey(dayBeforeYesterdayKey);
    const prevRows = await this.snapshotRepository.getDailyRevenue(user.id, {
      dateFrom: prevSnap,
      dateTo: prevSnap,
    });
    const prevAgg = this.aggregateSnapshotRows(prevRows);

    const { to: dayEnd } = localDayUtcBounds(yesterdayKey, tz);
    const hourlyBuckets = await this.computeHourBuckets(
      user.id,
      tz,
      yesterdayKey,
      dayEnd,
    );

    const revenuePct = pctDelta(consolidated.revenue, prevAgg.revenue);
    const ordersPct = pctDelta(consolidated.orders, prevAgg.orders);

    return {
      slot: SalesDigestSlot.MORNING,
      reportDayKey: yesterdayKey,
      name: user.name.split(" ")[0] ?? user.name,
      reportDayLabel: this.reportDayLabelFromKey(yesterdayKey),
      tone,
      consolidated,
      comparison:
        revenuePct != null || ordersPct != null
          ? {
              comparisonDayLabel: this.reportDayLabelFromKey(dayBeforeYesterdayKey),
              revenuePct,
              ordersPct,
            }
          : undefined,
      accounts,
      hourlyBuckets,
    };
  }

  private async buildEveningDigestReport(
    user: User,
    tone: "SERIOUS" | "CASUAL",
  ): Promise<SalesDigestReportPayload> {
    const tz = user.timezone ?? "America/Sao_Paulo";
    const todayKey = localCalendarDateKey(new Date(), tz);
    const snapDate = snapshotUtcMidnightFromDayKey(todayKey);
    const rows = await this.snapshotRepository.getDailyRevenue(user.id, {
      dateFrom: snapDate,
      dateTo: snapDate,
    });
    const consolidated = await this.applyDashboardProfitMetrics(
      user.id,
      tz,
      todayKey,
      this.aggregateSnapshotRows(rows),
    );
    const accounts = await this.buildAccountBreakdown(user.id, tz, todayKey, rows);
    const hourlyBuckets = await this.computeHourBuckets(
      user.id,
      tz,
      todayKey,
      new Date(),
    );

    return {
      slot: SalesDigestSlot.EVENING,
      reportDayKey: todayKey,
      name: user.name.split(" ")[0] ?? user.name,
      reportDayLabel: this.reportDayLabelFromKey(todayKey),
      tone,
      consolidated,
      accounts,
      hourlyBuckets,
    };
  }
}
