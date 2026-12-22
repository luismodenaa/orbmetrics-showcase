import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type {
  AdsAccountGoalRow,
  AdsAccountGoalTargetPatch,
  AdsCampaignGoalRow,
  AdsGoalTargetPatch,
  IAdsGoalRepository,
  UpsertAdsCampaignGoalInput,
} from "./interfaces/i-ads-goal.repository";

@Injectable()
export class AdsGoalRepository implements IAdsGoalRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAccountGoalsByAccountIds(
    userId: string,
    accountIds: string[],
  ): Promise<AdsAccountGoalRow[]> {
    if (accountIds.length === 0) return [];
    return this.prisma.adsAccountGoal.findMany({
      where: {
        userId,
        marketplaceAccountId: { in: accountIds },
      },
      orderBy: { updatedAt: "desc" },
    });
  }

  async findCampaignGoalsByAccountIds(
    userId: string,
    accountIds: string[],
  ): Promise<AdsCampaignGoalRow[]> {
    if (accountIds.length === 0) return [];
    return this.prisma.adsCampaignGoal.findMany({
      where: {
        userId,
        marketplaceAccountId: { in: accountIds },
      },
      orderBy: [{ marketplaceAccountId: "asc" }, { campaignName: "asc" }],
      select: {
        id: true,
        userId: true,
        marketplaceAccountId: true,
        campaignId: true,
        campaignName: true,
        acosTarget: true,
        roasTarget: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async upsertAccountGoal(
    userId: string,
    marketplaceAccountId: string,
    input: AdsAccountGoalTargetPatch,
  ): Promise<AdsAccountGoalRow> {
    const update: AdsAccountGoalTargetPatch = {
      ...this.toTargetUpdate(input),
      ...(input.tacosTarget !== undefined
        ? { tacosTarget: input.tacosTarget }
        : {}),
    };

    return this.prisma.adsAccountGoal.upsert({
      where: { marketplaceAccountId },
      create: {
        userId,
        marketplaceAccountId,
        acosTarget: input.acosTarget ?? null,
        roasTarget: input.roasTarget ?? null,
        tacosTarget: input.tacosTarget ?? null,
      },
      update,
    });
  }

  async deleteAccountGoal(userId: string, marketplaceAccountId: string): Promise<void> {
    await this.prisma.adsAccountGoal.deleteMany({
      where: { userId, marketplaceAccountId },
    });
  }

  async upsertCampaignGoal(
    userId: string,
    marketplaceAccountId: string,
    campaignId: string,
    input: UpsertAdsCampaignGoalInput,
  ): Promise<AdsCampaignGoalRow> {
    const update = {
      ...this.toTargetUpdate(input),
      tacosTarget: null,
      ...(input.campaignName !== undefined ? { campaignName: input.campaignName } : {}),
    };

    return this.prisma.adsCampaignGoal.upsert({
      where: {
        marketplaceAccountId_campaignId: {
          marketplaceAccountId,
          campaignId,
        },
      },
      create: {
        userId,
        marketplaceAccountId,
        campaignId,
        campaignName: input.campaignName ?? null,
        acosTarget: input.acosTarget ?? null,
        roasTarget: input.roasTarget ?? null,
        tacosTarget: null,
      },
      update,
    });
  }

  async deleteCampaignGoal(
    userId: string,
    marketplaceAccountId: string,
    campaignId: string,
  ): Promise<void> {
    await this.prisma.adsCampaignGoal.deleteMany({
      where: { userId, marketplaceAccountId, campaignId },
    });
  }

  private toTargetUpdate(input: AdsGoalTargetPatch): AdsGoalTargetPatch {
    const update: AdsGoalTargetPatch = {};
    if (input.acosTarget !== undefined) {
      update.acosTarget = input.acosTarget;
    }
    if (input.roasTarget !== undefined) {
      update.roasTarget = input.roasTarget;
    }
    return update;
  }
}
