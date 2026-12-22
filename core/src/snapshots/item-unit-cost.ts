import { NO_VARIATION_SNAPSHOT_KEY } from "./interfaces/i-snapshot.repository";

/** Registered cost of an item and of its variations, as stored on Item / ItemVariation. */
export interface ItemRegisteredCost {
  cost: number | null;
  variations: Array<{ externalVariationId: string; cost: number | null }>;
}

/**
 * Canonical unit-cost resolution shared by the dashboard CMV and the cost-estimate materializer:
 * an item without variations uses its own cost; an item with variations needs the matching
 * variation cost (the "no variation" key has none); an unknown item has none. Never zero.
 */
export function resolveRegisteredUnitCost(
  item: ItemRegisteredCost | undefined,
  variationKey: string,
): number | null {
  if (item?.variations.length === 0) {
    return item.cost;
  }
  if (variationKey === NO_VARIATION_SNAPSHOT_KEY) {
    return null;
  }
  return item?.variations.find((variation) => variation.externalVariationId === variationKey)?.cost ?? null;
}

export const CMV_BASIS_CURRENT_REGISTERED_COST = "CURRENT_REGISTERED_UNIT_COST";
