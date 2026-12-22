import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import axios from "axios";
import {
  IntegrationsService,
} from "../integrations/integrations.service";
import { MarketplaceAccountRepository } from "../marketplace-accounts/marketplace-account.repository";
import type { IMarketplaceIntegration } from "../integrations/base/marketplace.interface";
import type {
  NormalizedMarketplaceReturn,
  NormalizedPostPurchaseClaim,
  NormalizedReturnOrder,
} from "../integrations/base/marketplace.types";
import { MlRateLimitError } from "../integrations/mercadolivre/errors/ml-rate-limit.error";
import { PostPurchaseRepository } from "./post-purchase.repository";
import {
  PostPurchaseReconcileResult,
  SyncPostPurchaseClaimResult,
  UpsertMarketplaceReturnInput,
  isActiveMarketplaceReturn,
} from "./post-purchase.types";

const POST_PURCHASE_CLAIM_SEARCH_STATUSES = ["opened", "closed"] as const;

@Injectable()
export class PostPurchaseService {
  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly postPurchaseRepository: PostPurchaseRepository,
  ) {}

  async syncClaim(
    marketplaceAccountId: string,
    claimId: string,
  ): Promise<SyncPostPurchaseClaimResult> {
    const { account, integration } =
      await this.resolveAccountIntegration(marketplaceAccountId);
    const result = await this.syncClaimForAccount(account, integration, claimId);

    return {
      claimId: result.claimId,
      returnedOrderExternalIds: result.returnedOrderExternalIds,
    };
  }

  async reconcileUpdatedClaims(
    marketplaceAccountId: string,
    options?: {
      daysBack?: number;
      dateField?: "date_created" | "last_updated";
      dateFrom?: Date;
      dateTo?: Date;
      pageLimit?: number;
    },
  ): Promise<PostPurchaseReconcileResult> {
    const { account, integration } =
      await this.resolveAccountIntegration(marketplaceAccountId);
    const dateTo = options?.dateTo ?? new Date();
    const daysBack = Math.max(options?.daysBack ?? 2, 1);
    const dateFrom =
      options?.dateFrom ??
      new Date(dateTo.getTime() - daysBack * 24 * 60 * 60 * 1000);
    const dateField = options?.dateField ?? "last_updated";
    const pageLimit = Math.min(Math.max(options?.pageLimit ?? 100, 1), 100);

    let offset = 0;
    let total = 0;
    let pagesFetched = 0;
    let claimsSeen = 0;
    let claimsSkippedUnchanged = 0;
    let claimsSynced = 0;
    let claimsWithoutReturn = 0;
    let returnsFetched = 0;
    const returnedOrderExternalIds = new Set<string>();
    const failures: PostPurchaseReconcileResult["failures"] = [];

    for (const status of POST_PURCHASE_CLAIM_SEARCH_STATUSES) {
      offset = 0;
      total = 0;

      do {
        const page = await integration.searchPostPurchaseClaims(account.id, {
          sellerId: account.externalId,
          status,
          dateField,
          dateFrom,
          dateTo,
          limit: pageLimit,
          offset,
        });

        pagesFetched += 1;
        total = page.total;
        offset = page.offset + page.limit;

        for (const claim of page.claims) {
          claimsSeen += 1;
          const shouldSkip = await this.isClaimAlreadySynced(
            account.id,
            claim,
          );
          if (shouldSkip) {
            claimsSkippedUnchanged += 1;
            continue;
          }

          try {
            const result = await this.syncClaimForAccount(
              account,
              integration,
              claim.externalClaimId,
            );
            claimsSynced += 1;
            returnsFetched += result.returnsFetched;
            if (!result.hasReturn) {
              claimsWithoutReturn += 1;
            }
            for (const orderId of result.returnedOrderExternalIds) {
              returnedOrderExternalIds.add(orderId);
            }
          } catch (err: unknown) {
            if (err instanceof MlRateLimitError) {
              throw err;
            }
            failures.push({
              claimId: claim.externalClaimId,
              error: err instanceof Error ? err.message : String(err),
              statusCode: this.extractStatusCode(err),
            });
          }
        }
      } while (offset < total);
    }

    return {
      windowFrom: dateFrom,
      windowTo: dateTo,
      pagesFetched,
      claimsSeen,
      claimsSkippedUnchanged,
      claimsSynced,
      claimsWithoutReturn,
      returnsFetched,
      returnedOrderExternalIds: Array.from(returnedOrderExternalIds),
      failures,
    };
  }

  private async resolveAccountIntegration(marketplaceAccountId: string): Promise<{
    account: NonNullable<
      Awaited<ReturnType<MarketplaceAccountRepository["findById"]>>
    >;
    integration: IMarketplaceIntegration;
  }> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) {
      throw new NotFoundException(
        `MarketplaceAccount ${marketplaceAccountId} não encontrada`,
      );
    }

    const integration = this.integrationsService.resolve(account.marketplace);
    return { account, integration };
  }

  private async syncClaimForAccount(
    account: NonNullable<
      Awaited<ReturnType<MarketplaceAccountRepository["findById"]>>
    >,
    integration: IMarketplaceIntegration,
    claimId: string,
  ): Promise<{
    claimId: string;
    hasReturn: boolean;
    returnsFetched: number;
    returnedOrderExternalIds: string[];
  }> {
    const claim = await integration.getPostPurchaseClaim(account.id, claimId);
    const claimInput = {
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace: account.marketplace,
      externalClaimId: claim.externalClaimId,
      resource: claim.resource ?? null,
      status: claim.status ?? null,
      stage: claim.stage ?? null,
      type: claim.type ?? null,
      reasonId: claim.reasonId ?? null,
      relatedEntities: this.toJsonOrNull(claim.relatedEntities),
      raw: this.toJsonOrNull(claim.raw),
      dateCreated: claim.dateCreated ?? null,
      lastUpdated: claim.lastUpdated ?? null,
    };

    const hasReturn = this.hasReturnSignal(claim);
    const returns = hasReturn
      ? await integration.getPostPurchaseClaimReturns(account.id, claim.externalClaimId)
      : [];

    const returnRows = this.buildReturnRows(
      account.id,
      account.userId,
      account.marketplace,
      returns,
    );

    const applied = await this.postPurchaseRepository.persistClaimWithReturns(claimInput, returnRows);

    return {
      claimId: claim.externalClaimId,
      hasReturn,
      returnsFetched: applied ? returns.length : 0,
      returnedOrderExternalIds: Array.from(
        new Set(
          (applied ? returnRows : [])
            .filter((row) => isActiveMarketplaceReturn(row))
            .map((row) => row.orderExternalId),
        ),
      ),
    };
  }

  private async isClaimAlreadySynced(
    marketplaceAccountId: string,
    claim: NormalizedPostPurchaseClaim,
  ): Promise<boolean> {
    if (!claim.lastUpdated) return false;
    const existing = await this.postPurchaseRepository.findClaimByExternalId(
      marketplaceAccountId,
      claim.externalClaimId,
    );
    // Legacy rows have no completion marker and are retried inside the existing window.
    if (!existing?.returnsSyncedVersion || !existing.lastUpdated) return false;
    if (existing.returnsSyncedVersion.getTime() !== existing.lastUpdated.getTime()) return false;
    return existing.returnsSyncedVersion.getTime() >= claim.lastUpdated.getTime();
  }

  private hasReturnSignal(claim: NormalizedPostPurchaseClaim): boolean {
    const type = claim.type?.trim().toLowerCase();
    if (type === "return" || type === "returns") return true;
    return this.containsReturnEntity(claim.relatedEntities);
  }

  private containsReturnEntity(value: unknown): boolean {
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      return normalized === "return" || normalized === "returns";
    }
    if (Array.isArray(value)) {
      return value.some((entry) => this.containsReturnEntity(entry));
    }
    if (typeof value === "object" && value !== null) {
      return Object.values(value as Record<string, unknown>).some((entry) =>
        this.containsReturnEntity(entry),
      );
    }
    return false;
  }

  private extractStatusCode(err: unknown): number | null {
    return axios.isAxiosError(err) ? (err.response?.status ?? null) : null;
  }

  private buildReturnRows(
    marketplaceAccountId: string,
    userId: string,
    marketplace: UpsertMarketplaceReturnInput["marketplace"],
    returns: NormalizedMarketplaceReturn[],
  ): UpsertMarketplaceReturnInput[] {
    return returns.flatMap((returnData) => {
      const orders = this.resolveReturnOrders(returnData);
      return orders.map((order) => ({
        marketplaceAccountId,
        userId,
        marketplace,
        externalClaimId: returnData.externalClaimId,
        externalReturnId: returnData.externalReturnId,
        orderExternalId: order.orderExternalId,
        itemId: order.itemId ?? null,
        variationId: order.variationId ?? null,
        contextType: order.contextType ?? null,
        resourceType: returnData.resourceType ?? null,
        resourceId: returnData.resourceId ?? null,
        subtype: returnData.subtype ?? null,
        status: returnData.status ?? null,
        statusMoney: returnData.statusMoney ?? null,
        refundAt: returnData.refundAt ?? null,
        totalQuantity: order.totalQuantity ?? null,
        returnQuantity: order.returnQuantity ?? null,
        raw: this.toJsonOrNull(returnData.raw),
        dateCreated: returnData.dateCreated ?? null,
        dateClosed: returnData.dateClosed ?? null,
        lastUpdated: returnData.lastUpdated ?? null,
      }));
    });
  }

  private resolveReturnOrders(
    returnData: NormalizedMarketplaceReturn,
  ): NormalizedReturnOrder[] {
    if (returnData.orders.length > 0) return returnData.orders;
    if (returnData.resourceType === "order" && returnData.resourceId) {
      return [{ orderExternalId: returnData.resourceId }];
    }
    return [];
  }

  private toJsonOrNull(value: unknown): Prisma.InputJsonValue | null {
    if (value === null || value === undefined) return null;
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }
}
