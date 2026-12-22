import type { Promotion, PromotionItem } from "@prisma/client";

export type PromotionWithItemsRecord = Promotion & {
  items: PromotionItem[];
};

export type SellerCampaignParticipationRecord = PromotionItem & {
  promotion: Pick<
    Promotion,
    | "mlId"
    | "name"
    | "status"
    | "startDate"
    | "finishDate"
    | "benefitMeliPercent"
    | "benefitSellerPercent"
  >;
};

export type PromotionListRecord = Promotion & {
  _count?: {
    items: number;
  };
};

export interface UpsertPromotionInput {
  mlId: string;
  marketplaceAccountId: string;
  userId: string;
  marketplace: string;
  type: string;
  status: string;
  name: string;
  startDate?: Date | null;
  finishDate?: Date | null;
  deadlineDate?: Date | null;
  subType?: string | null;
  benefitType?: string | null;
  benefitMeliPercent?: number | null;
  benefitSellerPercent?: number | null;
}

export interface UpsertPromotionItemInput {
  promotionId: string;          // internal DB id da Promotion
  marketplaceAccountId: string;
  mlItemId: string;
  offerId?: string | null;
  refId?: string | null;
  status: string;
  originalPrice: number;
  dealPrice: number;
  discountPercent: number;
  fixedPercentage?: number | null;
  fixedAmount?: number | null;
  meliPercent?: number | null;
  sellerPercent?: number | null;
  minDiscountedPrice?: number | null;
  maxDiscountedPrice?: number | null;
  suggestedPrice?: number | null;
  topDealPrice?: number | null;
  stockMin?: number | null;
  stockMax?: number | null;
  remainingStock?: number | null;
}

export interface IPromotionsRepository {
  upsertPromotion(input: UpsertPromotionInput): Promise<Promotion>;
  upsertPromotionItems(
    promotionId: string,
    inputs: UpsertPromotionItemInput[],
  ): Promise<void>;
  findByAccount(marketplaceAccountId: string): Promise<PromotionListRecord[]>;
  findByAccounts(marketplaceAccountIds: string[]): Promise<PromotionListRecord[]>;
  deleteMissingByAccount(
    marketplaceAccountId: string,
    mlIdsToKeep: string[],
  ): Promise<void>;
  findByMlIdWithItems(
    mlId: string,
    marketplaceAccountId: string,
  ): Promise<PromotionWithItemsRecord | null>;
  findSellerCampaignParticipationsForItems(
    marketplaceAccountId: string,
    mlItemIds: string[],
    excludePromotionMlId?: string,
  ): Promise<SellerCampaignParticipationRecord[]>;
  deleteByMlId(mlId: string, marketplaceAccountId: string): Promise<void>;
}
