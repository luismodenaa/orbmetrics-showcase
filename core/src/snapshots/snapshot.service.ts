import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { format, startOfDay } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { Marketplace } from "@prisma/client";
import { OrderService } from "../orders/order.service";
import { MarketplaceAccountService } from "../marketplace-accounts/marketplace-account.service";
import { UsersService } from "../users/users.service";
import { SnapshotRepository } from "./snapshot.repository";
import {
  ActiveMarketplaceReturnRow,
  PostPurchaseRepository,
} from "../post-purchase/post-purchase.repository";
import {
  ORDER_CANCELLED_STATUSES,
  ORDER_REVENUE_STATUSES,
} from "../orders/order-status-groups";
import { AdsSnapshotRepository } from "./ads-snapshot.repository";
import {
  ISnapshotService,
  AnalyticsResult,
} from "./interfaces/i-snapshot.service";
import {
  NO_VARIATION_SNAPSHOT_KEY,
  SnapshotFilters,
  RevenueSnapshotRow,
  UpsertItemSalesCostData,
  DailySalesByStateData,
} from "./interfaces/i-snapshot.repository";
import { FinancialStatementSnapshotRepository } from "../financial/financial-statement-snapshot.repository";
import { CacheService } from "../cache/cache.service";
import { MarketplaceAccountTaxService } from "../marketplace-accounts/marketplace-account-tax.service";
import { normalizeBrazilStateCode } from "../shared/utils/brazil-state.utils";
import { contributionProfitOrNull } from "../dashboard-analytics/profit.formulas";
import { CMV_BASIS_CURRENT_REGISTERED_COST, resolveRegisteredUnitCost } from "./item-unit-cost";

const SNAPSHOT_BUILD_LEASE = {
  ttlSeconds: 10 * 60,
  renewIntervalMs: 60_000,
  acquireTimeoutMs: 11 * 60_000,
  pollIntervalMs: 500,
  maxPassesPerOwner: 2,
} as const;

// As revisões precisam ser monotônicas. Elas não podem expirar separadamente:
// se `requested` voltar para 1 enquanto `completed` ainda contiver uma revisão
// antiga alta, todos os builds seguintes serão tratados como já concluídos.
// O namespace v2 também abandona de imediato as chaves com TTL da versão
// anterior, permitindo que o primeiro evento após o deploy repare os snapshots.
const SNAPSHOT_BUILD_REVISION_NAMESPACE = "snapshot-build:v2";

@Injectable()
export class SnapshotService implements ISnapshotService {
  private readonly logger = new Logger(SnapshotService.name);

  constructor(
    private readonly snapshotRepository: SnapshotRepository,
    private readonly adsSnapshotRepository: AdsSnapshotRepository,
    private readonly orderService: OrderService,
    private readonly marketplaceAccountService: MarketplaceAccountService,
    private readonly usersService: UsersService,
    private readonly postPurchaseRepository: PostPurchaseRepository,
    private readonly statementSnapshotRepository: FinancialStatementSnapshotRepository,
    private readonly cacheService: CacheService,
    private readonly marketplaceAccountTaxService: MarketplaceAccountTaxService,
  ) {}

  /**
   * Gera snapshots diários para uma conta de marketplace.
   * Agrupa orders por dia e calcula receita/pedidos/ticket médio/cancelados.
   * Também persiste performance atual dos itens.
   */
  async buildSnapshotsForAccount(marketplaceAccountId: string): Promise<void> {
    const leaseKey = `snapshot-build:lease:${marketplaceAccountId}`;
    const requestedRevisionKey = `${SNAPSHOT_BUILD_REVISION_NAMESPACE}:requested:${marketplaceAccountId}`;
    const completedRevisionKey = `${SNAPSHOT_BUILD_REVISION_NAMESPACE}:completed:${marketplaceAccountId}`;
    const requestedRevision = await this.cacheService.incr(requestedRevisionKey);
    const leaseToken = randomUUID();
    const acquired = await this.acquireBuildLeaseForRevision(
      leaseKey,
      leaseToken,
      completedRevisionKey,
      requestedRevision,
      marketplaceAccountId,
    );
    const accountRef = this.snapshotBuildAccountRef(marketplaceAccountId);
    if (!acquired) {
      this.logger.debug(
        `snapshot_build_coalesced_completed accountRef=${accountRef} requestedRevision=${requestedRevision}`,
      );
      return;
    }

    const renewTimer = setInterval(() => {
      void this.renewBuildLease(leaseKey, leaseToken, marketplaceAccountId);
    }, SNAPSHOT_BUILD_LEASE.renewIntervalMs);
    renewTimer.unref();

    let ownsLease = true;
    try {
      let pass = 0;
      while (true) {
        let completedRevision =
          (await this.cacheService.get<number>(completedRevisionKey)) ?? 0;
        const buildRevision =
          (await this.cacheService.get<number>(requestedRevisionKey)) ??
          requestedRevision;
        if (completedRevision < buildRevision) {
          pass += 1;
          const startedAt = Date.now();
          await this.buildSnapshotsForAccountUnlocked(marketplaceAccountId);
          await this.cacheService.setPersistent(completedRevisionKey, buildRevision);
          completedRevision = buildRevision;
          this.logger.log(
            `snapshot_build_completed accountRef=${accountRef} revision=${buildRevision} pass=${pass} durationMs=${Date.now() - startedAt}`,
          );
        }

        const latestRequestedRevision =
          (await this.cacheService.get<number>(requestedRevisionKey)) ??
          buildRevision;
        if (latestRequestedRevision > completedRevision) {
          if (pass >= SNAPSHOT_BUILD_LEASE.maxPassesPerOwner) {
            this.logger.warn(
              `snapshot_build_handoff accountRef=${accountRef} completedRevision=${completedRevision} requestedRevision=${latestRequestedRevision} passes=${pass}`,
            );
            return;
          }
          this.logger.warn(
            `snapshot_build_follow_up accountRef=${accountRef} completedRevision=${completedRevision} requestedRevision=${latestRequestedRevision} coalescedRevisions=${latestRequestedRevision - completedRevision} nextPass=${pass + 1}`,
          );
          continue;
        }

        const released = await this.releaseBuildLease(
          leaseKey,
          leaseToken,
          marketplaceAccountId,
        );
        if (!released) return;
        ownsLease = false;

        const requestedAfterRelease =
          (await this.cacheService.get<number>(requestedRevisionKey)) ??
          latestRequestedRevision;
        const completedAfterRelease =
          (await this.cacheService.get<number>(completedRevisionKey)) ??
          completedRevision;
        if (completedAfterRelease >= requestedAfterRelease) return;
        this.logger.debug(
          `snapshot_build_handoff_after_release accountRef=${accountRef} completedRevision=${completedAfterRelease} requestedRevision=${requestedAfterRelease}`,
        );
        return;
      }
    } finally {
      clearInterval(renewTimer);
      if (ownsLease) {
        await this.releaseBuildLease(leaseKey, leaseToken, marketplaceAccountId);
      }
    }
  }

  private async acquireBuildLeaseForRevision(
    leaseKey: string,
    leaseToken: string,
    completedRevisionKey: string,
    requestedRevision: number,
    marketplaceAccountId: string,
  ): Promise<boolean> {
    const deadline = Date.now() + SNAPSHOT_BUILD_LEASE.acquireTimeoutMs;

    do {
      const completedRevision =
        (await this.cacheService.get<number>(completedRevisionKey)) ?? 0;
      if (completedRevision >= requestedRevision) return false;

      const acquired = await this.cacheService.setIfAbsentRaw(
        leaseKey,
        leaseToken,
        SNAPSHOT_BUILD_LEASE.ttlSeconds,
      );
      if (acquired) return true;

      await this.waitForBuildLeasePoll();
    } while (Date.now() < deadline);

    throw new ServiceUnavailableException(
      `Timeout aguardando serialização dos snapshots da conta ${marketplaceAccountId}`,
    );
  }

  private async waitForBuildLeasePoll(): Promise<void> {
    await new Promise<void>((resolve) =>
      setTimeout(resolve, SNAPSHOT_BUILD_LEASE.pollIntervalMs),
    );
  }

  private async buildSnapshotsForAccountUnlocked(
    marketplaceAccountId: string,
  ): Promise<void> {
    const account =
      await this.marketplaceAccountService.findById(marketplaceAccountId);
    if (!account) {
      throw new NotFoundException(
        `MarketplaceAccount ${marketplaceAccountId} não encontrada`,
      );
    }

    // Busca o timezone do usuário para agrupar orders no dia correto
    const user = await this.usersService.findById(account.userId);
    const tz = user?.timezone ?? "America/Sao_Paulo";

    const orders = await this.orderService.findByMarketplaceAccountId(account.id);

    // ─── Revenue snapshots ────────────────────────────────────────────────────

    // Agrupa por dia (yyyy-MM-dd)
    // GAP 21: só conta orders com status final confirmado — ignora payment_in_process
    // partially_refunded = venda realizada com estorno parcial → conta como receita (igual ao painel ML)
    const CONFIRMED_STATUSES = new Set<string>(ORDER_REVENUE_STATUSES);
    const CANCELLED_STATUSES = new Set<string>(ORDER_CANCELLED_STATUSES);

    const activeReturns =
      await this.postPurchaseRepository.findActiveReturnsForAccount(account.id);
    const returnsByOrder = this.groupReturnsByOrder(activeReturns);

    const byDay = new Map<
      string,
      {
        revenue: number;
        orders: number;
        units: number;
        cancelled: number;
        returned: number;
        returnedRevenue: number;
      }
    >();
    const salesByStateDay = new Map<
      string,
      { date: Date; stateCode: string; revenue: number; orders: number; totalUnits: number }
    >();
    const statementMonthKeys = new Set<string>();

    for (const order of orders) {
      // Agrupa por dateClosed (data de pagamento confirmado) — igual ao painel ML do seller.
      // Fallback para dateCreated em orders antigas sem dateClosed (ex: antes desta migração).
      const dateRef = order.dateClosed ?? order.dateCreated;
      const localDate = toZonedTime(dateRef, tz);
      const dayKey = format(startOfDay(localDate), "yyyy-MM-dd");
      statementMonthKeys.add(dayKey.slice(0, 7));
      const isConfirmed = CONFIRMED_STATUSES.has(order.status);
      const isCancelled = CANCELLED_STATUSES.has(order.status);
      const orderReturns = returnsByOrder.get(order.externalId) ?? [];
      const isReturned = orderReturns.length > 0;

      const current = byDay.get(dayKey) ?? {
        revenue: 0,
        orders: 0,
        units: 0,
        cancelled: 0,
        returned: 0,
        returnedRevenue: 0,
      };

      const orderItemsList = order.orderItems as Array<{
        unitPrice?: number;
        quantity?: number;
      }>;
      const gmv =
        Array.isArray(orderItemsList) && orderItemsList.length > 0
          ? orderItemsList.reduce(
              (sum, i) => sum + (i.unitPrice ?? 0) * (i.quantity ?? 1),
              0,
            )
          : order.totalAmount;

      if (isConfirmed) {
        // Usa unitPrice × quantity de cada item (igual ao ML dashboard "Vendas").
        // order.totalAmount inclui frete e não corresponde ao GMV exibido pelo ML.
        const units =
          Array.isArray(orderItemsList) && orderItemsList.length > 0
            ? orderItemsList.reduce((sum, i) => sum + (i.quantity ?? 1), 0)
            : 1;
        current.revenue += gmv;
        current.orders += 1;
        current.units += units;

        const stateCode = normalizeBrazilStateCode(
          order.destinationStateCode,
        );
        if (stateCode) {
          const stateDayKey = `${dayKey}:${stateCode}`;
          const stateDay = salesByStateDay.get(stateDayKey) ?? {
            date: new Date(dayKey + "T00:00:00.000Z"),
            stateCode,
            revenue: 0,
            orders: 0,
            totalUnits: 0,
          };
          stateDay.revenue += gmv;
          stateDay.orders += 1;
          stateDay.totalUnits += units;
          salesByStateDay.set(stateDayKey, stateDay);
        }
      }

      if (isReturned) {
        current.returned += 1;
        current.returnedRevenue += this.calculateReturnedRevenue(
          orderItemsList,
          gmv,
          orderReturns,
        );
      } else if (isCancelled) {
        current.cancelled += 1;
      }
      // payment_in_process / payment_required: não conta nem como receita nem como cancelado

      byDay.set(dayKey, current);
    }

    const dailyData = Array.from(byDay.entries()).map(([dateStr, day]) => ({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      // Chave UTC-midnight: representa o dia no timezone do usuário
      date: new Date(dateStr + "T00:00:00.000Z"),
      revenue: day.revenue,
      orders: day.orders,
      totalUnits: day.units,
      avgTicket: day.orders > 0 ? day.revenue / day.orders : 0,
      cancelledOrders: day.cancelled,
      returnedOrders: day.returned,
      returnedRevenue: day.returnedRevenue,
    }));

    if (dailyData.length > 0) {
      await this.snapshotRepository.upsertDailyRevenue(dailyData);
    }

    const stateData: DailySalesByStateData[] = Array.from(
      salesByStateDay.values(),
    ).map((row) => ({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      ...row,
    }));
    await this.snapshotRepository.replaceDailySalesByState(
      account.id,
      stateData,
    );

    // ─── Item performance snapshots ───────────────────────────────────────────
    // GAP 23: Agrega receita e qty por item + dia a partir das orders reais.
    // Evita "price × soldQty" que usa preço atual × vendas de todos os tempos.
    const itemDayMap = new Map<
      string,
      Map<
        string,
        { revenue: number; soldQty: number; visits: number; orderIds: Set<string> }
      >
    >();
    const variationDayMap = new Map<
      string,
      {
        externalId: string;
        variationKey: string;
        date: Date;
        revenue: number;
        soldQty: number;
        marketplaceFees: number | null;
        shippingCost: number | null;
        accountTax: number | null;
      }
    >();
    const resolveAccountTax =
      await this.marketplaceAccountTaxService.createTaxAmountResolver(orders);

    for (const order of orders) {
      if (!CONFIRMED_STATUSES.has(order.status)) continue;
      const dateRef = order.dateClosed ?? order.dateCreated;
      const localDate = toZonedTime(dateRef, tz);
      const dayKey = format(startOfDay(localDate), "yyyy-MM-dd");
      const orderItems = order.orderItems as Array<{
        itemId?: string;
        variationId?: string | number | null;
        quantity?: number;
        unitPrice?: number;
        saleFee?: number;
        sale_fee?: number;
      }>;
      if (!Array.isArray(orderItems)) continue;
      const orderItemsRevenue = orderItems.reduce(
        (sum, item) =>
          sum + (item.unitPrice ?? 0) * (item.quantity ?? 0),
        0,
      );
      const orderTax = resolveAccountTax(order);

      for (const oi of orderItems) {
        if (!oi.itemId) continue;
        const dayData = itemDayMap.get(oi.itemId) ?? new Map();
        const existing = dayData.get(dayKey) ?? {
          revenue: 0,
          soldQty: 0,
          visits: 0,
          orderIds: new Set<string>(),
        };
        existing.revenue += (oi.unitPrice ?? 0) * (oi.quantity ?? 0);
        existing.soldQty += oi.quantity ?? 0;
        existing.orderIds.add(order.id);
        dayData.set(dayKey, existing);
        itemDayMap.set(oi.itemId, dayData);

        const variationKey =
          oi.variationId == null || String(oi.variationId).trim() === ""
            ? NO_VARIATION_SNAPSHOT_KEY
            : String(oi.variationId);
        const variationMapKey = `${oi.itemId}\u0000${variationKey}\u0000${dayKey}`;
        const variationExisting = variationDayMap.get(variationMapKey) ?? {
          externalId: oi.itemId,
          variationKey,
          date: new Date(dayKey + "T00:00:00.000Z"),
          revenue: 0,
          soldQty: 0,
          marketplaceFees: 0,
          shippingCost: 0,
          accountTax: 0,
        };
        const quantity = oi.quantity ?? 0;
        const itemRevenue = (oi.unitPrice ?? 0) * quantity;
        const unitFee = oi.saleFee ?? oi.sale_fee;
        const allocationRatio =
          orderItemsRevenue > 0 ? itemRevenue / orderItemsRevenue : 0;
        const allocatedMarketplaceFee =
          unitFee == null
            ? order.marketplaceFeeAmount == null
              ? null
              : order.marketplaceFeeAmount * allocationRatio
            : unitFee * quantity;
        variationExisting.revenue += itemRevenue;
        variationExisting.soldQty += quantity;
        variationExisting.marketplaceFees = addNullableAmount(
          variationExisting.marketplaceFees,
          allocatedMarketplaceFee,
        );
        variationExisting.shippingCost = addNullableAmount(
          variationExisting.shippingCost,
          order.shippingCostSyncedAt == null &&
            !(
              account.marketplace === Marketplace.SHOPEE &&
              order.financialSyncedAt != null
            )
            ? null
            : order.shippingCost * allocationRatio,
        );
        variationExisting.accountTax = addNullableAmount(
          variationExisting.accountTax,
          orderTax * allocationRatio,
        );
        variationDayMap.set(variationMapKey, variationExisting);
      }
    }

    // Converte para array de snapshots
    const itemData: {
      marketplaceAccountId: string;
      userId: string;
      externalId: string;
      marketplace: Marketplace;
      date: Date;
      revenue: number;
      soldQty: number;
      ordersCount: number;
      visits: number;
    }[] = [];

    for (const [externalId, dayMap] of itemDayMap.entries()) {
      for (const [dayKey, metrics] of dayMap.entries()) {
        itemData.push({
          marketplaceAccountId: account.id,
          userId: account.userId,
          externalId,
          marketplace: account.marketplace,
          date: new Date(dayKey + "T00:00:00.000Z"),
          revenue: metrics.revenue,
          soldQty: metrics.soldQty,
          ordersCount: metrics.orderIds.size,
          visits: metrics.visits,
        });
      }
    }

    await this.snapshotRepository.replaceItemPerformanceSales(
      account.id,
      itemData,
    );

    // CMV is an ESTIMATE: the unit cost registered NOW is applied to the quantity sold. It is stamped
    // with its basis and the instant it was read, and is null when no registered cost exists.
    const registeredCosts = await this.snapshotRepository.findItemRegisteredCosts(account.id);
    const computedAt = new Date();
    const itemSalesCostData: UpsertItemSalesCostData[] = Array.from(
      variationDayMap.values(),
      (metrics) => {
        const unitCost = resolveRegisteredUnitCost(registeredCosts.get(metrics.externalId), metrics.variationKey);
        const estimatedCmv =
          metrics.soldQty <= 0 ? 0 : unitCost === null ? null : roundNullableMoney(unitCost * metrics.soldQty);
        const marketplaceFees = roundNullableMoney(metrics.marketplaceFees);
        const shippingCost = roundNullableMoney(metrics.shippingCost);
        const accountTax = roundNullableMoney(metrics.accountTax);
        return {
          marketplaceAccountId: account.id,
          userId: account.userId,
          externalId: metrics.externalId,
          marketplace: account.marketplace,
          variationKey: metrics.variationKey,
          date: metrics.date,
          revenue: metrics.revenue,
          soldQty: metrics.soldQty,
          marketplaceFees,
          shippingCost,
          accountTax,
          estimatedCmv,
          cmvBasis: estimatedCmv === null ? null : CMV_BASIS_CURRENT_REGISTERED_COST,
          cmvComputedAt: estimatedCmv === null ? null : computedAt,
          contributionProfit: roundNullableMoney(
            contributionProfitOrNull(metrics.revenue, marketplaceFees, shippingCost, estimatedCmv, accountTax),
          ),
        };
      },
    );
    await this.snapshotRepository.replaceItemSalesCosts(
      account.id,
      itemSalesCostData,
    );

    await this.markStatementSnapshotsStaleForMonths(
      account.userId,
      account.id,
      statementMonthKeys,
    );
  }

  private async renewBuildLease(
    leaseKey: string,
    leaseToken: string,
    marketplaceAccountId: string,
  ): Promise<void> {
    try {
      const renewed = await this.cacheService.expireIfMatchesRaw(
        leaseKey,
        leaseToken,
        SNAPSHOT_BUILD_LEASE.ttlSeconds,
      );
      if (!renewed) {
        this.logger.error(
          `snapshot_build_lease_lost accountRef=${this.snapshotBuildAccountRef(marketplaceAccountId)}`,
        );
      } else {
        this.logger.debug(
          `snapshot_build_lease_renewed accountRef=${this.snapshotBuildAccountRef(marketplaceAccountId)}`,
        );
      }
    } catch (error) {
      this.logger.error(
        `snapshot_build_lease_renew_failed accountRef=${this.snapshotBuildAccountRef(marketplaceAccountId)}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async releaseBuildLease(
    leaseKey: string,
    leaseToken: string,
    marketplaceAccountId: string,
  ): Promise<boolean> {
    try {
      return await this.cacheService.deleteIfMatchesRaw(leaseKey, leaseToken);
    } catch (error) {
      this.logger.error(
        `snapshot_build_lease_release_failed accountRef=${this.snapshotBuildAccountRef(marketplaceAccountId)}`,
        error instanceof Error ? error.stack : String(error),
      );
      return false;
    }
  }

  private snapshotBuildAccountRef(marketplaceAccountId: string): string {
    return createHash("sha256")
      .update(marketplaceAccountId)
      .digest("hex")
      .slice(0, 12);
  }

  private groupReturnsByOrder(
    rows: ActiveMarketplaceReturnRow[],
  ): Map<string, ActiveMarketplaceReturnRow[]> {
    const grouped = new Map<string, ActiveMarketplaceReturnRow[]>();
    for (const row of rows) {
      const current = grouped.get(row.orderExternalId) ?? [];
      current.push(row);
      grouped.set(row.orderExternalId, current);
    }
    return grouped;
  }

  private calculateReturnedRevenue(
    orderItems: Array<{ itemId?: string; quantity?: number; unitPrice?: number }>,
    orderGmv: number,
    returns: ActiveMarketplaceReturnRow[],
  ): number {
    if (returns.length === 0) return 0;
    if (orderGmv <= 0) return 0;
    const hasOrderItems = Array.isArray(orderItems) && orderItems.length > 0;

    let returnedRevenue = 0;
    for (const row of returns) {
      const proportionalEstimate = this.calculateReturnedRevenueByQuantity(
        orderGmv,
        row,
      );

      if (!hasOrderItems) {
        returnedRevenue += proportionalEstimate;
        continue;
      }

      const returnedQty = row.returnQuantity ?? row.totalQuantity;
      if (!returnedQty || returnedQty <= 0) {
        returnedRevenue += proportionalEstimate;
        continue;
      }

      const item = row.itemId
        ? orderItems.find((candidate) => candidate.itemId === row.itemId)
        : null;
      if (item) {
        const soldQty = item.quantity ?? 1;
        returnedRevenue +=
          (item.unitPrice ?? 0) * Math.min(returnedQty, soldQty);
        continue;
      }

      returnedRevenue += proportionalEstimate;
    }

    return Math.min(returnedRevenue, orderGmv);
  }

  private calculateReturnedRevenueByQuantity(
    orderGmv: number,
    row: ActiveMarketplaceReturnRow,
  ): number {
    const returnedQty = row.returnQuantity ?? null;
    const totalQty = row.totalQuantity ?? null;

    if (returnedQty && returnedQty > 0 && totalQty && totalQty > 0) {
      return orderGmv * Math.min(returnedQty / totalQty, 1);
    }

    return 0;
  }

  async refreshAdsDerivedSnapshots(input: {
    marketplaceAccountId: string;
    userId: string;
    dateFrom: Date;
    dateTo: Date;
  }): Promise<void> {
    await this._enrichRevenueSnapshotsWithAds(
      input.marketplaceAccountId,
      input.dateFrom,
      input.dateTo,
    );

    const statementMonthKeys = new Set<string>();
    const cursor = new Date(input.dateFrom);
    while (cursor <= input.dateTo) {
      statementMonthKeys.add(this.monthKeyFromUtcDateKey(cursor));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    await this.markStatementSnapshotsStaleForMonths(
      input.userId,
      input.marketplaceAccountId,
      statementMonthKeys,
    );
  }

  private async markStatementSnapshotsStaleForMonths(
    userId: string,
    marketplaceAccountId: string,
    monthKeys: Set<string>,
  ): Promise<void> {
    if (monthKeys.size === 0) return;

    const scopes = [...monthKeys].flatMap((monthKey) => {
      if (!/^\d{4}-\d{2}$/.test(monthKey)) return [];
      const [yearRaw, monthRaw] = monthKey.split("-");
      const monthDate = new Date(
        Date.UTC(Number(yearRaw), Number(monthRaw) - 1, 1, 0, 0, 0, 0),
      );
      return [
        { userId, marketplaceAccountId, monthKey: monthDate },
        { userId, marketplaceAccountId: null, monthKey: monthDate },
      ];
    });

    await this.statementSnapshotRepository.markStaleForMonths(scopes);
  }

  private monthKeyFromUtcDateKey(date: Date): string {
    return date.toISOString().slice(0, 7);
  }

  private async _enrichRevenueSnapshotsWithAds(
    marketplaceAccountId: string,
    dateFrom: Date,
    dateTo: Date,
  ): Promise<void> {
    const adsSnapshots =
      await this.adsSnapshotRepository.getDailyAccountRollupsByAccountId(
        marketplaceAccountId,
        { dateFrom, dateTo },
      );

    for (const ads of adsSnapshots) {
      const revenueRow = await this.snapshotRepository.getRevenueForDay(
        marketplaceAccountId,
        ads.date,
      );
      if (!revenueRow) continue;

      const grossProfit =
        revenueRow.revenue -
        (revenueRow.fees ?? 0) -
        (revenueRow.taxes ?? 0) -
        ads.adSpend;
      const profitMargin =
        revenueRow.revenue > 0 ? (grossProfit / revenueRow.revenue) * 100 : 0;

      await this.snapshotRepository.updateDailyRevenueAds(
        marketplaceAccountId,
        ads.date,
        { adSpend: ads.adSpend, grossProfit, profitMargin },
      );
    }
  }

  async getAnalytics(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<AnalyticsResult> {
    const [revenueRows, topItems] = await Promise.all([
      this.snapshotRepository.getRevenue(userId, filters),
      this.snapshotRepository.getTopItems(userId, filters, 10),
    ]);

    const totalRevenue = revenueRows.reduce((s, r) => s + r.revenue, 0);
    const totalOrders = revenueRows.reduce((s, r) => s + r.orders, 0);

    return {
      summary: {
        totalRevenue,
        totalOrders,
        avgTicket: totalOrders > 0 ? totalRevenue / totalOrders : 0,
        cancelledOrders: revenueRows.reduce((s, r) => s + r.cancelledOrders, 0),
        returnedOrders: revenueRows.reduce((s, r) => s + r.returnedOrders, 0),
        returnedRevenue: revenueRows.reduce((s, r) => s + r.returnedRevenue, 0),
      },
      chartData: revenueRows.map((r) => ({
        date: r.periodLabel,
        revenue: r.revenue,
        orders: r.orders,
        marketplace: r.marketplace,
      })),
      topItems,
    };
  }

  getRevenueRows(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<RevenueSnapshotRow[]> {
    return this.snapshotRepository.getRevenue(userId, filters);
  }
}

function addNullableAmount(
  current: number | null,
  amount: number | null,
): number | null {
  return current === null || amount === null ? null : current + amount;
}

function roundNullableMoney(value: number | null): number | null {
  return value === null ? null : Math.round(value * 100) / 100;
}
