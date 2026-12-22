import type {
  MLSellerPromotion,
  MLPromotionCandidate,
} from "../../integrations/mercadolivre/mercadolivre-api.service";
import type { PromotionMutationComposerConfig } from "../promotion-mutation.types";

// ─── Tipos de leitura (DB → frontend) ─────────────────────────────────────────

/**
 * Shape que o serviço retorna para o frontend.
 * Usa snake_case para manter compatibilidade com as telas existentes.
 * O campo `id` expõe o mlId — é o que o frontend usa para navegar (/gestao/promocoes/:id).
 */
export interface PromotionRecord {
  id: string;            // mlId
  marketplaceAccountId: string;
  marketplace: string;
  type: string;
  status: string;
  start_date: string | null;    // ISO string
  finish_date: string | null;
  deadline_date: string | null;
  name: string;
  sub_type: string | null;
  has_participation: boolean;
  benefits: {
    type: string;
    meli_percent?: number;
    seller_percent?: number;
  } | null;
}

export interface PromotionsListResult {
  results: PromotionRecord[];
  paging: { offset: number; limit: number; total: number };
}

export interface PromotionsSyncFailure {
  promotionId: string;
  promotionType?: string | null;
  statusCode?: number | null;
  error: string;
  retryable: boolean;
}

export interface PromotionsSyncResult {
  synced: number;
  syncedPromotionIds: string[];
  failures: PromotionsSyncFailure[];
}

export type PromotionItemFinancialEstimateSource =
  | "last_single_unit_sale"
  | "none";

export type PromotionPriceMode =
  | "seller_defined"
  | "marketplace_suggested"
  | "marketplace_defined";

export interface PromotionItemFinancialEstimateFields {
  estimatedMarketplaceFeeRatePercent: number | null;
  estimatedMarketplaceFeeAmount: number | null;
  estimatedShippingCost: number | null;
  financialEstimateSource: PromotionItemFinancialEstimateSource;
  estimateSourceOrderId: string | null;
  estimateSourceOrderDate: string | null;
}

export interface PromotionSellerCampaignParticipation {
  promotionId: string;
  name: string;
  status: string;
  itemStatus: string;
  originalPrice: number;
  dealPrice: number;
  discountPercent: number;
  meliPercent: number | null;
  sellerPercent: number | null;
  startDate: string | null;
  finishDate: string | null;
}

export interface PromotionItemEnriched
  extends PromotionItemFinancialEstimateFields {
  mlItemId: string;
  offerId?: string | null;
  refId?: string | null;
  title: string;
  thumbnail: string | null;
  sku: string | null;
  status: string;
  originalPrice: number;
  currentPrice?: number | null;
  priceAutomationEnabled?: boolean | null;
  priceAutomationSyncedAt?: string | null;
  hasVariations?: boolean;
  dealPrice: number;
  effectiveDealPrice: number | null;
  discountPercent: number;
  effectiveDiscountPercent: number | null;
  priceMode: PromotionPriceMode;
  fixedPercentage?: number | null;
  fixedAmount?: number | null;
  meliPercent: number | null;
  sellerPercent: number | null;
  meliSubsidyAmount: number | null;
  sellerDiscountAmount: number | null;
  realRevenue: number | null;
  estimatedProceedsAmount: number | null;
  minDiscountedPrice: number | null;
  maxDiscountedPrice: number | null;
  suggestedDiscountedPrice: number | null;
  cost: number | null;
  grossProfit: number | null;
  marginPercent: number | null;
  accountTaxRatePercent: number;
  accountTaxAmount: number | null;
  sellerCampaignParticipations: PromotionSellerCampaignParticipation[];
  topDealPrice?: number | null;
  stock?: { min?: number; max?: number; remaining_stock?: number } | null;
}

export interface PromotionCatalogItem
  extends PromotionItemFinancialEstimateFields {
  mlItemId: string;
  title: string;
  thumbnail: string | null;
  status: string;
  originalPrice: number;
  priceAutomationEnabled?: boolean | null;
  priceAutomationSyncedAt?: string | null;
  hasVariations?: boolean;
  availableQty: number;
  soldQty: number;
  cost: number | null;
  sku: string | null;
}

export interface PromotionCatalogPaging {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  offset: number;
  limit: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface ListCampaignCandidatesOptions {
  search?: string;
  page?: number;
  pageSize?: number;
  onlyWithCost?: boolean;
}

export interface PromotionCatalogItemsResult {
  items: PromotionCatalogItem[];
  paging: PromotionCatalogPaging;
}

export interface PromotionWithItems {
  promotion: PromotionRecord;
  items: PromotionItemEnriched[];
  totalItems: number;
  avgDiscountPercent: number;
  projectedProfit: number | null;
  composerConfig?: PromotionMutationComposerConfig | null;
}

export interface MarketplaceFeeEstimate {
  marketplaceAccountId: string;
  ratePercent: number;
  source: "historical" | "default";
  sampleOrders: number;
  sampleItems: number;
  revenueAmount: number;
  feeAmount: number;
  days: number;
  generatedAt: string;
  cacheTtlSeconds: number;
}

export interface PromotionListingPriceState {
  price: number;
  hasPriceAutomation: boolean;
  hasVariations: boolean;
}

// ─── Inputs de escrita ────────────────────────────────────────────────────────

export interface CreateCampaignInput {
  name: string;
  startDate: string;
  finishDate: string;
}

export interface UpdateCampaignInput {
  name?: string;
  startDate?: string;
  finishDate?: string;
}

export interface AddPromotionItemInput {
  promotionId: string;
  promotionType: string;
  dealPrice?: number;
  topDealPrice?: number;
  stock?: number;
  offerId?: string;
}

export interface UpdatePromotionItemInput {
  promotionId: string;
  promotionType: string;
  dealPrice?: number;
  topDealPrice?: number;
  removeLoyalty?: boolean;
  stock?: number;
  offerId?: string;
}

export interface DuplicateCampaignInput {
  name: string;
  startDate: string;
  finishDate: string;
  items: Array<{
    mlItemId: string;
    dealPrice: number;
    topDealPrice?: number;
  }>;
}

// ─── Contrato do serviço ──────────────────────────────────────────────────────

export interface IPromotionsService {
  /** Resolve candidateId → { promotion_id, type } via ML API (usado só no webhook handler) */
  getCandidate(
    marketplaceAccountId: string,
    candidateId: string,
  ): Promise<MLPromotionCandidate>;

  getOffer(
    marketplaceAccountId: string,
    offerId: string,
  ): Promise<{ item_id: string; promotion_id: string; type: string }>;

  /** Lê do banco — não chama a ML API */
  listPromotions(marketplaceAccountId: string): Promise<PromotionsListResult>;

  /** Consolida promoções persistidas de todas as contas resolvidas no escopo. */
  listPromotionsForAccounts(
    marketplaceAccountIds: string[],
  ): Promise<PromotionsListResult>;

  /** Lê do banco + join com Item para enriquecimento de custo/margem */
  getPromotionWithItems(
    marketplaceAccountId: string,
    mlPromotionId: string,
  ): Promise<PromotionWithItems>;

  listCampaignCandidates(
    marketplaceAccountId: string,
    options?: ListCampaignCandidatesOptions,
  ): Promise<PromotionCatalogItemsResult>;

  validateParticipationItems(
    marketplaceAccountId: string,
    promotionId: string,
    promotionType: string,
    items: Array<{ mlItemId: string; offerId?: string | null }>,
  ): Promise<void>;

  estimateMarketplaceFeeRate(
    marketplaceAccountId: string,
    timezone?: string,
  ): Promise<MarketplaceFeeEstimate>;

  /** Sync completo: busca todas as promoções + itens no ML e persiste no banco */
  syncAllFromML(marketplaceAccountId: string): Promise<PromotionsSyncResult>;

  /** Reconcile incremental: usa a lista atual do ML como fonte de verdade para a conta. */
  reconcileFromML(marketplaceAccountId: string): Promise<PromotionsSyncResult>;

  /**
   * Sync de uma promoção específica: busca no ML e persiste no banco.
   * Usado pelo handler de webhook.
   * @param promotionType Opcional — quando omitido, o ML é chamado sem o filtro de tipo
   */
  syncSinglePromotion(
    marketplaceAccountId: string,
    mlPromotionId: string,
    promotionType?: string,
  ): Promise<PromotionRecord | null>;

  /** Chama ML API e depois sincroniza resultado no banco */
  createCampaign(
    marketplaceAccountId: string,
    input: CreateCampaignInput,
  ): Promise<MLSellerPromotion>;

  /** Chama ML API sem disparar sync; usado por workers que sincronizam após aplicar itens. */
  createCampaignOnMarketplace(
    marketplaceAccountId: string,
    input: CreateCampaignInput,
  ): Promise<MLSellerPromotion>;

  updateCampaign(
    marketplaceAccountId: string,
    promotionId: string,
    input: UpdateCampaignInput,
  ): Promise<MLSellerPromotion>;

  deleteCampaign(marketplaceAccountId: string, promotionId: string): Promise<void>;

  getListingPriceState(
    marketplaceAccountId: string,
    mlItemId: string,
  ): Promise<PromotionListingPriceState>;

  updateItemListingPrice(
    marketplaceAccountId: string,
    mlItemId: string,
    price: number,
  ): Promise<{ price: number }>;

  addItem(
    marketplaceAccountId: string,
    mlItemId: string,
    input: AddPromotionItemInput,
  ): Promise<{ price: number; original_price: number }>;

  updateItem(
    marketplaceAccountId: string,
    mlItemId: string,
    input: UpdatePromotionItemInput,
  ): Promise<{ price: number; original_price: number }>;

  reapplyItem(
    marketplaceAccountId: string,
    mlItemId: string,
    input: UpdatePromotionItemInput,
  ): Promise<{ price: number; original_price: number }>;

  removeItem(
    marketplaceAccountId: string,
    mlItemId: string,
    promotionId: string,
    promotionType: string,
    offerId?: string,
  ): Promise<void>;

  duplicateCampaign(
    marketplaceAccountId: string,
    input: DuplicateCampaignInput,
  ): Promise<MLSellerPromotion>;
}
