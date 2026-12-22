import { Injectable, NotFoundException } from "@nestjs/common";
import { ItemRepository } from "../items/item.repository";
import type { IPromotionMutationQueryService } from "./interfaces/i-promotion-mutation-query.service";
import {
  PromotionMutationRepository,
  type PromotionMutationSummaryRecord,
} from "./promotion-mutation.repository";
import { presentPromotionMutationFailure } from "./promotion-mutation-failure.presenter";
import type {
  PromotionMutationDetailQuery,
  PromotionMutationDetailView,
  PromotionMutationFailureStageValue,
  PromotionMutationItemView,
  PromotionMutationListView,
  PromotionMutationSummaryView,
} from "./promotion-mutation.types";

const RECENT_MUTATION_WINDOW_MS = 24 * 60 * 60 * 1_000;

@Injectable()
export class PromotionMutationQueryService
  implements IPromotionMutationQueryService
{
  constructor(
    private readonly mutationRepository: PromotionMutationRepository,
    private readonly itemRepository: ItemRepository,
  ) {}

  async listForScope(input: {
    ownerId: string;
    currentUserId: string;
    marketplaceAccountIds: string[];
  }): Promise<PromotionMutationListView> {
    const [active, recent] = await Promise.all([
      this.mutationRepository.findActiveForScope(
        input.ownerId,
        input.marketplaceAccountIds,
      ),
      this.mutationRepository.findRecentForScope(
        input.ownerId,
        input.marketplaceAccountIds,
        new Date(Date.now() - RECENT_MUTATION_WINDOW_MS),
      ),
    ]);

    return {
      active: active.map((record) =>
        this.mapSummary(record, input.currentUserId),
      ),
      recent: recent.map((record) =>
        this.mapSummary(record, input.currentUserId),
      ),
      serverTime: new Date().toISOString(),
    };
  }

  async getDetail(input: {
    requestId: string;
    ownerId: string;
    currentUserId: string;
    marketplaceAccountIds: string[];
    query: PromotionMutationDetailQuery;
  }): Promise<PromotionMutationDetailView> {
    const request = await this.mutationRepository.findOwnedDetail(
      input.requestId,
      input.ownerId,
      input.marketplaceAccountIds,
    );
    if (!request) {
      throw new NotFoundException("Processamento de promoção não encontrado");
    }

    const search = input.query.search?.trim() ?? "";
    const requestItemIds = search
      ? await this.mutationRepository.findItemIds(request.id)
      : [];
    const catalogExternalIds = search
      ? await this.itemRepository.findExternalIdsByCatalogSearch(
          input.ownerId,
          search,
          {
            marketplaceAccountId: request.marketplaceAccountId,
            externalIds: requestItemIds,
          },
        )
      : [];
    const itemPage = await this.mutationRepository.findItemsPage({
      requestId: request.id,
      itemStatus: input.query.itemStatus,
      search,
      catalogExternalIds,
      page: input.query.page,
      pageSize: input.query.pageSize,
    });
    const requestView = this.mapSummary(request, input.currentUserId);
    const catalogItems = await this.itemRepository.findByExternalIdsForAccount(
      itemPage.items.map((item) => item.mlItemId),
      request.marketplaceAccountId,
    );
    const catalogById = new Map(
      catalogItems.map((item) => [item.externalId, item]),
    );
    const items = itemPage.items
      .map<PromotionMutationItemView>((item) => {
        const catalogItem = catalogById.get(item.mlItemId);
        return {
          mlItemId: item.mlItemId,
          title: catalogItem?.title?.trim() || item.mlItemId,
          thumbnail: catalogItem?.thumbnail ?? null,
          sku: catalogItem?.sku ?? null,
          status: item.status,
          outcome:
            item.status === "PENDING" && this.isTerminal(request.status)
              ? "NOT_PROCESSED"
              : item.status,
          attempts: item.attempts,
          dealPrice: item.dealPrice,
          topDealPrice: item.topDealPrice,
          stock: item.stock,
          failure:
            item.status === "FAILED"
              ? presentPromotionMutationFailure(item.error, {
                  stage: "item_application",
                })
              : null,
        };
      });

    return {
      request: requestView,
      items,
      paging: {
        page: itemPage.page,
        pageSize: input.query.pageSize,
        total: itemPage.total,
        totalPages: itemPage.totalPages,
      },
    };
  }

  private mapSummary(
    record: PromotionMutationSummaryRecord,
    currentUserId: string,
  ): PromotionMutationSummaryView {
    const total = Math.max(0, record.totalItems);
    const processed = Math.min(total, Math.max(0, record.processedItems));
    const remaining = Math.max(total - processed, 0);
    const terminal = this.isTerminal(record.status);
    const failureStage = this.resolveFailureStage(record);
    const accountLabel =
      record.marketplaceAccount.sellerName?.trim() ||
      record.marketplaceAccount.externalId;

    return {
      requestId: record.id,
      operation: record.operation,
      status: record.status,
      campaignName: record.campaignName,
      sourcePromotionId: record.sourcePromotionId,
      campaignMlId: record.campaignMlId,
      campaignType: record.campaignType,
      account: {
        id: record.marketplaceAccount.id,
        marketplace: record.marketplaceAccount.marketplace,
        label: accountLabel,
      },
      progress: {
        total,
        processed,
        succeeded: Math.max(0, record.successItems),
        failed: Math.max(0, record.failedItems),
        pending: terminal ? 0 : remaining,
        notProcessed: terminal ? remaining : 0,
      },
      failure:
        record.status === "FAILED" || record.status === "PARTIAL"
          ? presentPromotionMutationFailure(record.error, {
              stage: failureStage,
            })
          : null,
      failureStage,
      createdAt: record.createdAt.toISOString(),
      startedAt: record.startedAt?.toISOString() ?? null,
      updatedAt: record.updatedAt.toISOString(),
      finishedAt: record.finishedAt?.toISOString() ?? null,
      requestedByCurrentUser: record.requestedByUserId === currentUserId,
    };
  }

  private resolveFailureStage(
    record: PromotionMutationSummaryRecord,
  ): PromotionMutationFailureStageValue | null {
    if (record.status !== "FAILED" && record.status !== "PARTIAL") return null;

    const presented = presentPromotionMutationFailure(record.error);
    if (presented?.category === "account") return "account_validation";
    if (record.status === "PARTIAL") {
      return record.failedItems > 0 ? "item_application" : "final_sync";
    }
    if (!record.startedAt) return "queue";
    if (!record.campaignMlId) return "campaign_creation";
    if (record.processedItems < record.totalItems) return "item_application";
    return "final_sync";
  }

  private isTerminal(status: PromotionMutationSummaryRecord["status"]): boolean {
    return status === "COMPLETED" || status === "PARTIAL" || status === "FAILED";
  }
}
