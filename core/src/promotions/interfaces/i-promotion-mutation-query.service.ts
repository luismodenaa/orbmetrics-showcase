import type {
  PromotionMutationDetailQuery,
  PromotionMutationDetailView,
  PromotionMutationListView,
} from "../promotion-mutation.types";

export interface IPromotionMutationQueryService {
  listForScope(input: {
    ownerId: string;
    currentUserId: string;
    marketplaceAccountIds: string[];
  }): Promise<PromotionMutationListView>;

  getDetail(input: {
    requestId: string;
    ownerId: string;
    currentUserId: string;
    marketplaceAccountIds: string[];
    query: PromotionMutationDetailQuery;
  }): Promise<PromotionMutationDetailView>;
}
