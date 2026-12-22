import type { Marketplace } from "@prisma/client";

export const PROMOTION_MUTATION_JOB_NAME = "promotion_mutation";

export type PromotionMutationOperationValue =
  | "CREATE"
  | "DUPLICATE"
  | "PARTICIPATE";

export type PromotionMutationComposerConfig = {
  bulkDiscountPercent?: number | null;
  targetMarginPercent?: number | null;
  marketplaceFeeRatePercent?: number | null;
  accountTaxRatePercent?: number | null;
};

export type PromotionMutationItemPayload = {
  mlItemId: string;
  dealPrice?: number | null;
  topDealPrice?: number | null;
  offerId?: string | null;
  stock?: number | null;
  listingPrice?: number | null;
};

export type PromotionMutationStatusValue =
  | "QUEUED"
  | "CREATING_CAMPAIGN"
  | "APPLYING_ITEMS"
  | "SYNCING"
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED";

export type PromotionMutationItemStatusValue =
  | "PENDING"
  | "SUCCESS"
  | "FAILED";

export type PromotionMutationItemOutcomeValue =
  | PromotionMutationItemStatusValue
  | "NOT_PROCESSED";

export type PromotionMutationFailureStageValue =
  | "queue"
  | "account_validation"
  | "campaign_creation"
  | "item_application"
  | "final_sync";

export type PromotionMutationRecommendedAction =
  | "adjust_price"
  | "disable_price_automation"
  | "review_variations"
  | "review_listing"
  | "reconnect_account"
  | "open_campaign"
  | "rename_campaign"
  | "adjust_campaign_dates"
  | "review_failed_items"
  | "retry_operation"
  | "contact_support";

export type PromotionMutationFailureView = {
  code: string;
  category:
    | "validation"
    | "listing_state"
    | "campaign_state"
    | "account"
    | "not_found"
    | "transient"
    | "provider"
    | "unknown";
  message: string;
  retryable: boolean;
  recommendedAction: PromotionMutationRecommendedAction;
};

export type PromotionMutationAccountView = {
  id: string;
  marketplace: Marketplace;
  label: string;
};

export type PromotionMutationProgressView = {
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  pending: number;
  notProcessed: number;
};

export type PromotionMutationSummaryView = {
  requestId: string;
  operation: PromotionMutationOperationValue;
  status: PromotionMutationStatusValue;
  campaignName: string;
  sourcePromotionId: string | null;
  campaignMlId: string | null;
  campaignType: string | null;
  account: PromotionMutationAccountView;
  progress: PromotionMutationProgressView;
  failure: PromotionMutationFailureView | null;
  failureStage: PromotionMutationFailureStageValue | null;
  createdAt: string;
  startedAt: string | null;
  updatedAt: string;
  finishedAt: string | null;
  requestedByCurrentUser: boolean;
};

export type PromotionMutationListView = {
  active: PromotionMutationSummaryView[];
  recent: PromotionMutationSummaryView[];
  serverTime: string;
};

export type PromotionMutationItemView = {
  mlItemId: string;
  title: string;
  thumbnail: string | null;
  sku: string | null;
  status: PromotionMutationItemStatusValue;
  outcome: PromotionMutationItemOutcomeValue;
  attempts: number;
  dealPrice: number | null;
  topDealPrice: number | null;
  stock: number | null;
  failure: PromotionMutationFailureView | null;
};

export type PromotionMutationDetailView = {
  request: PromotionMutationSummaryView;
  items: PromotionMutationItemView[];
  paging: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

export type PromotionMutationDetailQuery = {
  itemStatus?: PromotionMutationItemStatusValue;
  search?: string;
  page: number;
  pageSize: number;
};

export type PromotionMutationJobData = {
  requestId: string;
  userId: string;
  requestedByUserId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  operation: PromotionMutationOperationValue;
  manualFailureId?: string;
};

export type EnqueuePromotionMutationInput = {
  ownerId: string;
  requestedByUserId: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  operation: PromotionMutationOperationValue;
  name: string;
  startDate: string;
  finishDate: string;
  sourcePromotionId?: string | null;
  campaignMlId?: string | null;
  campaignType?: string | null;
  composerConfig?: PromotionMutationComposerConfig | null;
  items: PromotionMutationItemPayload[];
};

export type EnqueuedPromotionMutation = {
  requestId: string;
  jobId: string;
  status: "queued";
  operation: PromotionMutationOperationValue;
  queuedItems: number;
};
