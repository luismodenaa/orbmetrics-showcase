import { Injectable } from "@nestjs/common";
import { Marketplace, MarketplaceOnboardingState } from "@prisma/client";
import {
  MarketplaceOnboardingStateRepository,
  UpdateOnboardingStateInput,
} from "./marketplace-onboarding-state.repository";

export const ONBOARDING_PHASES = {
  ORDERS: "orders",
  ITEMS_SEARCH: "items_search",
  ITEMS_MULTIGET: "items_multiget",
  SNAPSHOTS: "snapshots",
  PROMOTIONS: "promotions",
  ADS_HISTORY: "ads_history",
  SHIPMENTS_HISTORY: "shipments_history",
  DONE: "done",
} as const;

@Injectable()
export class MarketplaceOnboardingStateService {
  constructor(
    private readonly repository: MarketplaceOnboardingStateRepository,
  ) {}

  async getOrInitialize(
    marketplaceAccountId: string,
    marketplace: Marketplace,
  ): Promise<MarketplaceOnboardingState> {
    const existing = await this.repository.findByMarketplaceAccountId(
      marketplaceAccountId,
    );
    if (existing) {
      return this.repository.update(marketplaceAccountId, {
        status: existing.status === "completed" ? "completed" : "running",
        startedAt: existing.startedAt ?? new Date(),
        anchorStartedAt: existing.anchorStartedAt ?? new Date(),
        lastCheckpointAt: new Date(),
      });
    }

    return this.repository.initialize({
      marketplaceAccountId,
      marketplace,
      anchorStartedAt: new Date(),
    });
  }

  async resetForFullSync(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    anchorStartedAt: Date,
  ): Promise<MarketplaceOnboardingState> {
    const existing = await this.repository.findByMarketplaceAccountId(
      marketplaceAccountId,
    );

    if (!existing) {
      return this.repository.initialize({
        marketplaceAccountId,
        marketplace,
        anchorStartedAt,
      });
    }

    return this.repository.update(marketplaceAccountId, {
      status: "idle",
      currentPhase: ONBOARDING_PHASES.ORDERS,
      ordersWindowIndex: 0,
      itemsStatusIndex: 0,
      itemsSearchOffset: 0,
      itemIdsBuffer: null,
      itemsMultigetIndex: 0,
      snapshotsCompleted: false,
      adsHistoryBatchIndex: 0,
      adsHistoryCampaignOffset: 0,
      lastErrorPhase: null,
      lastErrorMessage: null,
      rateLimitRetries: 0,
      anchorStartedAt,
      startedAt: null,
      lastCheckpointAt: anchorStartedAt,
      completedAt: null,
    });
  }

  async findByMarketplaceAccountId(
    marketplaceAccountId: string,
  ): Promise<MarketplaceOnboardingState | null> {
    return this.repository.findByMarketplaceAccountId(marketplaceAccountId);
  }

  markWaitingRetry(
    marketplaceAccountId: string,
    currentPhase: string,
    lastErrorMessage: string,
    retries: number,
  ): Promise<MarketplaceOnboardingState> {
    return this.repository.update(marketplaceAccountId, {
      status: "waiting_retry",
      currentPhase,
      lastErrorPhase: currentPhase,
      lastErrorMessage,
      rateLimitRetries: retries,
      lastCheckpointAt: new Date(),
    });
  }

  markRunning(
    marketplaceAccountId: string,
  ): Promise<MarketplaceOnboardingState> {
    return this.repository.update(marketplaceAccountId, {
      status: "running",
      lastCheckpointAt: new Date(),
    });
  }

  markCompleted(
    marketplaceAccountId: string,
  ): Promise<MarketplaceOnboardingState> {
    return this.repository.update(marketplaceAccountId, {
      status: "completed",
      currentPhase: ONBOARDING_PHASES.DONE,
      completedAt: new Date(),
      lastCheckpointAt: new Date(),
      lastErrorPhase: null,
      lastErrorMessage: null,
    });
  }

  checkpoint(
    marketplaceAccountId: string,
    data: UpdateOnboardingStateInput,
  ): Promise<MarketplaceOnboardingState> {
    return this.repository.update(marketplaceAccountId, {
      ...data,
      lastCheckpointAt: new Date(),
      lastErrorPhase: data.lastErrorPhase === undefined ? null : data.lastErrorPhase,
      lastErrorMessage:
        data.lastErrorMessage === undefined ? null : data.lastErrorMessage,
    });
  }
}
