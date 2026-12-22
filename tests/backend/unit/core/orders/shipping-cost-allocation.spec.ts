import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { allocateShippingCostByOrderRevenue } from "@orbmetrics/core/orders/shipping-cost-allocation";

describe("allocateShippingCostByOrderRevenue", () => {
  it("retorna vazio sem pedidos", () => {
    assert.deepEqual(allocateShippingCostByOrderRevenue(10, []), []);
  });

  it("rateia por receita dos itens e preserva todos os centavos", () => {
    const result = allocateShippingCostByOrderRevenue(10, [
      { externalId: "B", totalAmount: 0, orderItems: [{ unitPrice: 30, quantity: 1 }] },
      { externalId: "A", totalAmount: 0, orderItems: [{ unit_price: 70, quantity: 1 }] },
    ]);
    assert.deepEqual(result, [
      { externalId: "A", shippingCost: 7 },
      { externalId: "B", shippingCost: 3 },
    ]);
  });

  it("distribui resto por maior fração e desempata pelo id", () => {
    assert.deepEqual(allocateShippingCostByOrderRevenue(0.01, [
      { externalId: "B", totalAmount: 1, orderItems: [] },
      { externalId: "A", totalAmount: 1, orderItems: [] },
    ]), [
      { externalId: "A", shippingCost: 0.01 },
      { externalId: "B", shippingCost: 0 },
    ]);
    assert.deepEqual(allocateShippingCostByOrderRevenue(0.02, [
      { externalId: "A", totalAmount: 1, orderItems: [] },
      { externalId: "B", totalAmount: 2, orderItems: [] },
    ]), [
      { externalId: "A", shippingCost: 0.01 },
      { externalId: "B", shippingCost: 0.01 },
    ]);
  });

  it("usa peso uniforme quando todas as receitas são inválidas", () => {
    assert.deepEqual(allocateShippingCostByOrderRevenue(1, [
      { externalId: "A", totalAmount: Number.NaN, orderItems: [{ unitPrice: "invalid", quantity: 1 }] },
      { externalId: "B", totalAmount: -10, orderItems: null },
    ]), [
      { externalId: "A", shippingCost: 0.5 },
      { externalId: "B", shippingCost: 0.5 },
    ]);
  });

  it("usa total do pedido quando itens não produzem receita positiva", () => {
    assert.deepEqual(allocateShippingCostByOrderRevenue(5, [
      { externalId: "A", totalAmount: 100, orderItems: [{ unitPrice: 0, quantity: 2 }] },
    ]), [{ externalId: "A", shippingCost: 5 }]);
  });

  it("normaliza custo negativo e defaults dos itens", () => {
    assert.deepEqual(allocateShippingCostByOrderRevenue(-5, [
      { externalId: "A", totalAmount: 10, orderItems: [{}] },
    ]), [{ externalId: "A", shippingCost: 0 }]);
  });
});
