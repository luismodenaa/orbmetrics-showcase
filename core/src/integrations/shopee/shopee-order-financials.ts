export interface ShopeeOrderFinancialInput {
  itemSubtotal: number;
  orderSellingPrice?: number;
  costOfGoodsSold?: number;
  escrowAmount?: number;
  escrowAmountAfterAdjustment?: number;
  buyerPaidShippingFee?: number;
  actualShippingFee?: number;
  shopeeShippingRebate?: number;
  shippingFeeDiscountFrom3pl?: number;
  finalShippingFee?: number;
}

export interface ShopeeOrderFinancials {
  grossProductAmount: number;
  payoutAmount: number | null;
  netSellerShippingCost: number;
}

/**
 * Converte os campos financeiros assinados da Shopee para as semânticas da Orb.
 * O valor pago pelo comprador não participa do cálculo porque inclui frete.
 */
export function resolveShopeeOrderFinancials(
  input: ShopeeOrderFinancialInput,
): ShopeeOrderFinancials {
  const grossProductAmount = money(
    firstFinite(
      input.orderSellingPrice,
      positive(input.itemSubtotal),
      input.costOfGoodsSold,
      input.itemSubtotal,
    ) ?? 0,
  );
  const payoutAmount = nullableMoney(
    firstFinite(input.escrowAmountAfterAdjustment, input.escrowAmount),
  );

  return {
    grossProductAmount,
    payoutAmount,
    netSellerShippingCost: resolveNetSellerShippingCost(input),
  };
}

function resolveNetSellerShippingCost(
  input: ShopeeOrderFinancialInput,
): number {
  const buyerPaid = finiteOrZero(input.buyerPaidShippingFee);
  const actualShippingFee = finite(input.actualShippingFee);

  if (actualShippingFee !== null) {
    return money(
      Math.max(
        actualShippingFee -
          buyerPaid -
          finiteOrZero(input.shopeeShippingRebate) -
          finiteOrZero(input.shippingFeeDiscountFrom3pl),
        0,
      ),
    );
  }

  const finalShippingFee = finite(input.finalShippingFee);
  if (finalShippingFee !== null) {
    // O ajuste entra com sinal no escrow; o frete pago pelo comprador o compensa.
    return money(Math.max(-(finalShippingFee + buyerPaid), 0));
  }

  return 0;
}

function firstFinite(
  ...values: Array<number | null | undefined>
): number | null {
  for (const value of values) {
    const resolved = finite(value);
    if (resolved !== null) return resolved;
  }
  return null;
}

function finite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function finiteOrZero(value: number | null | undefined): number {
  return finite(value) ?? 0;
}

function positive(value: number | null | undefined): number | null {
  const resolved = finite(value);
  return resolved !== null && resolved > 0 ? resolved : null;
}

function nullableMoney(value: number | null): number | null {
  return value === null ? null : money(value);
}

function money(value: number): number {
  return Math.round(value * 100) / 100;
}
