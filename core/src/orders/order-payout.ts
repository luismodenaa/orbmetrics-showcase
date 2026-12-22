export interface OrderPayoutInput {
  totalAmount: number;
  marketplaceFeeAmount: number;
  shippingCost: number;
  escrowAmount?: number | null;
}

export function resolveOrderPayout(input: OrderPayoutInput): number {
  return money(
    input.escrowAmount ??
      input.totalAmount - input.marketplaceFeeAmount - input.shippingCost,
  );
}

function money(value: number): number {
  return Math.round(value * 100) / 100;
}
