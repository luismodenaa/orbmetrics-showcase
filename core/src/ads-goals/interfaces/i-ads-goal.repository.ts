export interface AdsGoalTargetPatch {
  acosTarget?: number | null;
  roasTarget?: number | null;
}

export interface AdsAccountGoalTargetPatch extends AdsGoalTargetPatch {
  tacosTarget?: number | null;
}

export interface AdsAccountGoalRow {
  id: string;
  userId: string;
  marketplaceAccountId: string;
  acosTarget: number | null;
  roasTarget: number | null;
  tacosTarget: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdsCampaignGoalRow {
  id: string;
  userId: string;
  marketplaceAccountId: string;
  acosTarget: number | null;
  roasTarget: number | null;
  createdAt: Date;
  updatedAt: Date;
  campaignId: string;
  campaignName: string | null;
}

export interface UpsertAdsCampaignGoalInput extends AdsGoalTargetPatch {
  campaignName?: string | null;
}

export interface IAdsGoalRepository {
  findAccountGoalsByAccountIds(
    userId: string,
    accountIds: string[],
  ): Promise<AdsAccountGoalRow[]>;
  findCampaignGoalsByAccountIds(
    userId: string,
    accountIds: string[],
  ): Promise<AdsCampaignGoalRow[]>;
  upsertAccountGoal(
    userId: string,
    marketplaceAccountId: string,
    input: AdsAccountGoalTargetPatch,
  ): Promise<AdsAccountGoalRow>;
  deleteAccountGoal(userId: string, marketplaceAccountId: string): Promise<void>;
  upsertCampaignGoal(
    userId: string,
    marketplaceAccountId: string,
    campaignId: string,
    input: UpsertAdsCampaignGoalInput,
  ): Promise<AdsCampaignGoalRow>;
  deleteCampaignGoal(
    userId: string,
    marketplaceAccountId: string,
    campaignId: string,
  ): Promise<void>;
}
