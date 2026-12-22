export interface ShippingAllocationOrder {
  externalId: string;
  totalAmount: number;
  orderItems: unknown;
}

export interface ShippingCostAllocation {
  externalId: string;
  shippingCost: number;
}

export function allocateShippingCostByOrderRevenue(
  totalCost: number,
  orders: ShippingAllocationOrder[],
): ShippingCostAllocation[] {
  if (orders.length === 0) return [];

  const totalCents = Math.max(0, Math.round(totalCost * 100));
  const weightedOrders = orders
    .map((order) => ({
      externalId: order.externalId,
      weight: orderRevenue(order),
    }))
    .sort((a, b) => a.externalId.localeCompare(b.externalId));

  const totalWeight = weightedOrders.reduce(
    (sum, order) => sum + order.weight,
    0,
  );
  const weights =
    totalWeight > 0
      ? weightedOrders
      : weightedOrders.map((order) => ({ ...order, weight: 1 }));
  const denominator =
    totalWeight > 0 ? totalWeight : Math.max(1, weightedOrders.length);

  const base = weights.map((order) => {
    const raw = (totalCents * order.weight) / denominator;
    const cents = Math.floor(raw);
    return {
      externalId: order.externalId,
      cents,
      remainder: raw - cents,
    };
  });

  let remaining =
    totalCents - base.reduce((sum, order) => sum + order.cents, 0);
  const remainderOrder = [...base].sort((a, b) => {
    const byRemainder = b.remainder - a.remainder;
    if (byRemainder !== 0) return byRemainder;
    return a.externalId.localeCompare(b.externalId);
  });
  const centsByExternalId = new Map(
    base.map((order) => [order.externalId, order.cents]),
  );

  for (const order of remainderOrder) {
    if (remaining <= 0) break;
    centsByExternalId.set(
      order.externalId,
      (centsByExternalId.get(order.externalId) ?? 0) + 1,
    );
    remaining--;
  }

  return weights.map((order) => ({
    externalId: order.externalId,
    shippingCost: (centsByExternalId.get(order.externalId) ?? 0) / 100,
  }));
}

function orderRevenue(order: ShippingAllocationOrder): number {
  const items = order.orderItems as Array<Record<string, unknown>>;
  if (Array.isArray(items) && items.length > 0) {
    const itemsRevenue = items.reduce((sum, item) => {
      const unitPrice = Number(item.unitPrice ?? item.unit_price ?? 0);
      const quantity = Number(item.quantity ?? 1);
      if (!Number.isFinite(unitPrice) || !Number.isFinite(quantity)) return sum;
      return sum + unitPrice * quantity;
    }, 0);

    if (itemsRevenue > 0) return itemsRevenue;
  }

  return Number.isFinite(order.totalAmount) && order.totalAmount > 0
    ? order.totalAmount
    : 0;
}
