import { Injectable } from "@nestjs/common";
import { Marketplace, MarketplaceOnboardingState } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

export interface InitializeOnboardingStateInput {
  marketplaceAccountId: string;
  marketplace: Marketplace;
  anchorStartedAt: Date;
}

export interface UpdateOnboardingStateInput {
  status?: string;
  currentPhase?: string;
  ordersWindowIndex?: number;
  itemsStatusIndex?: number;
  itemsSearchOffset?: number;
  itemIdsBuffer?: string[] | null;
  itemsMultigetIndex?: number;
  snapshotsCompleted?: boolean;
  adsHistoryBatchIndex?: number;
  adsHistoryCampaignOffset?: number;
  lastErrorPhase?: string | null;
  lastErrorMessage?: string | null;
  rateLimitRetries?: number;
  startedAt?: Date | null;
  anchorStartedAt?: Date | null;
  lastCheckpointAt?: Date | null;
  completedAt?: Date | null;
}

@Injectable()
export class MarketplaceOnboardingStateRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByMarketplaceAccountId(
    marketplaceAccountId: string,
  ): Promise<MarketplaceOnboardingState | null> {
    return this.prisma.marketplaceOnboardingState.findUnique({
      where: { marketplaceAccountId },
    });
  }

  async initialize(
    input: InitializeOnboardingStateInput,
  ): Promise<MarketplaceOnboardingState> {
    return this.prisma.marketplaceOnboardingState.upsert({
      where: { marketplaceAccountId: input.marketplaceAccountId },
      create: {
        marketplaceAccountId: input.marketplaceAccountId,
        marketplace: input.marketplace,
        status: "running",
        currentPhase: "orders",
        startedAt: input.anchorStartedAt,
        anchorStartedAt: input.anchorStartedAt,
        lastCheckpointAt: input.anchorStartedAt,
      },
      update: {
        marketplace: input.marketplace,
        status: "running",
        lastCheckpointAt: input.anchorStartedAt,
      },
    });
  }

  update(
    marketplaceAccountId: string,
    data: UpdateOnboardingStateInput,
  ): Promise<MarketplaceOnboardingState> {
    return this.prisma.marketplaceOnboardingState.update({
      where: { marketplaceAccountId },
      data: {
        ...data,
        ...(data.itemIdsBuffer !== undefined
          ? { itemIdsBuffer: data.itemIdsBuffer }
          : {}),
      },
    });
  }
}
