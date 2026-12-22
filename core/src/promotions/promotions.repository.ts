import { Injectable } from "@nestjs/common";
import { Marketplace, type Promotion } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import type {
  IPromotionsRepository,
  PromotionListRecord,
  SellerCampaignParticipationRecord,
  PromotionWithItemsRecord,
  UpsertPromotionInput,
  UpsertPromotionItemInput,
} from "./interfaces/i-promotions.repository";

const PROMOTION_PARTICIPATING_ITEM_STATUSES = [
  "active",
  "started",
  "pending",
  "paused",
  "finished",
] as const;

const SELLER_CAMPAIGN_COMPARISON_ITEM_STATUSES = [
  "active",
  "started",
  "pending",
  "paused",
] as const;

const SELLER_CAMPAIGN_COMPARISON_PROMOTION_STATUSES = [
  "pending",
  "started",
] as const;

const PROMOTIONS_WRITE_TRANSACTION_OPTIONS = {
  maxWait: 5_000,
  timeout: 30_000,
} as const;

@Injectable()
export class PromotionsRepository implements IPromotionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsertPromotion(input: UpsertPromotionInput): Promise<Promotion> {
    const marketplace = input.marketplace as Marketplace;
    const now = new Date();
    const shared = {
      userId: input.userId,
      marketplace,
      type: input.type,
      status: input.status,
      name: input.name,
      startDate: input.startDate ?? null,
      finishDate: input.finishDate ?? null,
      deadlineDate: input.deadlineDate ?? null,
      subType: input.subType ?? null,
      benefitType: input.benefitType ?? null,
      benefitMeliPercent: input.benefitMeliPercent ?? null,
      benefitSellerPercent: input.benefitSellerPercent ?? null,
      syncedAt: now,
    };

    return this.prisma.promotion.upsert({
      where: {
        mlId_marketplaceAccountId: {
          mlId: input.mlId,
          marketplaceAccountId: input.marketplaceAccountId,
        },
      },
      create: {
        mlId: input.mlId,
        marketplaceAccountId: input.marketplaceAccountId,
        ...shared,
      },
      update: shared,
    });
  }

  /**
   * Substitui todos os itens de uma promoção atomicamente.
   * Estratégia delete+insert é segura porque sempre recebemos a lista completa do ML.
   */
  async upsertPromotionItems(
    promotionId: string,
    inputs: UpsertPromotionItemInput[],
  ): Promise<void> {
    if (inputs.length === 0) {
      await this.prisma.promotionItem.deleteMany({ where: { promotionId } });
      return;
    }

    const syncedAt = new Date();
    const data = inputs.map((input) => ({ ...input, syncedAt }));
    await this.prisma.$transaction(
      async (tx) => {
        await tx.promotionItem.deleteMany({ where: { promotionId } });
        await tx.promotionItem.createMany({ data });
      },
      PROMOTIONS_WRITE_TRANSACTION_OPTIONS,
    );
  }

  async findByAccount(marketplaceAccountId: string): Promise<PromotionListRecord[]> {
    return this.findByAccounts([marketplaceAccountId]);
  }

  async findByAccounts(
    marketplaceAccountIds: string[],
  ): Promise<PromotionListRecord[]> {
    if (marketplaceAccountIds.length === 0) return [];
    return this.prisma.promotion.findMany({
      where: { marketplaceAccountId: { in: marketplaceAccountIds } },
      include: {
        _count: {
          select: {
            items: {
              where: {
                status: { in: [...PROMOTION_PARTICIPATING_ITEM_STATUSES] },
              },
            },
          },
        },
      },
      orderBy: [{ status: "asc" }, { startDate: "desc" }],
    });
  }

  async deleteMissingByAccount(
    marketplaceAccountId: string,
    mlIdsToKeep: string[],
  ): Promise<void> {
    const now = new Date();
    const missingFilter = {
      marketplaceAccountId,
      ...(mlIdsToKeep.length > 0 ? { mlId: { notIn: mlIdsToKeep } } : {}),
    };

    await this.prisma.$transaction(
      async (tx) => {
        await tx.promotion.updateMany({
          where: {
            ...missingFilter,
            OR: [
              { type: "SELLER_CAMPAIGN" },
              {
                items: {
                  some: {
                    status: { in: [...PROMOTION_PARTICIPATING_ITEM_STATUSES] },
                  },
                },
              },
            ],
          },
          data: {
            status: "finished",
            syncedAt: now,
          },
        });
        await tx.promotion.deleteMany({
          where: {
            ...missingFilter,
            type: { not: "SELLER_CAMPAIGN" },
            items: {
              none: {
                status: { in: [...PROMOTION_PARTICIPATING_ITEM_STATUSES] },
              },
            },
          },
        });
      },
      PROMOTIONS_WRITE_TRANSACTION_OPTIONS,
    );
  }

  async findByMlIdWithItems(
    mlId: string,
    marketplaceAccountId: string,
  ): Promise<PromotionWithItemsRecord | null> {
    return this.prisma.promotion.findUnique({
      where: { mlId_marketplaceAccountId: { mlId, marketplaceAccountId } },
      include: { items: { orderBy: { dealPrice: "asc" } } },
    });
  }

  async findSellerCampaignParticipationsForItems(
    marketplaceAccountId: string,
    mlItemIds: string[],
    excludePromotionMlId?: string,
  ): Promise<SellerCampaignParticipationRecord[]> {
    const uniqueItemIds = Array.from(
      new Set(
        mlItemIds
          .map((itemId) => itemId.trim())
          .filter((itemId) => itemId.length > 0),
      ),
    );

    if (uniqueItemIds.length === 0) return [];

    return this.prisma.promotionItem.findMany({
      where: {
        marketplaceAccountId,
        mlItemId: { in: uniqueItemIds },
        status: { in: [...SELLER_CAMPAIGN_COMPARISON_ITEM_STATUSES] },
        promotion: {
          marketplaceAccountId,
          type: "SELLER_CAMPAIGN",
          status: { in: [...SELLER_CAMPAIGN_COMPARISON_PROMOTION_STATUSES] },
          ...(excludePromotionMlId ? { mlId: { not: excludePromotionMlId } } : {}),
        },
      },
      include: {
        promotion: {
          select: {
            mlId: true,
            name: true,
            status: true,
            startDate: true,
            finishDate: true,
            benefitMeliPercent: true,
            benefitSellerPercent: true,
          },
        },
      },
      orderBy: [{ mlItemId: "asc" }, { syncedAt: "desc" }],
    });
  }

  async deleteByMlId(mlId: string, marketplaceAccountId: string): Promise<void> {
    await this.prisma.promotion.deleteMany({
      where: { mlId, marketplaceAccountId },
    });
  }
}
