import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  MarketplaceAccount,
  PromotionListingPriceRollbackStatus,
  PromotionMutationItemStatus,
  PromotionMutationOperation,
  PromotionMutationRequest,
  PromotionMutationStatus,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
  EnqueuePromotionMutationInput,
  PromotionMutationComposerConfig,
} from "./promotion-mutation.types";

export type PromotionMutationRequestWithItems = PromotionMutationRequest & {
  items: Array<{
    id: string;
    requestId: string;
    mlItemId: string;
    dealPrice: number | null;
    topDealPrice: number | null;
    offerId: string | null;
    stock: number | null;
    listingPriceBefore: number | null;
    listingPriceRequested: number | null;
    listingPriceAppliedAt: Date | null;
    listingPriceRollbackStatus: PromotionListingPriceRollbackStatus;
    listingPriceRolledBackAt: Date | null;
    listingPriceRollbackError: string | null;
    status: PromotionMutationItemStatus;
    attempts: number;
    error: string | null;
    appliedAt: Date | null;
  }>;
};

export type PromotionMutationSummaryRecord = PromotionMutationRequest & {
  marketplaceAccount: Pick<
    MarketplaceAccount,
    "id" | "marketplace" | "externalId" | "sellerName"
  >;
};

export type PromotionMutationDetailRecord = PromotionMutationRequest & {
  marketplaceAccount: Pick<
    MarketplaceAccount,
    "id" | "marketplace" | "externalId" | "sellerName"
  >;
};

export type PromotionMutationItemRecord =
  PromotionMutationRequestWithItems["items"][number];

const ACTIVE_MUTATION_STATUSES: PromotionMutationStatus[] = [
  "QUEUED",
  "CREATING_CAMPAIGN",
  "APPLYING_ITEMS",
  "SYNCING",
];

const TERMINAL_MUTATION_STATUSES: PromotionMutationStatus[] = [
  "COMPLETED",
  "PARTIAL",
  "FAILED",
];

@Injectable()
export class PromotionMutationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createRequest(
    input: EnqueuePromotionMutationInput,
    identity?: { id?: string; jobId?: string },
  ): Promise<PromotionMutationRequest> {
    return this.prisma.promotionMutationRequest.create({
      data: {
        ...(identity?.id && { id: identity.id }),
        ...(identity?.jobId && { jobId: identity.jobId }),
        ownerId: input.ownerId,
        requestedByUserId: input.requestedByUserId,
        marketplaceAccountId: input.marketplaceAccountId,
        marketplace: input.marketplace,
        operation: input.operation as PromotionMutationOperation,
        sourcePromotionId: input.sourcePromotionId ?? null,
        campaignMlId: input.campaignMlId ?? null,
        campaignType: input.campaignType ?? null,
        campaignName: input.name,
        startDate: input.startDate,
        finishDate: input.finishDate,
        ...(input.composerConfig
          ? { composerConfig: input.composerConfig as Prisma.InputJsonValue }
          : {}),
        totalItems: input.items.length,
        ...(input.items.length > 0 && {
          items: {
            create: input.items.map((item) => ({
              mlItemId: item.mlItemId,
              dealPrice: item.dealPrice ?? null,
              topDealPrice: item.topDealPrice ?? null,
              offerId: item.offerId ?? null,
              stock: item.stock ?? null,
              listingPriceRequested: item.listingPrice ?? null,
            })),
          },
        }),
      },
    });
  }

  findWithItems(id: string): Promise<PromotionMutationRequestWithItems | null> {
    return this.prisma.promotionMutationRequest.findUnique({
      where: { id },
      include: { items: { orderBy: { createdAt: "asc" } } },
    });
  }

  findActiveForScope(
    ownerId: string,
    marketplaceAccountIds: string[],
  ): Promise<PromotionMutationSummaryRecord[]> {
    if (marketplaceAccountIds.length === 0) return Promise.resolve([]);

    return this.prisma.promotionMutationRequest.findMany({
      where: {
        ownerId,
        marketplaceAccountId: { in: marketplaceAccountIds },
        status: { in: ACTIVE_MUTATION_STATUSES },
      },
      include: {
        marketplaceAccount: {
          select: {
            id: true,
            marketplace: true,
            externalId: true,
            sellerName: true,
          },
        },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
  }

  findRecentForScope(
    ownerId: string,
    marketplaceAccountIds: string[],
    finishedAfter: Date,
    take = 5,
  ): Promise<PromotionMutationSummaryRecord[]> {
    if (marketplaceAccountIds.length === 0) return Promise.resolve([]);

    return this.prisma.promotionMutationRequest.findMany({
      where: {
        ownerId,
        marketplaceAccountId: { in: marketplaceAccountIds },
        status: { in: TERMINAL_MUTATION_STATUSES },
        finishedAt: { gte: finishedAfter },
      },
      include: {
        marketplaceAccount: {
          select: {
            id: true,
            marketplace: true,
            externalId: true,
            sellerName: true,
          },
        },
      },
      orderBy: [{ finishedAt: "desc" }, { id: "desc" }],
      take,
    });
  }

  findOwnedDetail(
    id: string,
    ownerId: string,
    marketplaceAccountIds: string[],
  ): Promise<PromotionMutationDetailRecord | null> {
    if (marketplaceAccountIds.length === 0) return Promise.resolve(null);

    return this.prisma.promotionMutationRequest.findFirst({
      where: {
        id,
        ownerId,
        marketplaceAccountId: { in: marketplaceAccountIds },
      },
      include: {
        marketplaceAccount: {
          select: {
            id: true,
            marketplace: true,
            externalId: true,
            sellerName: true,
          },
        },
      },
    });
  }

  async findItemIds(requestId: string): Promise<string[]> {
    const items = await this.prisma.promotionMutationItem.findMany({
      where: { requestId },
      select: { mlItemId: true },
    });
    return items.map((item) => item.mlItemId);
  }

  async findItemsPage(input: {
    requestId: string;
    itemStatus?: PromotionMutationItemStatus;
    search?: string;
    catalogExternalIds?: string[];
    page: number;
    pageSize: number;
  }): Promise<{
    items: PromotionMutationItemRecord[];
    page: number;
    total: number;
    totalPages: number;
  }> {
    const search = input.search?.trim() ?? "";
    const where: Prisma.PromotionMutationItemWhereInput = {
      requestId: input.requestId,
      ...(input.itemStatus ? { status: input.itemStatus } : {}),
      ...(search
        ? {
            OR: [
              { mlItemId: { contains: search, mode: "insensitive" } },
              ...(input.catalogExternalIds?.length
                ? [{ mlItemId: { in: input.catalogExternalIds } }]
                : []),
            ],
          }
        : {}),
    };
    const total = await this.prisma.promotionMutationItem.count({ where });
    const totalPages = Math.max(1, Math.ceil(total / input.pageSize));
    const page = Math.min(input.page, totalPages);
    const items =
      total === 0
        ? []
        : await this.prisma.promotionMutationItem.findMany({
            where,
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            skip: (page - 1) * input.pageSize,
            take: input.pageSize,
          });

    return { items, page, total, totalPages };
  }

  async findLatestComposerConfigForCampaign(
    marketplaceAccountId: string,
    campaignMlId: string,
  ): Promise<PromotionMutationComposerConfig | null> {
    const request = await this.prisma.promotionMutationRequest.findFirst({
      where: {
        marketplaceAccountId,
        campaignMlId,
        composerConfig: { not: Prisma.DbNull },
      },
      orderBy: { createdAt: "desc" },
      select: { composerConfig: true },
    });

    return (request?.composerConfig ?? null) as PromotionMutationComposerConfig | null;
  }

  markStatus(
    id: string,
    status: PromotionMutationStatus,
    data: {
      error?: string | null;
      startedAt?: Date | null;
      finishedAt?: Date | null;
      campaignMlId?: string | null;
      campaignType?: string | null;
    } = {},
  ): Promise<PromotionMutationRequest> {
    return this.prisma.promotionMutationRequest.update({
      where: { id },
      data: {
        status,
        ...(data.error !== undefined && { error: data.error }),
        ...(data.startedAt !== undefined && { startedAt: data.startedAt }),
        ...(data.finishedAt !== undefined && { finishedAt: data.finishedAt }),
        ...(data.campaignMlId !== undefined && { campaignMlId: data.campaignMlId }),
        ...(data.campaignType !== undefined && { campaignType: data.campaignType }),
      },
    });
  }

  setCampaignCreated(
    id: string,
    campaign: { id: string; type: string },
  ): Promise<PromotionMutationRequest> {
    return this.prisma.promotionMutationRequest.update({
      where: { id },
      data: {
        campaignMlId: campaign.id,
        campaignType: campaign.type,
        status: "APPLYING_ITEMS",
      },
    });
  }

  markItemSuccess(requestId: string, mlItemId: string): Promise<void> {
    return this.markItemTerminal(requestId, mlItemId, "SUCCESS", {
      status: "SUCCESS",
      error: null,
      appliedAt: new Date(),
      listingPriceRollbackStatus: "NOT_NEEDED",
      listingPriceRollbackError: null,
    });
  }

  markItemFailed(
    requestId: string,
    mlItemId: string,
    error: string,
  ): Promise<void> {
    return this.markItemTerminal(requestId, mlItemId, "FAILED", {
      status: "FAILED",
      error: error.slice(0, 2_000),
      appliedAt: null,
    });
  }

  markItemTransientRetry(
    requestId: string,
    mlItemId: string,
    error: string,
  ): Promise<void> {
    return this.updateItem(requestId, mlItemId, {
      status: "PENDING",
      error: error.slice(0, 2_000),
      appliedAt: null,
    });
  }

  async markPendingItemsFailed(
    requestId: string,
    error: string,
  ): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.promotionMutationItem.updateMany({
        where: { requestId, status: "PENDING" },
        data: {
          status: "FAILED",
          error: error.slice(0, 2_000),
          appliedAt: null,
          attempts: { increment: 1 },
        },
      });
      if (result.count > 0) {
        await tx.promotionMutationRequest.update({
          where: { id: requestId },
          data: {
            processedItems: { increment: result.count },
            failedItems: { increment: result.count },
          },
        });
      }
      return result.count;
    });
  }

  markListingPriceApplied(
    requestId: string,
    mlItemId: string,
    input: { before: number; requested: number },
  ): Promise<void> {
    return this.updateItem(requestId, mlItemId, {
      listingPriceBefore: input.before,
      listingPriceRequested: input.requested,
      listingPriceAppliedAt: new Date(),
      listingPriceRollbackStatus: "PENDING",
      listingPriceRolledBackAt: null,
      listingPriceRollbackError: null,
    }, { incrementAttempts: false });
  }

  markListingPriceRollback(
    requestId: string,
    mlItemId: string,
    status: PromotionListingPriceRollbackStatus,
    error?: string | null,
  ): Promise<void> {
    return this.updateItem(requestId, mlItemId, {
      listingPriceRollbackStatus: status,
      ...(status === "ROLLED_BACK"
        ? { listingPriceRolledBackAt: new Date() }
        : {}),
      ...(error !== undefined
        ? { listingPriceRollbackError: error?.slice(0, 2_000) ?? null }
        : {}),
    }, { incrementAttempts: false });
  }

  async refreshCounters(id: string): Promise<{
    totalItems: number;
    processedItems: number;
    successItems: number;
    failedItems: number;
  }> {
    const [successItems, failedItems, totalItems] = await Promise.all([
      this.prisma.promotionMutationItem.count({
        where: { requestId: id, status: "SUCCESS" },
      }),
      this.prisma.promotionMutationItem.count({
        where: { requestId: id, status: "FAILED" },
      }),
      this.prisma.promotionMutationItem.count({ where: { requestId: id } }),
    ]);
    const processedItems = successItems + failedItems;

    await this.prisma.promotionMutationRequest.update({
      where: { id },
      data: {
        totalItems,
        processedItems,
        successItems,
        failedItems,
      },
    });

    return { totalItems, processedItems, successItems, failedItems };
  }

  finish(
    id: string,
    status: Extract<PromotionMutationStatus, "COMPLETED" | "PARTIAL">,
    counters: {
      totalItems: number;
      processedItems: number;
      successItems: number;
      failedItems: number;
    },
    error?: string | null,
  ): Promise<PromotionMutationRequest> {
    return this.prisma.promotionMutationRequest.update({
      where: { id },
      data: {
        status,
        ...counters,
        error: error ?? null,
        finishedAt: new Date(),
      },
    });
  }

  fail(id: string, error: string): Promise<PromotionMutationRequest> {
    return this.prisma.promotionMutationRequest.update({
      where: { id },
      data: {
        status: "FAILED",
        error: error.slice(0, 2_000),
        finishedAt: new Date(),
      },
    });
  }

  private async updateItem(
    requestId: string,
    mlItemId: string,
    data: Prisma.PromotionMutationItemUpdateInput,
    options: { incrementAttempts?: boolean } = {},
  ): Promise<void> {
    await this.prisma.promotionMutationItem.update({
      where: {
        requestId_mlItemId: {
          requestId,
          mlItemId,
        },
      },
      data: {
        ...data,
        ...(options.incrementAttempts === false
          ? {}
          : { attempts: { increment: 1 } }),
      },
    });
  }

  private async markItemTerminal(
    requestId: string,
    mlItemId: string,
    status: Extract<PromotionMutationItemStatus, "SUCCESS" | "FAILED">,
    data: Prisma.PromotionMutationItemUpdateManyMutationInput,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.promotionMutationItem.updateMany({
        where: { requestId, mlItemId, status: "PENDING" },
        data: {
          ...data,
          attempts: { increment: 1 },
        },
      });
      if (result.count === 0) return;

      await tx.promotionMutationRequest.update({
        where: { id: requestId },
        data: {
          processedItems: { increment: 1 },
          ...(status === "SUCCESS"
            ? { successItems: { increment: 1 } }
            : { failedItems: { increment: 1 } }),
        },
      });
    });
  }
}
