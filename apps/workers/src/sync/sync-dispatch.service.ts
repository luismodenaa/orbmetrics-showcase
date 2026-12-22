import { Injectable, Logger } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import {
  CacheService,
  MarketplaceAccountRepository,
  PostPurchaseService,
  SnapshotService,
  SYNC_QUEUES,
  SyncEventService,
} from "@orbmetrics/core";
import { ItemsSyncService } from "./services/items-sync.service";
import { OrdersSyncService } from "./services/orders-sync.service";
import { PromotionsWebhookService } from "./services/promotions-webhook.service";
import { ShippingCostMonitoringQueueService } from "./services/shipping-cost-monitoring-queue.service";
import { AdsRefreshQueueService } from "./services/ads-refresh-queue.service";
import { SYNC_EVENT_STATUSES, SYNC_EVENT_TYPES } from "./sync-observability";

@Injectable()
export class SyncDispatchService {
  private readonly logger = new Logger(SyncDispatchService.name);

  constructor(
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly cacheService: CacheService,
    private readonly snapshotService: SnapshotService,
    private readonly syncEventService: SyncEventService,
    private readonly ordersSyncService: OrdersSyncService,
    private readonly itemsSyncService: ItemsSyncService,
    private readonly promotionsWebhookService: PromotionsWebhookService,
    private readonly postPurchaseService: PostPurchaseService,
    private readonly shippingCostMonitoringQueue: ShippingCostMonitoringQueueService,
    private readonly adsRefreshQueueService: AdsRefreshQueueService,
  ) {}

  async syncResourceByExternalUser(
    externalUserId: string,
    marketplace: Marketplace,
    topic: string,
    resource: string,
    options?: { providerDeliveryId?: string; queueName?: string },
  ): Promise<void> {
    const accounts = await this.accountRepository.findAllByExternalId(
      externalUserId,
      marketplace,
    );
    const activeAccounts = accounts.filter((candidate) => candidate.isActive);

    if (activeAccounts.length === 0) {
      this.logger.warn(
        `MarketplaceAccount ativo não encontrado para externalUserId=${externalUserId} marketplace=${marketplace}`,
      );
      return;
    }

    if (activeAccounts.length > 1) {
      this.logger.error(
        `Webhook ambíguo para externalUserId=${externalUserId} marketplace=${marketplace} activeAccounts=${activeAccounts.map((account) => account.id).join(",")}`,
      );
      return;
    }

    const account = activeAccounts[0];

    await this.syncEventService.recordSafe({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace,
      source: "webhook",
      queueName: options?.queueName ?? SYNC_QUEUES.WEBHOOK_INGEST,
      eventType: SYNC_EVENT_TYPES.RESOURCE_SYNC_STARTED,
      phase: topic,
      status: SYNC_EVENT_STATUSES.RUNNING,
      message: `Sincronização via webhook para recurso ${resource}`,
    });

    if (topic === "orders_v2") {
      const orderId = this.extractResourceId(resource);
      if (!orderId) {
        this.logger.warn(`Não foi possível extrair orderId de: ${resource}`);
        return;
      }
      const persisted = await this.ordersSyncService.syncSingleOrder(
        account.id,
        marketplace,
        orderId,
        { source: "webhook" },
      );
      if (!persisted) return;
      await this.syncEventService.recordSafe({
        marketplaceAccountId: account.id,
        userId: account.userId,
        marketplace,
        source: "webhook",
        queueName: options?.queueName ?? SYNC_QUEUES.WEBHOOK_INGEST,
        eventType: SYNC_EVENT_TYPES.ORDER_PERSISTED,
        phase: "orders_v2",
        status: SYNC_EVENT_STATUSES.COMPLETED,
        message: "Pedido do webhook persistido",
      });
      await this.snapshotService.buildSnapshotsForAccount(account.id);
      await this.enqueueAdsAfterWebhook(account);
      await this.accountRepository.update(account.id, {
        lastSyncAt: new Date(),
      });
    } else if (topic === "items") {
      const itemId = this.extractResourceId(resource);
      if (!itemId) {
        this.logger.warn(`Não foi possível extrair itemId de: ${resource}`);
        return;
      }
      await this.itemsSyncService.syncSingleItem(
        account.id,
        marketplace,
        itemId,
      );
    } else if (topic === "post_purchase") {
      const claimId = this.extractPostPurchaseClaimId(resource);
      if (!claimId) {
        this.logger.warn(`Não foi possível extrair claimId de: ${resource}`);
        return;
      }
      await this.postPurchaseService.syncClaim(account.id, claimId);
      await this.snapshotService.buildSnapshotsForAccount(account.id);
    } else if (topic === "shipments") {
      const shipmentExternalId = this.extractResourceId(resource);
      if (!shipmentExternalId || !/^\d+$/.test(shipmentExternalId)) {
        this.logger.warn(
          `Não foi possível extrair shipmentId válido de: ${resource}`,
        );
        return;
      }
      await this.shippingCostMonitoringQueue.enqueue({
        marketplaceAccountId: account.id,
        marketplace,
        shipmentExternalId,
        source: "webhook",
        providerDeliveryId: options?.providerDeliveryId,
      });
    } else if (topic === "public_candidates") {
      await this.promotionsWebhookService.handleCandidate(account.id, resource);
    } else if (topic === "public_offers") {
      await this.promotionsWebhookService.handleOffer(account.id, resource);
    }

    await this.invalidateDashboardCache(account.userId);
    await this.syncEventService.recordSafe({
      marketplaceAccountId: account.id,
      userId: account.userId,
      marketplace,
      source: "webhook",
      queueName: options?.queueName ?? SYNC_QUEUES.WEBHOOK_INGEST,
      eventType: SYNC_EVENT_TYPES.RESOURCE_SYNC_COMPLETED,
      phase: topic,
      status: SYNC_EVENT_STATUSES.COMPLETED,
      message: `Sincronização via webhook concluída para recurso ${resource}`,
    });
  }

  async syncRecentOrders(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    daysBack = 90,
    options?: {
      mode?: "recent" | "audit";
      dateFilter?: "date_closed" | "date_last_updated";
    },
  ): Promise<Awaited<ReturnType<OrdersSyncService["syncRecentOrders"]>>> {
    return this.ordersSyncService.syncRecentOrders(
      marketplaceAccountId,
      marketplace,
      daysBack,
      options,
    );
  }

  async syncSingleOrder(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    orderId: string,
  ): Promise<Awaited<ReturnType<OrdersSyncService["syncSingleOrder"]>>> {
    return this.ordersSyncService.syncSingleOrder(
      marketplaceAccountId,
      marketplace,
      orderId,
    );
  }

  async syncItems(
    marketplaceAccountId: string,
    marketplace: Marketplace,
  ): Promise<number> {
    return this.itemsSyncService.syncItems(marketplaceAccountId, marketplace);
  }

  async initialSync(
    marketplaceAccountId: string,
    marketplace: Marketplace,
  ): Promise<void> {
    this.logger.log(
      `Iniciando sync inicial para conta ${marketplaceAccountId} (${marketplace})`,
    );

    await Promise.all([
      this.ordersSyncService.syncRecentOrders(
        marketplaceAccountId,
        marketplace,
        90,
      ),
      this.itemsSyncService.syncItems(marketplaceAccountId, marketplace),
    ]);

    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (account) {
      await this.snapshotService.buildSnapshotsForAccount(marketplaceAccountId);
      await this.invalidateDashboardCache(account.userId);
    }

    this.logger.log(
      `Sync inicial concluído para conta ${marketplaceAccountId}`,
    );
  }

  private async invalidateDashboardCache(userId: string): Promise<void> {
    await this.cacheService.delPattern(`dashboard:${userId}:*`);
    await this.cacheService.del(`dashboard:${userId}`);
  }

  private async enqueueAdsAfterWebhook(account: {
    id: string;
    marketplace: Marketplace;
    userId: string;
    hasProductAds: boolean;
    advertiserId: string | null;
  }): Promise<void> {
    if (!account.hasProductAds || !account.advertiserId) return;
    try {
      const result = await this.adsRefreshQueueService.enqueueClosedDayRefresh(
        account,
        { enforceBackpressure: true },
      );
      if (!result.enqueued) {
        this.logger.warn(
          `Ads D-1 não foi enfileirado após webhook da conta ${account.id} por backpressure; o scheduler fará a recuperação`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Ads D-1 não pôde ser enfileirado após webhook da conta ${account.id}; o scheduler fará a recuperação: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private extractResourceId(
    resource: string | null | undefined,
  ): string | null {
    if (typeof resource !== "string") {
      return null;
    }

    const trimmed = resource.trim();
    if (!trimmed) {
      return null;
    }

    try {
      const url = new URL(trimmed);
      const pathnameParts = url.pathname.split("/").filter(Boolean);
      return pathnameParts.length > 0
        ? pathnameParts[pathnameParts.length - 1]
        : null;
    } catch {
      const sanitized = trimmed.split("?")[0]?.split("#")[0] ?? trimmed;
      const parts = sanitized.split("/").filter(Boolean);
      if (parts.length > 0) {
        return parts[parts.length - 1];
      }
      return sanitized || null;
    }
  }

  private extractPostPurchaseClaimId(
    resource: string | null | undefined,
  ): string | null {
    if (typeof resource !== "string") return null;
    const trimmed = resource.trim();
    if (!trimmed) return null;

    const pathname = (() => {
      try {
        return new URL(trimmed).pathname;
      } catch {
        return trimmed.split("?")[0]?.split("#")[0] ?? trimmed;
      }
    })();
    const parts = pathname.split("/").filter(Boolean);
    const claimIndex = parts.findIndex((part) => part === "claims");
    const claimId = claimIndex >= 0 ? parts[claimIndex + 1] : null;
    return claimId && /^\d+$/.test(claimId) ? claimId : null;
  }
}
