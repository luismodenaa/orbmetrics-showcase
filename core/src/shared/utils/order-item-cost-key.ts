import { Marketplace } from "@prisma/client";

export interface OrderItemCostKeyInput {
  item: Record<string, unknown>;
  marketplaceAccountId: string;
  requestedMarketplace?: Marketplace | string | null;
  orderMarketplace?: Marketplace | string | null;
}

export interface OrderItemCostKey {
  itemId: string;
  marketplace: string;
  key: string;
}

export function buildOrderItemCostKey(
  input: OrderItemCostKeyInput,
): OrderItemCostKey | null {
  const itemId = stringFromUnknown(input.item.itemId ?? input.item.item_id);
  if (!itemId) return null;

  const marketplace =
    stringFromUnknown(input.item.marketplace) ??
    stringFromUnknown(input.requestedMarketplace) ??
    stringFromUnknown(input.orderMarketplace) ??
    Marketplace.MERCADO_LIVRE;

  return {
    itemId,
    marketplace,
    key: `${itemId}:${marketplace}:${input.marketplaceAccountId}`,
  };
}

function stringFromUnknown(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}
