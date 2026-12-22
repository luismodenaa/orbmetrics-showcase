import { Injectable } from "@nestjs/common";
import type { MarketplacePostPurchaseClaim } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  RETURN_INACTIVE_STATUSES,
  UpsertMarketplaceReturnInput,
  UpsertPostPurchaseClaimInput,
} from "./post-purchase.types";

export interface ActiveMarketplaceReturnRow {
  orderExternalId: string;
  itemId: string | null;
  variationId: string | null;
  contextType: string | null;
  totalQuantity: number | null;
  returnQuantity: number | null;
}

@Injectable()
export class PostPurchaseRepository {
  constructor(private readonly prisma: PrismaService) {}

  findClaimByExternalId(
    marketplaceAccountId: string,
    externalClaimId: string,
  ): Promise<Pick<MarketplacePostPurchaseClaim, "id" | "lastUpdated" | "returnsSyncedVersion"> | null> {
    return this.prisma.marketplacePostPurchaseClaim.findUnique({
      where: {
        marketplaceAccountId_externalClaimId: {
          marketplaceAccountId,
          externalClaimId,
        },
      },
      select: {
        id: true,
        lastUpdated: true,
        returnsSyncedVersion: true,
      },
    });
  }

  async persistClaimWithReturns(
    data: UpsertPostPurchaseClaimInput,
    returns: UpsertMarketplaceReturnInput[],
  ): Promise<boolean> {
    if (returns.some((row) => row.marketplaceAccountId !== data.marketplaceAccountId
      || row.userId !== data.userId || row.marketplace !== data.marketplace
      || row.externalClaimId !== data.externalClaimId)) {
      throw new Error("Devolução fora do escopo da claim");
    }
    // The lock covers the account: two different claims can share a return key.
    // HTTP reads happen before this short database-only transaction.
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`post-purchase:${data.marketplaceAccountId}`}, 0))`;
      const existing = await tx.marketplacePostPurchaseClaim.findUnique({
        where: { marketplaceAccountId_externalClaimId: {
          marketplaceAccountId: data.marketplaceAccountId,
          externalClaimId: data.externalClaimId,
        } },
        select: { lastUpdated: true },
      });
      if (existing?.lastUpdated && (!data.lastUpdated || existing.lastUpdated > data.lastUpdated)) {
        return false;
      }
      const claim = await tx.marketplacePostPurchaseClaim.upsert({
        where: {
          marketplaceAccountId_externalClaimId: {
            marketplaceAccountId: data.marketplaceAccountId,
            externalClaimId: data.externalClaimId,
          },
        },
        create: { ...data, returnsSyncedVersion: data.lastUpdated ?? null },
        update: {
          resource: data.resource ?? null,
          status: data.status ?? null,
          stage: data.stage ?? null,
          type: data.type ?? null,
          reasonId: data.reasonId ?? null,
          relatedEntities: data.relatedEntities ?? undefined,
          raw: data.raw ?? undefined,
          dateCreated: data.dateCreated ?? null,
          lastUpdated: data.lastUpdated ?? null,
          syncedAt: new Date(),
          returnsSyncedVersion: data.lastUpdated ?? null,
        },
      });
      let complete = true;
      for (const row of returns) {
        const previous = await tx.marketplaceReturn.findUnique({
          where: { marketplaceAccountId_externalReturnId_orderExternalId: {
            marketplaceAccountId: row.marketplaceAccountId,
            externalReturnId: row.externalReturnId,
            orderExternalId: row.orderExternalId,
          } },
          select: { lastUpdated: true },
        });
        if (previous?.lastUpdated) {
          if (!row.lastUpdated) {
            // An unversioned response cannot supersede versioned data or confirm completion.
            complete = false;
            continue;
          }
          if (previous.lastUpdated > row.lastUpdated) continue;
        }
        await tx.marketplaceReturn.upsert({
          where: {
            marketplaceAccountId_externalReturnId_orderExternalId: {
              marketplaceAccountId: row.marketplaceAccountId,
              externalReturnId: row.externalReturnId,
              orderExternalId: row.orderExternalId,
            },
          },
          create: { ...row, postPurchaseClaimId: claim.id },
          update: {
            postPurchaseClaimId: claim.id,
            userId: row.userId,
            marketplace: row.marketplace,
            externalClaimId: row.externalClaimId,
            itemId: row.itemId ?? null,
            variationId: row.variationId ?? null,
            contextType: row.contextType ?? null,
            resourceType: row.resourceType ?? null,
            resourceId: row.resourceId ?? null,
            subtype: row.subtype ?? null,
            status: row.status ?? null,
            statusMoney: row.statusMoney ?? null,
            refundAt: row.refundAt ?? null,
            totalQuantity: row.totalQuantity ?? null,
            returnQuantity: row.returnQuantity ?? null,
            raw: row.raw ?? undefined,
            dateCreated: row.dateCreated ?? null,
            dateClosed: row.dateClosed ?? null,
            lastUpdated: row.lastUpdated ?? null,
            syncedAt: new Date(),
          },
        });
      }
      if (!complete) {
        await tx.marketplacePostPurchaseClaim.update({
          where: { id: claim.id }, data: { returnsSyncedVersion: null },
        });
      }
      return true;
    });
  }

  async findReturnedOrderExternalIdsForAccount(
    marketplaceAccountId: string,
  ): Promise<Set<string>> {
    const rows = await this.findActiveReturnsForAccount(marketplaceAccountId);
    return new Set(rows.map((row) => row.orderExternalId));
  }

  async findActiveReturnsForAccount(
    marketplaceAccountId: string,
  ): Promise<ActiveMarketplaceReturnRow[]> {
    return this.prisma.marketplaceReturn.findMany({
      where: {
        marketplaceAccountId,
        OR: [
          { statusMoney: "refunded" },
          {
            status: {
              notIn: [...RETURN_INACTIVE_STATUSES],
            },
          },
        ],
      },
      select: {
        orderExternalId: true,
        itemId: true,
        variationId: true,
        contextType: true,
        totalQuantity: true,
        returnQuantity: true,
      },
    });
  }
}
