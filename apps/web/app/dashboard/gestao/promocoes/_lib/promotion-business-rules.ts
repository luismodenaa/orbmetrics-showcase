import type { Promotion, PromotionType } from "@/lib/types/promotions";

export type PromotionOrigin = "seller" | "platform";
export type PlatformPromotionClassification =
  | "suggested"
  | "commercial_events"
  | "lower_fees"
  | "day_and_lightning"
  | "other";

export const PLATFORM_PROMOTION_CLASSIFICATIONS: Array<{
  key: PlatformPromotionClassification;
  label: string;
}> = [
  { key: "suggested", label: "Sugeridas" },
  { key: "commercial_events", label: "Eventos comerciais" },
  { key: "lower_fees", label: "Menos tarifas de venda" },
  { key: "day_and_lightning", label: "Oferta do dia e relâmpago" },
  { key: "other", label: "Outras" },
];

export const PLATFORM_PROMOTION_CLASSIFICATION_LABELS =
  PLATFORM_PROMOTION_CLASSIFICATIONS.reduce(
    (acc, item) => {
      acc[item.key] = item.label;
      return acc;
    },
    {} as Record<PlatformPromotionClassification, string>,
  );

const PRICELESS_PLATFORM_TYPES = new Set<string>([
  "SELLER_COUPON_CAMPAIGN",
  "SMART",
  "PRE_NEGOTIATED",
  "UNHEALTHY_STOCK",
]);

export function getPromotionOrigin(type: PromotionType | string): PromotionOrigin {
  return type === "SELLER_CAMPAIGN" ? "seller" : "platform";
}

export function isSellerPromotion(type: PromotionType | string): boolean {
  return getPromotionOrigin(type) === "seller";
}

export function isPlatformPromotion(type: PromotionType | string): boolean {
  return getPromotionOrigin(type) === "platform";
}

export function isLightningPromotion(
  type: PromotionType | string,
  promotionId?: string | null,
): boolean {
  return (
    type === "LIGHTNING" ||
    String(promotionId ?? "")
      .toUpperCase()
      .startsWith("LGH-")
  );
}

export function getPlatformPromotionClassification(
  promotion: Pick<Promotion, "id" | "type" | "benefits">,
): PlatformPromotionClassification {
  const type = String(promotion.type);

  if (type === "SMART" || type.startsWith("PRICE_MATCHING")) {
    return "suggested";
  }
  if (type === "DEAL") {
    return "commercial_events";
  }
  if (
    type === "MARKETPLACE_CAMPAIGN" &&
    promotion.benefits?.type === "REBATE"
  ) {
    return "lower_fees";
  }
  if (type === "DOD" || isLightningPromotion(promotion.type, promotion.id)) {
    return "day_and_lightning";
  }

  return "other";
}

export function getPromotionMissingPeriodLabel(
  promotion: Pick<Promotion, "id" | "type" | "status">,
): string {
  if (promotion.status === "finished") {
    return "Encerrada sem data informada";
  }

  if (
    isPlatformPromotion(promotion.type) ||
    isLightningPromotion(promotion.type, promotion.id)
  ) {
    return "Período não informado pelo Mercado Livre";
  }

  return "Período não informado";
}

export function canDuplicatePromotion(promotion: Promotion): boolean {
  return isSellerPromotion(promotion.type);
}

export function canParticipatePromotion(promotion: Promotion): boolean {
  return isPlatformPromotion(promotion.type) && promotion.status !== "finished";
}

export function promotionRequiresDealPrice(type: PromotionType | string): boolean {
  return !(
    PRICELESS_PLATFORM_TYPES.has(type) ||
    type === "MARKETPLACE_CAMPAIGN" ||
    String(type).startsWith("PRICE_MATCHING")
  );
}

export function promotionHasMarketplaceDefinedPrice(
  type: PromotionType | string,
): boolean {
  return (
    type === "MARKETPLACE_CAMPAIGN" ||
    type === "SMART" ||
    type === "PRE_NEGOTIATED" ||
    type === "UNHEALTHY_STOCK" ||
    String(type).startsWith("PRICE_MATCHING")
  );
}

export function promotionRequiresStock(
  type: PromotionType | string,
  promotionId?: string | null,
): boolean {
  return isLightningPromotion(type, promotionId);
}

export function promotionRequiresOfferId(type: PromotionType | string): boolean {
  return (
    type === "SMART" ||
    type === "PRE_NEGOTIATED" ||
    type === "UNHEALTHY_STOCK" ||
    String(type).startsWith("PRICE_MATCHING")
  );
}
