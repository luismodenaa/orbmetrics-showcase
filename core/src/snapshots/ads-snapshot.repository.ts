import { Injectable } from "@nestjs/common";
import {
  AdsAuditRunKind,
  AdsAuditRunStatus,
  FinancialStatementStatus,
  Marketplace,
  Prisma,
} from "@prisma/client";
import { createHash } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import {
  IAdsSnapshotRepository,
  UpsertDailyAdSnapshotData,
  DailyAdSnapshotRow,
  DailyAdAccountRollup,
  UpsertDailyAdCampaignSnapshotData,
  DailyAdCampaignSnapshotRow,
  UpsertDailyAdItemSnapshotData,
  DailyAdItemSnapshotRow,
  AdsSnapshotMetricsSummary,
} from "./interfaces/i-ads-snapshot.repository";
import { SnapshotFilters } from "./interfaces/i-snapshot.repository";
import { AdsMetricsSummary } from "../integrations/base/marketplace.types";

type DailyAdCampaignMetricRow = {
  userId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  date: Date;
  adSpend: number;
  clicks: number;
  prints: number;
  directAmount: number;
  indirectAmount: number;
  totalAmount: number;
  organicUnitsAmount: number;
  sov: number;
  cvr: number;
};

type DailyAdLegacyMetricRow = DailyAdCampaignMetricRow & {
  ctr: number;
  cpc: number;
  acos: number;
  roas: number;
};

type MutableAccountRollup = Omit<
  DailyAdAccountRollup,
  "ctr" | "cpc" | "acos" | "roas" | "cvr" | "sov" | "source"
> & {
  sovNumerator: number;
  cvrNumerator: number;
};

@Injectable()
export class AdsSnapshotRepository implements IAdsSnapshotRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsertMany(data: UpsertDailyAdSnapshotData[]): Promise<void> {
    if (data.length === 0) return;
    await Promise.all(
      data.map((d) =>
        this.prisma.dailyAdSnapshot.upsert({
          where: {
            marketplaceAccountId_date: {
              marketplaceAccountId: d.marketplaceAccountId,
              date: d.date,
            },
          },
          create: d,
          update: {
            adSpend: d.adSpend,
            clicks: d.clicks,
            prints: d.prints,
            ctr: d.ctr,
            cpc: d.cpc,
            acos: d.acos,
            roas: d.roas,
            cvr: d.cvr,
            directAmount: d.directAmount,
            indirectAmount: d.indirectAmount,
            totalAmount: d.totalAmount,
            organicUnitsAmount: d.organicUnitsAmount,
            sov: d.sov,
            attributionModel: d.attributionModel,
            sourceMetricFamily: d.sourceMetricFamily,
            metricAvailability: d.metricAvailability,
            attributedOrders: d.attributedOrders,
            attributedItemsSold: d.attributedItemsSold,
          },
        }),
      ),
    );
  }

  async getByUserId(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<DailyAdSnapshotRow[]> {
    const accountScope = this.buildAccountScope(filters);
    const rows = await this.prisma.dailyAdSnapshot.findMany({
      where: {
        userId,
        ...accountScope,
        date: {
          gte: filters.dateFrom,
          lte: filters.dateTo,
        },
      },
      orderBy: { date: "asc" },
    });
    return rows as unknown as DailyAdSnapshotRow[];
  }

  async getByAccountId(
    marketplaceAccountId: string,
    filters: { dateFrom: Date; dateTo: Date },
  ): Promise<DailyAdSnapshotRow[]> {
    const rows = await this.prisma.dailyAdSnapshot.findMany({
      where: {
        marketplaceAccountId,
        date: { gte: filters.dateFrom, lte: filters.dateTo },
      },
      orderBy: { date: "asc" },
    });
    return rows as unknown as DailyAdSnapshotRow[];
  }

  async getDailyAccountRollupsByUserId(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<DailyAdAccountRollup[]> {
    if (filters.accountIds?.length === 0) return [];
    const accountFilter = filters.accountIds
      ? Prisma.sql`AND "marketplaceAccountId" IN (${Prisma.join(filters.accountIds)})`
      : filters.marketplace
        ? Prisma.sql`AND "marketplace" = ${filters.marketplace}::"Marketplace"`
        : Prisma.empty;
    type RollupSourceRow = DailyAdLegacyMetricRow & {
      source: "campaigns" | "daily";
    };
    const rows = await this.prisma.$queryRaw<RollupSourceRow[]>(Prisma.sql`
      SELECT "userId", "marketplaceAccountId", "marketplace", "date",
             "adSpend", "clicks", "prints", 0::double precision AS "ctr",
             0::double precision AS "cpc", 0::double precision AS "acos",
             0::double precision AS "roas", "cvr", "directAmount",
             "indirectAmount", "totalAmount", "organicUnitsAmount", "sov",
             'campaigns'::text AS "source"
      FROM "DailyAdCampaignSnapshot"
      WHERE "userId" = ${userId}
        AND "date" >= ${filters.dateFrom} AND "date" <= ${filters.dateTo}
        ${accountFilter}
      UNION ALL
      SELECT "userId", "marketplaceAccountId", "marketplace", "date",
             "adSpend", "clicks", "prints", "ctr", "cpc", "acos", "roas",
             "cvr", "directAmount", "indirectAmount", "totalAmount",
             "organicUnitsAmount", "sov", 'daily'::text AS "source"
      FROM "DailyAdSnapshot"
      WHERE "userId" = ${userId}
        AND "date" >= ${filters.dateFrom} AND "date" <= ${filters.dateTo}
        ${accountFilter}
    `);
    const campaignRows: DailyAdCampaignMetricRow[] = [];
    const dailyRows: DailyAdLegacyMetricRow[] = [];
    for (const { source, ...row } of rows) {
      if (source === "campaigns") campaignRows.push(row);
      else dailyRows.push(row);
    }
    return this.resolveAccountRollups(campaignRows, dailyRows);
  }

  async getDailyAccountRollupsByAccountId(
    marketplaceAccountId: string,
    filters: { dateFrom: Date; dateTo: Date },
  ): Promise<DailyAdAccountRollup[]> {
    const dateFilter = { gte: filters.dateFrom, lte: filters.dateTo };

    const [campaignRows, dailyRows] = await Promise.all([
      this.prisma.dailyAdCampaignSnapshot.findMany({
        where: { marketplaceAccountId, date: dateFilter },
        select: this.accountRollupCampaignSelect(),
      }),
      this.prisma.dailyAdSnapshot.findMany({
        where: { marketplaceAccountId, date: dateFilter },
        select: this.accountRollupDailySelect(),
      }),
    ]);

    return this.resolveAccountRollups(campaignRows, dailyRows);
  }

  async getSummary(
    userId: string,
    filters: SnapshotFilters,
  ): Promise<AdsMetricsSummary> {
    const rows = await this.getDailyAccountRollupsByUserId(userId, filters);

    const totalCost = rows.reduce((s, r) => s + r.adSpend, 0);
    const totalClicks = rows.reduce((s, r) => s + r.clicks, 0);
    const totalPrints = rows.reduce((s, r) => s + r.prints, 0);
    const totalDirectAmount = rows.reduce((s, r) => s + r.directAmount, 0);
    const totalIndirectAmount = rows.reduce((s, r) => s + r.indirectAmount, 0);
    const totalAmount = rows.reduce((s, r) => s + r.totalAmount, 0);

    const avgAcos = totalAmount > 0 ? (totalCost / totalAmount) * 100 : 0;
    const avgRoas = totalCost > 0 ? totalAmount / totalCost : 0;
    const avgCvr =
      totalClicks > 0
        ? rows.reduce((s, r) => s + r.cvr * r.clicks, 0) / totalClicks
        : 0;

    return {
      totalCost,
      totalClicks,
      totalPrints,
      avgAcos,
      avgRoas,
      avgCvr,
      totalDirectAmount,
      totalIndirectAmount,
      totalAmount,
    };
  }

  async deleteOlderThan(date: Date): Promise<void> {
    await this.prisma.dailyAdSnapshot.deleteMany({
      where: { date: { lt: date } },
    });
  }

  // ─── Campaign-level ────────────────────────────────────────────────────────────

  async upsertManyCampaigns(
    data: UpsertDailyAdCampaignSnapshotData[],
  ): Promise<void> {
    if (data.length === 0) return;
    await Promise.all(
      data.map((d) =>
        this.prisma.dailyAdCampaignSnapshot.upsert({
          where: {
            marketplaceAccountId_campaignId_date: {
              marketplaceAccountId: d.marketplaceAccountId,
              campaignId: d.campaignId,
              date: d.date,
            },
          },
          create: d,
          update: {
            campaignName: d.campaignName,
            status: d.status,
            campaignType: d.campaignType,
            adSpend: d.adSpend,
            clicks: d.clicks,
            prints: d.prints,
            ctr: d.ctr,
            cpc: d.cpc,
            acos: d.acos,
            acosTarget: d.acosTarget,
            roas: d.roas,
            directAmount: d.directAmount,
            indirectAmount: d.indirectAmount,
            totalAmount: d.totalAmount,
            unitsQuantity: d.unitsQuantity,
            strategy: d.strategy,
            budget: d.budget,
            roasTarget: d.roasTarget,
            organicUnitsQuantity: d.organicUnitsQuantity,
            organicUnitsAmount: d.organicUnitsAmount,
            organicItemsQuantity: d.organicItemsQuantity,
            advertisingItemsQuantity: d.advertisingItemsQuantity,
            cvr: d.cvr,
            sov: d.sov,
            attributionModel: d.attributionModel,
            sourceMetricFamily: d.sourceMetricFamily,
            metricAvailability: d.metricAvailability,
            attributedOrders: d.attributedOrders,
            attributedItemsSold: d.attributedItemsSold,
          },
        }),
      ),
    );
  }

  async rebuildAccountDailyTotalFromCampaigns(input: {
    marketplaceAccountId: string;
    userId: string;
    marketplace: Marketplace;
    date: Date;
  }): Promise<void> {
    await this.rebuildAccountDailyTotalsFromCampaigns({
      marketplaceAccountId: input.marketplaceAccountId,
      userId: input.userId,
      marketplace: input.marketplace,
      dateFrom: input.date,
      dateTo: input.date,
    });
  }

  async rebuildAccountDailyTotalsFromCampaigns(input: {
    marketplaceAccountId: string;
    userId: string;
    marketplace: Marketplace;
    dateFrom: Date;
    dateTo: Date;
  }): Promise<number> {
    const campaignRows = await this.prisma.dailyAdCampaignSnapshot.findMany({
      where: {
        marketplaceAccountId: input.marketplaceAccountId,
        date: { gte: input.dateFrom, lte: input.dateTo },
      },
      select: this.accountRollupCampaignSelect(),
    });

    const rollups = this.resolveAccountRollups(campaignRows, []);
    const data = rollups.map((rollup) => this.toDailySnapshotData(rollup));
    const operations: Prisma.PrismaPromise<unknown>[] = [
      this.prisma.dailyAdSnapshot.deleteMany({
        where: {
          marketplaceAccountId: input.marketplaceAccountId,
          date: { gte: input.dateFrom, lte: input.dateTo },
        },
      }),
    ];

    if (data.length > 0) {
      operations.push(
        this.prisma.dailyAdSnapshot.createMany({
          data,
          skipDuplicates: true,
        }),
      );
    }

    await this.prisma.$transaction(operations);
    return data.length;
  }

  async getCampaignSummaryByAccountAndDate(
    marketplaceAccountId: string,
    date: Date,
  ): Promise<AdsSnapshotMetricsSummary> {
    const rows = await this.prisma.dailyAdCampaignSnapshot.findMany({
      where: { marketplaceAccountId, date },
      select: {
        adSpend: true,
        clicks: true,
        prints: true,
        directAmount: true,
        indirectAmount: true,
        totalAmount: true,
        unitsQuantity: true,
        organicUnitsQuantity: true,
        organicUnitsAmount: true,
        organicItemsQuantity: true,
        advertisingItemsQuantity: true,
      },
    });
    return this.toSummary(rows);
  }

  async getCampaignsByUserId(
    userId: string,
    filters: SnapshotFilters & { campaignId?: string },
  ): Promise<DailyAdCampaignSnapshotRow[]> {
    const accountScope = this.buildAccountScope(filters);
    const rows = await this.prisma.dailyAdCampaignSnapshot.findMany({
      where: {
        userId,
        ...accountScope,
        ...(filters.campaignId ? { campaignId: filters.campaignId } : {}),
        date: { gte: filters.dateFrom, lte: filters.dateTo },
      },
      orderBy: [{ campaignId: "asc" }, { date: "asc" }],
    });
    return rows as DailyAdCampaignSnapshotRow[];
  }

  async getLatestCampaignsByUserId(
    userId: string,
    campaignId: string,
    filters: Pick<SnapshotFilters, "accountIds" | "marketplace">,
  ): Promise<DailyAdCampaignSnapshotRow[]> {
    const accountScope = this.buildAccountScope(filters);
    const rows = await this.prisma.dailyAdCampaignSnapshot.findMany({
      where: {
        userId,
        campaignId,
        ...accountScope,
      },
      orderBy: [{ marketplaceAccountId: "asc" }, { date: "desc" }],
      distinct: ["marketplaceAccountId"],
    });
    return rows as DailyAdCampaignSnapshotRow[];
  }

  // ─── Item-level ────────────────────────────────────────────────────────────────

  async upsertManyItems(data: UpsertDailyAdItemSnapshotData[]): Promise<void> {
    if (data.length === 0) return;
    await Promise.all(
      data.map((d) =>
        this.prisma.dailyAdItemSnapshot.upsert({
          where: {
            marketplaceAccountId_itemId_campaignId_date: {
              marketplaceAccountId: d.marketplaceAccountId,
              itemId: d.itemId,
              campaignId: d.campaignId,
              date: d.date,
            },
          },
          create: d,
          update: {
            adSpend: d.adSpend,
            clicks: d.clicks,
            prints: d.prints,
            ctr: d.ctr,
            cpc: d.cpc,
            acos: d.acos,
            roas: d.roas,
            directAmount: d.directAmount,
            indirectAmount: d.indirectAmount,
            totalAmount: d.totalAmount,
            unitsQuantity: d.unitsQuantity,
            organicUnitsQuantity: d.organicUnitsQuantity,
            organicUnitsAmount: d.organicUnitsAmount,
            organicItemsQuantity: d.organicItemsQuantity,
            advertisingItemsQuantity: d.advertisingItemsQuantity,
            campaignType: d.campaignType,
            attributionModel: d.attributionModel,
            sourceMetricFamily: d.sourceMetricFamily,
            metricAvailability: d.metricAvailability,
            attributedOrders: d.attributedOrders,
            attributedItemsSold: d.attributedItemsSold,
          },
        }),
      ),
    );
  }

  async getOrCreateAuditRun(input: {
    id?: string;
    marketplaceAccountId: string;
    kind: AdsAuditRunKind;
    dateFrom: Date;
    dateTo: Date;
    manualFailureId?: string;
  }) {
    if (input.id) {
      const existing = await this.prisma.adsAuditRun.findFirst({
        where: {
          id: input.id,
          marketplaceAccountId: input.marketplaceAccountId,
          kind: input.kind,
          dateFrom: input.dateFrom,
          dateTo: input.dateTo,
        },
      });
      if (!existing) {
        throw new Error(
          `Ads audit run ${input.id} não pertence ao escopo informado`,
        );
      }
      return existing;
    }

    return this.prisma.$transaction(async (tx) => {
      const scope = [
        input.marketplaceAccountId,
        input.kind,
        input.dateFrom.toISOString(),
        input.dateTo.toISOString(),
      ].join(":");
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`ads-audit-scope:${scope}`}, 0))::text AS lock`,
      );
      const active = await tx.adsAuditRun.findFirst({
        where: {
          marketplaceAccountId: input.marketplaceAccountId,
          kind: input.kind,
          dateFrom: input.dateFrom,
          dateTo: input.dateTo,
          status: {
            in: [
              AdsAuditRunStatus.PENDING,
              AdsAuditRunStatus.FETCHING,
              AdsAuditRunStatus.RETRY_WAIT,
              AdsAuditRunStatus.READY_TO_PROMOTE,
              AdsAuditRunStatus.PROMOTING,
            ],
          },
        },
        orderBy: { createdAt: "desc" },
      });
      if (active) {
        if (input.manualFailureId && !active.manualFailureId) {
          return tx.adsAuditRun.update({
            where: { id: active.id },
            data: { manualFailureId: input.manualFailureId },
          });
        }
        return active;
      }
      return tx.adsAuditRun.create({
        data: {
          marketplaceAccountId: input.marketplaceAccountId,
          kind: input.kind,
          dateFrom: input.dateFrom,
          dateTo: input.dateTo,
          manualFailureId: input.manualFailureId ?? null,
        },
      });
    });
  }

  async stageAccountAuditPage(
    runId: string,
    data: UpsertDailyAdSnapshotData[],
    nextOffset: number | null,
  ) {
    return this.prisma.$transaction(async (tx) => {
      if (data.length > 0) {
        await tx.adsAuditAccountStage.deleteMany({
          where: { runId, date: { in: data.map((row) => row.date) } },
        });
        await tx.adsAuditAccountStage.createMany({
          data: data.map((row) => ({ runId, ...row })),
          skipDuplicates: true,
        });
      }
      const status =
        nextOffset === null
          ? AdsAuditRunStatus.READY_TO_PROMOTE
          : AdsAuditRunStatus.FETCHING;
      const updated = await tx.adsAuditRun.update({
        where: { id: runId },
        data: { status, nextOffset: nextOffset ?? 0 },
      });
      if (nextOffset !== null) return updated;
      const rows = await tx.adsAuditAccountStage.findMany({ where: { runId } });
      return tx.adsAuditRun.update({
        where: { id: runId },
        data: { expectedChecksum: this.checksumAccountRows(rows) },
      });
    });
  }

  async stageCampaignAuditPage(
    runId: string,
    data: UpsertDailyAdCampaignSnapshotData[],
    nextOffset: number | null,
  ) {
    return this.prisma.$transaction(async (tx) => {
      if (data.length > 0) {
        await tx.adsAuditCampaignStage.deleteMany({
          where: {
            runId,
            OR: data.map((row) => ({
              campaignId: row.campaignId,
              date: row.date,
            })),
          },
        });
        await tx.adsAuditCampaignStage.createMany({
          data: data.map((row) => ({ runId, ...row })),
          skipDuplicates: true,
        });
      }
      const status =
        nextOffset === null
          ? AdsAuditRunStatus.READY_TO_PROMOTE
          : AdsAuditRunStatus.FETCHING;
      const updated = await tx.adsAuditRun.update({
        where: { id: runId },
        data: {
          status,
          nextOffset: nextOffset ?? 0,
        },
      });
      if (nextOffset !== null) return updated;

      const rows = await tx.adsAuditCampaignStage.findMany({
        where: { runId },
      });
      return tx.adsAuditRun.update({
        where: { id: runId },
        data: { expectedChecksum: this.checksumCampaignRows(rows) },
      });
    });
  }

  async claimAuditRun(
    id: string,
    leaseOwner: string,
    now = new Date(),
  ): Promise<boolean> {
    const result = await this.prisma.adsAuditRun.updateMany({
      where: {
        id,
        status: {
          in: [
            AdsAuditRunStatus.PENDING,
            AdsAuditRunStatus.FETCHING,
            AdsAuditRunStatus.RETRY_WAIT,
            AdsAuditRunStatus.READY_TO_PROMOTE,
          ],
        },
        OR: [
          { leaseOwner: null },
          { leaseExpiresAt: { lt: now } },
          { leaseOwner },
        ],
      },
      data: {
        leaseOwner,
        leaseExpiresAt: new Date(now.getTime() + 15 * 60_000),
      },
    });
    return result.count === 1;
  }

  async releaseAuditRun(id: string, leaseOwner: string): Promise<void> {
    await this.prisma.adsAuditRun.updateMany({
      where: { id, leaseOwner, status: { not: AdsAuditRunStatus.COMPLETED } },
      data: { leaseOwner: null, leaseExpiresAt: null },
    });
  }

  async markAuditRunRetryWait(
    id: string,
    leaseOwner: string,
  ): Promise<number | null> {
    const updated = await this.prisma.adsAuditRun.updateMany({
      where: { id, leaseOwner, status: { not: AdsAuditRunStatus.COMPLETED } },
      data: {
        status: AdsAuditRunStatus.RETRY_WAIT,
        checkCount: { increment: 1 },
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    if (updated.count !== 1) return null;
    const run = await this.prisma.adsAuditRun.findUnique({
      where: { id },
      select: { checkCount: true },
    });
    return run?.checkCount ?? null;
  }

  async markAuditRunFailed(id: string): Promise<void> {
    await this.prisma.adsAuditRun.updateMany({
      where: { id, status: { not: AdsAuditRunStatus.COMPLETED } },
      data: {
        status: AdsAuditRunStatus.FAILED,
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
  }

  async markIncompleteAuditRunsFailed(input: {
    marketplaceAccountId: string;
    dateFrom: Date;
    dateTo: Date;
  }): Promise<number> {
    const result = await this.prisma.adsAuditRun.updateMany({
      where: {
        marketplaceAccountId: input.marketplaceAccountId,
        dateFrom: input.dateFrom,
        dateTo: input.dateTo,
        status: { not: AdsAuditRunStatus.COMPLETED },
      },
      data: {
        status: AdsAuditRunStatus.FAILED,
        leaseOwner: null,
        leaseExpiresAt: null,
      },
    });
    return result.count;
  }

  async stageItemAuditPage(
    runId: string,
    data: UpsertDailyAdItemSnapshotData[],
    nextOffset: number | null,
  ) {
    return this.prisma.$transaction(async (tx) => {
      if (data.length > 0) {
        await tx.adsAuditItemStage.deleteMany({
          where: {
            runId,
            OR: data.map((row) => ({
              itemId: row.itemId,
              campaignId: row.campaignId,
              date: row.date,
            })),
          },
        });
        await tx.adsAuditItemStage.createMany({
          data: data.map((row) => ({ runId, ...row })),
          skipDuplicates: true,
        });
      }
      const status =
        nextOffset === null
          ? AdsAuditRunStatus.READY_TO_PROMOTE
          : AdsAuditRunStatus.FETCHING;
      const updated = await tx.adsAuditRun.update({
        where: { id: runId },
        data: {
          status,
          nextOffset: nextOffset ?? 0,
        },
      });
      if (nextOffset !== null) return updated;

      const rows = await tx.adsAuditItemStage.findMany({ where: { runId } });
      return tx.adsAuditRun.update({
        where: { id: runId },
        data: { expectedChecksum: this.checksumItemRows(rows) },
      });
    });
  }

  /**
   * Promove o conjunto Shopee Ads em uma única transação. Nenhuma família
   * canônica fica visível se conta, campanhas ou itens falharem no staging ou
   * na validação de checksum.
   */
  async promoteShopeeAdsAuditBundle(input: {
    marketplaceAccountId: string;
    dateFrom: Date;
    dateTo: Date;
    runIds: { account?: string; campaigns?: string; items?: string };
  }): Promise<void> {
    const ids = [
      input.runIds.account,
      input.runIds.campaigns,
      input.runIds.items,
    ].filter((id): id is string => Boolean(id));
    if (ids.length === 0) return;

    await this.withPromotionTransactionRetry(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`shopee-ads-bundle:${input.marketplaceAccountId}:${input.dateFrom.toISOString()}:${input.dateTo.toISOString()}`}, 0))::text AS lock`,
      );
      const runs = await tx.adsAuditRun.findMany({ where: { id: { in: ids } } });
      if (runs.length !== ids.length) {
        throw new Error("Shopee Ads bundle contém staging inexistente");
      }
      for (const run of runs) {
        if (
          run.marketplaceAccountId !== input.marketplaceAccountId ||
          run.dateFrom.getTime() !== input.dateFrom.getTime() ||
          run.dateTo.getTime() !== input.dateTo.getTime()
        ) {
          throw new Error("Shopee Ads bundle não pertence ao escopo informado");
        }
      }
      if (runs.every((run) => run.status === AdsAuditRunStatus.COMPLETED)) return;
      if (runs.some((run) => run.status !== AdsAuditRunStatus.READY_TO_PROMOTE)) {
        throw new Error("Shopee Ads bundle ainda não está pronto para promoção");
      }
      const runById = new Map(runs.map((run) => [run.id, run]));
      const actualChecksums = new Map<string, string>();
      const accountRows = input.runIds.account
        ? await tx.adsAuditAccountStage.findMany({
            where: { runId: input.runIds.account },
            orderBy: { date: "asc" },
          })
        : [];
      const campaignRows = input.runIds.campaigns
        ? await tx.adsAuditCampaignStage.findMany({
            where: { runId: input.runIds.campaigns },
            orderBy: [{ campaignId: "asc" }, { date: "asc" }],
          })
        : [];
      const itemRows = input.runIds.items
        ? await tx.adsAuditItemStage.findMany({
            where: { runId: input.runIds.items },
            orderBy: [{ itemId: "asc" }, { campaignId: "asc" }, { date: "asc" }],
          })
        : [];

      await tx.adsAuditRun.updateMany({
        where: { id: { in: ids } },
        data: { status: AdsAuditRunStatus.PROMOTING },
      });

      let dailyRows: UpsertDailyAdSnapshotData[] = [];
      if (input.runIds.account) {
        await tx.dailyAdSnapshot.deleteMany({
          where: {
            marketplaceAccountId: input.marketplaceAccountId,
            date: { gte: input.dateFrom, lte: input.dateTo },
          },
        });
        dailyRows = accountRows.map(
          ({ id: _id, runId: _runId, createdAt: _createdAt, ...row }) => row,
        );
        if (dailyRows.length > 0) {
          await tx.dailyAdSnapshot.createMany({ data: dailyRows });
        }
      }
      if (input.runIds.campaigns) {
        await tx.dailyAdCampaignSnapshot.deleteMany({
          where: {
            marketplaceAccountId: input.marketplaceAccountId,
            date: { gte: input.dateFrom, lte: input.dateTo },
          },
        });
        if (campaignRows.length > 0) {
          await tx.dailyAdCampaignSnapshot.createMany({
            data: campaignRows.map(
              ({ id: _id, runId: _runId, createdAt: _createdAt, ...row }) => row,
            ),
          });
        }
      }
      if (input.runIds.items) {
        await tx.dailyAdItemSnapshot.deleteMany({
          where: {
            marketplaceAccountId: input.marketplaceAccountId,
            date: { gte: input.dateFrom, lte: input.dateTo },
          },
        });
        if (itemRows.length > 0) {
          await tx.dailyAdItemSnapshot.createMany({
            data: itemRows.map(
              ({ id: _id, runId: _runId, createdAt: _createdAt, ...row }) => row,
            ),
          });
        }
      }

      if (input.runIds.account) {
        await this.refreshCampaignDerivedFinancialSnapshots(tx, {
          marketplaceAccountId: input.marketplaceAccountId,
          dateFrom: input.dateFrom,
          dateTo: input.dateTo,
          dailyRows,
        });
      }

      if (input.runIds.account) {
        const canonical = await tx.dailyAdSnapshot.findMany({
          where: {
            marketplaceAccountId: input.marketplaceAccountId,
            date: { gte: input.dateFrom, lte: input.dateTo },
          },
        });
        const run = runById.get(input.runIds.account);
        const actualChecksum = this.checksumAccountRows(canonical);
        if (!run?.expectedChecksum || actualChecksum !== run.expectedChecksum) {
          throw new Error("Checksum inválido ao promover conta Shopee Ads");
        }
        actualChecksums.set(input.runIds.account, actualChecksum);
      }
      if (input.runIds.campaigns) {
        const canonical = await tx.dailyAdCampaignSnapshot.findMany({
          where: {
            marketplaceAccountId: input.marketplaceAccountId,
            date: { gte: input.dateFrom, lte: input.dateTo },
          },
        });
        const run = runById.get(input.runIds.campaigns);
        const actualChecksum = this.checksumCampaignRows(canonical);
        if (!run?.expectedChecksum || actualChecksum !== run.expectedChecksum) {
          throw new Error("Checksum inválido ao promover campanhas Shopee Ads");
        }
        actualChecksums.set(input.runIds.campaigns, actualChecksum);
      }
      if (input.runIds.items) {
        const canonical = await tx.dailyAdItemSnapshot.findMany({
          where: {
            marketplaceAccountId: input.marketplaceAccountId,
            date: { gte: input.dateFrom, lte: input.dateTo },
          },
        });
        const run = runById.get(input.runIds.items);
        const actualChecksum = this.checksumItemRows(canonical);
        if (!run?.expectedChecksum || actualChecksum !== run.expectedChecksum) {
          throw new Error("Checksum inválido ao promover anúncios Shopee Ads");
        }
        actualChecksums.set(input.runIds.items, actualChecksum);
      }

      const completedAt = new Date();
      for (const id of ids) {
        await tx.adsAuditRun.update({
          where: { id },
          data: {
            status: AdsAuditRunStatus.COMPLETED,
            actualChecksum: actualChecksums.get(id),
            completedAt,
            leaseOwner: null,
            leaseExpiresAt: null,
          },
        });
      }
    });
  }

  async promoteAccountAuditRun(runId: string) {
    return this.withPromotionTransactionRetry(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`ads-audit:${runId}`}, 0))::text AS lock`,
      );
      const run = await tx.adsAuditRun.findUnique({ where: { id: runId } });
      if (!run) throw new Error(`Ads audit run ${runId} não encontrado`);
      if (run.status === AdsAuditRunStatus.COMPLETED) return run;
      if (run.status !== AdsAuditRunStatus.READY_TO_PROMOTE) {
        throw new Error(`Ads audit run ${runId} não está pronto para promoção`);
      }
      await tx.adsAuditRun.update({
        where: { id: runId },
        data: { status: AdsAuditRunStatus.PROMOTING },
      });
      const staged = await tx.adsAuditAccountStage.findMany({
        where: { runId },
        orderBy: { date: "asc" },
      });
      await tx.dailyAdSnapshot.deleteMany({
        where: {
          marketplaceAccountId: run.marketplaceAccountId,
          date: { gte: run.dateFrom, lte: run.dateTo },
        },
      });
      const dailyRows: UpsertDailyAdSnapshotData[] = staged.map(
        ({ id: _id, runId: _runId, createdAt: _createdAt, ...row }) => row,
      );
      if (dailyRows.length > 0) {
        await tx.dailyAdSnapshot.createMany({ data: dailyRows });
      }
      await this.refreshCampaignDerivedFinancialSnapshots(tx, {
        marketplaceAccountId: run.marketplaceAccountId,
        dateFrom: run.dateFrom,
        dateTo: run.dateTo,
        dailyRows,
      });
      const canonical = await tx.dailyAdSnapshot.findMany({
        where: {
          marketplaceAccountId: run.marketplaceAccountId,
          date: { gte: run.dateFrom, lte: run.dateTo },
        },
      });
      const actualChecksum = this.checksumAccountRows(canonical);
      if (!run.expectedChecksum || actualChecksum !== run.expectedChecksum) {
        throw new Error(`Checksum inválido ao promover Ads audit run ${runId}`);
      }
      return tx.adsAuditRun.update({
        where: { id: runId },
        data: {
          status: AdsAuditRunStatus.COMPLETED,
          actualChecksum,
          completedAt: new Date(),
          leaseOwner: null,
          leaseExpiresAt: null,
        },
      });
    });
  }

  async promoteCampaignAuditRun(
    runId: string,
    options: { rebuildAccountDaily?: boolean } = {},
  ) {
    return this.withPromotionTransactionRetry(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`ads-audit:${runId}`}, 0))::text AS lock`,
      );
      const run = await tx.adsAuditRun.findUnique({ where: { id: runId } });
      if (!run) throw new Error(`Ads audit run ${runId} não encontrado`);
      if (run.status === AdsAuditRunStatus.COMPLETED) return run;
      if (run.status !== AdsAuditRunStatus.READY_TO_PROMOTE) {
        throw new Error(`Ads audit run ${runId} não está pronto para promoção`);
      }
      await tx.adsAuditRun.update({
        where: { id: runId },
        data: { status: AdsAuditRunStatus.PROMOTING },
      });
      const staged = await tx.adsAuditCampaignStage.findMany({
        where: { runId },
        orderBy: [{ campaignId: "asc" }, { date: "asc" }],
      });
      await tx.dailyAdCampaignSnapshot.deleteMany({
        where: {
          marketplaceAccountId: run.marketplaceAccountId,
          date: { gte: run.dateFrom, lte: run.dateTo },
        },
      });
      if (staged.length > 0) {
        await tx.dailyAdCampaignSnapshot.createMany({
          data: staged.map(
            ({ id: _id, runId: _runId, createdAt: _createdAt, ...row }) => row,
          ),
        });
      }

      if (options.rebuildAccountDaily !== false) {
        const dailyRows = this.resolveAccountRollups(staged, []).map((row) =>
          this.toDailySnapshotData(row),
        );
        await tx.dailyAdSnapshot.deleteMany({
          where: {
            marketplaceAccountId: run.marketplaceAccountId,
            date: { gte: run.dateFrom, lte: run.dateTo },
          },
        });
        if (dailyRows.length > 0) {
          await tx.dailyAdSnapshot.createMany({ data: dailyRows });
        }

        await this.refreshCampaignDerivedFinancialSnapshots(tx, {
          marketplaceAccountId: run.marketplaceAccountId,
          dateFrom: run.dateFrom,
          dateTo: run.dateTo,
          dailyRows,
        });
      }

      const canonical = await tx.dailyAdCampaignSnapshot.findMany({
        where: {
          marketplaceAccountId: run.marketplaceAccountId,
          date: { gte: run.dateFrom, lte: run.dateTo },
        },
      });
      const actualChecksum = this.checksumCampaignRows(canonical);
      if (!run.expectedChecksum || actualChecksum !== run.expectedChecksum) {
        throw new Error(`Checksum inválido ao promover Ads audit run ${runId}`);
      }
      return tx.adsAuditRun.update({
        where: { id: runId },
        data: {
          status: AdsAuditRunStatus.COMPLETED,
          actualChecksum,
          completedAt: new Date(),
          leaseOwner: null,
          leaseExpiresAt: null,
        },
      });
    });
  }

  async promoteItemAuditRun(runId: string) {
    return this.withPromotionTransactionRetry(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`ads-audit:${runId}`}, 0))::text AS lock`,
      );
      const run = await tx.adsAuditRun.findUnique({ where: { id: runId } });
      if (!run) throw new Error(`Ads audit run ${runId} não encontrado`);
      if (run.status === AdsAuditRunStatus.COMPLETED) return run;
      if (run.status !== AdsAuditRunStatus.READY_TO_PROMOTE) {
        throw new Error(`Ads audit run ${runId} não está pronto para promoção`);
      }
      await tx.adsAuditRun.update({
        where: { id: runId },
        data: { status: AdsAuditRunStatus.PROMOTING },
      });
      const staged = await tx.adsAuditItemStage.findMany({
        where: { runId },
        orderBy: [{ itemId: "asc" }, { campaignId: "asc" }, { date: "asc" }],
      });
      await tx.dailyAdItemSnapshot.deleteMany({
        where: {
          marketplaceAccountId: run.marketplaceAccountId,
          date: { gte: run.dateFrom, lte: run.dateTo },
        },
      });
      if (staged.length > 0) {
        await tx.dailyAdItemSnapshot.createMany({
          data: staged.map(
            ({ id: _id, runId: _runId, createdAt: _createdAt, ...row }) => row,
          ),
        });
      }
      const canonical = await tx.dailyAdItemSnapshot.findMany({
        where: {
          marketplaceAccountId: run.marketplaceAccountId,
          date: { gte: run.dateFrom, lte: run.dateTo },
        },
      });
      const actualChecksum = this.checksumItemRows(canonical);
      if (!run.expectedChecksum || actualChecksum !== run.expectedChecksum) {
        throw new Error(`Checksum inválido ao promover Ads audit run ${runId}`);
      }
      return tx.adsAuditRun.update({
        where: { id: runId },
        data: {
          status: AdsAuditRunStatus.COMPLETED,
          actualChecksum,
          completedAt: new Date(),
          leaseOwner: null,
          leaseExpiresAt: null,
        },
      });
    });
  }

  async deleteAbandonedAuditRuns(before: Date, take: number): Promise<number> {
    const rows = await this.prisma.adsAuditRun.findMany({
      where: {
        updatedAt: { lt: before },
        status: { not: AdsAuditRunStatus.PROMOTING },
        OR: [
          { leaseOwner: null },
          { leaseExpiresAt: null },
          { leaseExpiresAt: { lt: new Date() } },
        ],
      },
      select: { id: true },
      orderBy: { updatedAt: "asc" },
      take,
    });
    if (rows.length === 0) return 0;
    const result = await this.prisma.adsAuditRun.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    return result.count;
  }

  async getItemSummaryByAccountAndDate(
    marketplaceAccountId: string,
    date: Date,
  ): Promise<AdsSnapshotMetricsSummary> {
    const rows = await this.prisma.dailyAdItemSnapshot.findMany({
      where: { marketplaceAccountId, date },
      select: {
        adSpend: true,
        clicks: true,
        prints: true,
        directAmount: true,
        indirectAmount: true,
        totalAmount: true,
        unitsQuantity: true,
        organicUnitsQuantity: true,
        organicUnitsAmount: true,
        organicItemsQuantity: true,
        advertisingItemsQuantity: true,
      },
    });
    return this.toSummary(rows);
  }

  async getItemsByUserId(
    userId: string,
    filters: SnapshotFilters & { campaignId?: string },
  ): Promise<DailyAdItemSnapshotRow[]> {
    const accountScope = this.buildAccountScope(filters);
    const rows = await this.prisma.dailyAdItemSnapshot.findMany({
      where: {
        userId,
        ...accountScope,
        ...(filters.campaignId ? { campaignId: filters.campaignId } : {}),
        date: { gte: filters.dateFrom, lte: filters.dateTo },
      },
      orderBy: [{ itemId: "asc" }, { date: "asc" }],
    });
    return rows as DailyAdItemSnapshotRow[];
  }

  private buildAccountScope(
    filters: Pick<SnapshotFilters, "accountIds" | "marketplace">,
  ): { marketplaceAccountId?: { in: string[] }; marketplace?: Marketplace } {
    if (filters.accountIds !== undefined) {
      return { marketplaceAccountId: { in: filters.accountIds } };
    }
    if (filters.marketplace) return { marketplace: filters.marketplace };
    return {};
  }

  private accountRollupCampaignSelect() {
    return {
      userId: true,
      marketplaceAccountId: true,
      marketplace: true,
      date: true,
      adSpend: true,
      clicks: true,
      prints: true,
      directAmount: true,
      indirectAmount: true,
      totalAmount: true,
      organicUnitsAmount: true,
      sov: true,
      cvr: true,
    } satisfies Prisma.DailyAdCampaignSnapshotSelect;
  }

  private accountRollupDailySelect() {
    return {
      userId: true,
      marketplaceAccountId: true,
      marketplace: true,
      date: true,
      adSpend: true,
      clicks: true,
      prints: true,
      ctr: true,
      cpc: true,
      acos: true,
      roas: true,
      cvr: true,
      directAmount: true,
      indirectAmount: true,
      totalAmount: true,
      organicUnitsAmount: true,
      sov: true,
    } satisfies Prisma.DailyAdSnapshotSelect;
  }

  private resolveAccountRollups(
    campaignRows: DailyAdCampaignMetricRow[],
    dailyRows: DailyAdLegacyMetricRow[],
  ): DailyAdAccountRollup[] {
    const campaignTotals = new Map<string, MutableAccountRollup>();

    for (const row of campaignRows) {
      // Shopee's shop-level daily snapshot is authoritative. Its campaign set
      // can be partial, so it must never be summed into an account rollup.
      if (row.marketplace === Marketplace.SHOPEE) continue;
      const key = this.accountDateKey(row.marketplaceAccountId, row.date);
      const current = campaignTotals.get(key) ?? {
        userId: row.userId,
        marketplaceAccountId: row.marketplaceAccountId,
        marketplace: row.marketplace,
        date: row.date,
        adSpend: 0,
        clicks: 0,
        prints: 0,
        directAmount: 0,
        indirectAmount: 0,
        totalAmount: 0,
        organicUnitsAmount: 0,
        sovNumerator: 0,
        cvrNumerator: 0,
      };

      current.adSpend += row.adSpend ?? 0;
      current.clicks += row.clicks ?? 0;
      current.prints += row.prints ?? 0;
      current.directAmount += row.directAmount ?? 0;
      current.indirectAmount += row.indirectAmount ?? 0;
      current.totalAmount += row.totalAmount ?? 0;
      current.organicUnitsAmount += row.organicUnitsAmount ?? 0;
      current.sovNumerator += (row.sov ?? 0) * (row.adSpend ?? 0);
      current.cvrNumerator += (row.cvr ?? 0) * (row.clicks ?? 0);
      campaignTotals.set(key, current);
    }

    const rollups = new Map<string, DailyAdAccountRollup>();
    for (const [key, total] of campaignTotals) {
      rollups.set(key, this.finalizeCampaignRollup(total));
    }

    for (const row of dailyRows) {
      const key = this.accountDateKey(row.marketplaceAccountId, row.date);
      if (rollups.has(key)) continue;
      rollups.set(key, {
        userId: row.userId,
        marketplaceAccountId: row.marketplaceAccountId,
        marketplace: row.marketplace,
        date: row.date,
        adSpend: row.adSpend,
        clicks: row.clicks,
        prints: row.prints,
        ctr: row.ctr,
        cpc: row.cpc,
        acos: row.acos,
        roas: row.roas,
        cvr: row.cvr,
        directAmount: row.directAmount,
        indirectAmount: row.indirectAmount,
        totalAmount: row.totalAmount,
        organicUnitsAmount: row.organicUnitsAmount,
        sov: row.sov,
        source: "daily",
      });
    }

    return Array.from(rollups.values()).sort((left, right) => {
      const accountOrder = left.marketplaceAccountId.localeCompare(
        right.marketplaceAccountId,
      );
      if (accountOrder !== 0) return accountOrder;
      return left.date.getTime() - right.date.getTime();
    });
  }

  private finalizeCampaignRollup(
    total: MutableAccountRollup,
  ): DailyAdAccountRollup {
    return {
      userId: total.userId,
      marketplaceAccountId: total.marketplaceAccountId,
      marketplace: total.marketplace,
      date: total.date,
      adSpend: total.adSpend,
      clicks: total.clicks,
      prints: total.prints,
      ctr: total.prints > 0 ? total.clicks / total.prints : 0,
      cpc: total.clicks > 0 ? total.adSpend / total.clicks : 0,
      acos:
        total.totalAmount > 0 ? (total.adSpend / total.totalAmount) * 100 : 0,
      roas: total.adSpend > 0 ? total.totalAmount / total.adSpend : 0,
      cvr: total.clicks > 0 ? total.cvrNumerator / total.clicks : 0,
      directAmount: total.directAmount,
      indirectAmount: total.indirectAmount,
      totalAmount: total.totalAmount,
      organicUnitsAmount: total.organicUnitsAmount,
      sov: total.adSpend > 0 ? total.sovNumerator / total.adSpend : 0,
      source: "campaigns",
    };
  }

  private toDailySnapshotData(
    rollup: DailyAdAccountRollup,
  ): UpsertDailyAdSnapshotData {
    return {
      marketplaceAccountId: rollup.marketplaceAccountId,
      userId: rollup.userId,
      marketplace: rollup.marketplace,
      date: rollup.date,
      adSpend: rollup.adSpend,
      clicks: rollup.clicks,
      prints: rollup.prints,
      ctr: rollup.ctr,
      cpc: rollup.cpc,
      acos: rollup.acos,
      roas: rollup.roas,
      cvr: rollup.cvr,
      directAmount: rollup.directAmount,
      indirectAmount: rollup.indirectAmount,
      totalAmount: rollup.totalAmount,
      organicUnitsAmount: rollup.organicUnitsAmount,
      sov: rollup.sov,
    };
  }

  private accountDateKey(marketplaceAccountId: string, date: Date): string {
    return `${marketplaceAccountId}:${date.toISOString().slice(0, 10)}`;
  }

  private toSummary(
    rows: Array<{
      adSpend: number;
      clicks: number;
      prints: number;
      directAmount: number;
      indirectAmount: number;
      totalAmount: number;
      unitsQuantity?: number;
      organicUnitsQuantity?: number;
      organicUnitsAmount?: number;
      organicItemsQuantity?: number;
      advertisingItemsQuantity?: number;
    }>,
  ): AdsSnapshotMetricsSummary {
    return rows.reduce<AdsSnapshotMetricsSummary>(
      (acc, row) => {
        acc.rowCount += 1;
        acc.cost += row.adSpend;
        acc.clicks += row.clicks;
        acc.prints += row.prints;
        acc.directAmount += row.directAmount;
        acc.indirectAmount += row.indirectAmount;
        acc.totalAmount += row.totalAmount;
        acc.unitsQuantity += row.unitsQuantity ?? 0;
        acc.organicUnitsQuantity += row.organicUnitsQuantity ?? 0;
        acc.organicUnitsAmount += row.organicUnitsAmount ?? 0;
        acc.organicItemsQuantity += row.organicItemsQuantity ?? 0;
        acc.advertisingItemsQuantity += row.advertisingItemsQuantity ?? 0;
        return acc;
      },
      {
        rowCount: 0,
        cost: 0,
        clicks: 0,
        prints: 0,
        directAmount: 0,
        indirectAmount: 0,
        totalAmount: 0,
        unitsQuantity: 0,
        organicUnitsQuantity: 0,
        organicUnitsAmount: 0,
        organicItemsQuantity: 0,
        advertisingItemsQuantity: 0,
      },
    );
  }

  private checksumCampaignRows(
    rows: Array<{
      campaignId: string;
      date: Date;
      adSpend: number;
      clicks: number;
      prints: number;
      directAmount: number;
      indirectAmount: number;
      totalAmount: number;
      unitsQuantity: number;
      organicUnitsQuantity: number;
      organicUnitsAmount: number;
      organicItemsQuantity: number;
      advertisingItemsQuantity: number;
    }>,
  ): string {
    return this.checksumAuditRows(
      rows.map((row) => ({
        key: `${row.campaignId}:${row.date.toISOString()}`,
        ...row,
      })),
    );
  }

  private checksumAccountRows(
    rows: Array<{
      date: Date;
      adSpend: number;
      clicks: number;
      prints: number;
      directAmount: number;
      indirectAmount: number;
      totalAmount: number;
      organicUnitsAmount: number;
    }>,
  ): string {
    return this.checksumAuditRows(
      rows.map((row) => ({
        key: row.date.toISOString(),
        ...row,
        unitsQuantity: 0,
        organicUnitsQuantity: 0,
        organicItemsQuantity: 0,
        advertisingItemsQuantity: 0,
      })),
    );
  }

  private async refreshCampaignDerivedFinancialSnapshots(
    tx: Prisma.TransactionClient,
    input: {
      marketplaceAccountId: string;
      dateFrom: Date;
      dateTo: Date;
      dailyRows: UpsertDailyAdSnapshotData[];
    },
  ): Promise<void> {
    const spendByDay = new Map(
      input.dailyRows.map((row) => [row.date.toISOString(), row.adSpend]),
    );
    const affectedMonths = new Map<string, Date>();
    const cursor = new Date(input.dateFrom);
    while (cursor <= input.dateTo) {
      const day = new Date(cursor);
      const monthKey = new Date(
        Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1),
      );
      affectedMonths.set(monthKey.toISOString(), monthKey);
      const revenue = await tx.dailyRevenueSnapshot.findUnique({
        where: {
          marketplaceAccountId_date: {
            marketplaceAccountId: input.marketplaceAccountId,
            date: day,
          },
        },
        select: { revenue: true },
      });
      if (revenue) {
        const adSpend = spendByDay.get(day.toISOString()) ?? 0;
        const grossProfit = revenue.revenue - adSpend;
        await tx.dailyRevenueSnapshot.update({
          where: {
            marketplaceAccountId_date: {
              marketplaceAccountId: input.marketplaceAccountId,
              date: day,
            },
          },
          data: {
            adSpend,
            grossProfit,
            profitMargin:
              revenue.revenue > 0 ? (grossProfit / revenue.revenue) * 100 : 0,
          },
        });
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    const account = await tx.marketplaceAccount.findUnique({
      where: { id: input.marketplaceAccountId },
      select: { userId: true },
    });
    if (!account || affectedMonths.size === 0) return;
    await tx.financialStatementSnapshot.updateMany({
      where: {
        userId: account.userId,
        monthKey: { in: [...affectedMonths.values()] },
        OR: [
          { marketplaceAccountId: input.marketplaceAccountId },
          { marketplaceAccountId: null },
        ],
      },
      data: { status: FinancialStatementStatus.STALE },
    });
  }

  private async withPromotionTransactionRetry<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        return await this.prisma.$transaction(operation, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 10_000,
          timeout: 30_000,
        });
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== "P2034" ||
          attempt === 3
        ) {
          throw error;
        }
        const delayMs = attempt * 20 + Math.floor(Math.random() * 20);
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      }
    }
    throw new Error("Unreachable Ads promotion retry state");
  }

  private checksumItemRows(
    rows: Array<{
      itemId: string;
      campaignId: string;
      date: Date;
      adSpend: number;
      clicks: number;
      prints: number;
      directAmount: number;
      indirectAmount: number;
      totalAmount: number;
      unitsQuantity: number;
      organicUnitsQuantity: number;
      organicUnitsAmount: number;
      organicItemsQuantity: number;
      advertisingItemsQuantity: number;
    }>,
  ): string {
    return this.checksumAuditRows(
      rows.map((row) => ({
        key: `${row.itemId}:${row.campaignId}:${row.date.toISOString()}`,
        ...row,
      })),
    );
  }

  private checksumAuditRows(
    rows: Array<{
      key: string;
      adSpend: number;
      clicks: number;
      prints: number;
      directAmount: number;
      indirectAmount: number;
      totalAmount: number;
      unitsQuantity: number;
      organicUnitsQuantity: number;
      organicUnitsAmount: number;
      organicItemsQuantity: number;
      advertisingItemsQuantity: number;
    }>,
  ): string {
    const normalized = rows
      .map((row) => ({
        key: row.key,
        cost: row.adSpend,
        clicks: row.clicks,
        prints: row.prints,
        directAmount: row.directAmount,
        indirectAmount: row.indirectAmount,
        totalAmount: row.totalAmount,
        unitsQuantity: row.unitsQuantity,
        organicUnitsQuantity: row.organicUnitsQuantity,
        organicUnitsAmount: row.organicUnitsAmount,
        organicItemsQuantity: row.organicItemsQuantity,
        advertisingItemsQuantity: row.advertisingItemsQuantity,
      }))
      .sort((left, right) => left.key.localeCompare(right.key));
    const totals = normalized.reduce(
      (acc, row) => {
        acc.cost += row.cost;
        acc.unitsQuantity += row.unitsQuantity;
        acc.totalAmount += row.totalAmount;
        return acc;
      },
      {
        rowCount: normalized.length,
        cost: 0,
        unitsQuantity: 0,
        totalAmount: 0,
      },
    );
    const hash = createHash("sha256")
      .update(JSON.stringify(normalized))
      .digest("hex");
    return JSON.stringify({ ...totals, hash });
  }
}
