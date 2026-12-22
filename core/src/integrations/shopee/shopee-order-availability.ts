import { NotFoundException } from "@nestjs/common";
import { ShopeeOrderEventualConsistencyError } from "./errors/shopee-order-eventual-consistency.error";

export type ShopeeOrderLookupSource = "webhook" | "manual" | "scheduler";

export function createShopeeMissingOrderError(
  orderId: string,
  source: ShopeeOrderLookupSource | undefined,
): Error {
  return source === "webhook"
    ? new ShopeeOrderEventualConsistencyError()
    : new NotFoundException(`Pedido Shopee ${orderId} não encontrado`);
}
