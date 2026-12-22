export class ShopeeOrderEventualConsistencyError extends Error {
  readonly code = "SHOPEE_ORDER_EVENTUAL_CONSISTENCY";

  constructor() {
    super("Pedido Shopee ainda não está disponível após o webhook");
    this.name = "ShopeeOrderEventualConsistencyError";
  }
}
