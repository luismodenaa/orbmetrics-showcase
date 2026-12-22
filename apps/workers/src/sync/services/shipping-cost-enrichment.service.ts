import { Injectable } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import {
  allocateShippingCostByOrderRevenue,
  IntegrationsService,
  OrderRepository,
  type NormalizedShipmentCostResult,
} from "@orbmetrics/core";

export interface ShippingCostEnrichmentResult {
  processedShipments: number;
  updatedOrders: number;
  positiveCostOrders: number;
  zeroCostOrders: number;
}

@Injectable()
export class ShippingCostEnrichmentService {
  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly orderRepository: OrderRepository,
  ) {}

  async enrichShippingCosts(
    marketplace: Marketplace,
    marketplaceAccountId: string,
    token: string,
    orders: Array<{ externalId: string; marketplace: string; shippingId?: string | null }>,
  ): Promise<ShippingCostEnrichmentResult> {
    const emptyResult: ShippingCostEnrichmentResult = {
      processedShipments: 0,
      updatedOrders: 0,
      positiveCostOrders: 0,
      zeroCostOrders: 0,
    };
    if (marketplace !== "MERCADO_LIVRE") return emptyResult;

    const withShipping = orders.filter((o) => o.shippingId);
    if (withShipping.length === 0) return emptyResult;

    const enrichedIds = await this.orderRepository.findEnrichedShippingIds(
      marketplaceAccountId,
      withShipping.map((o) => o.externalId),
    );
    const pending = withShipping.filter((o) => !enrichedIds.has(o.externalId));
    if (pending.length === 0) return emptyResult;

    const mlApiService = (this.integrationsService.resolve(marketplace) as unknown as {
      apiService: {
        getShipmentCostBatch: (
          accessToken: string,
          shipmentIds: string[],
          accountId?: string,
        ) => Promise<Map<string, NormalizedShipmentCostResult>>;
      };
    }).apiService;

    const shipmentIds = [...new Set(pending.map((o) => o.shippingId!))];
    const shipmentData = await mlApiService.getShipmentCostBatch(
      token,
      shipmentIds,
      marketplaceAccountId,
    );

    const shipmentOrders = await this.orderRepository.findOrdersByShippingIds(
      marketplaceAccountId,
      marketplace,
      shipmentIds,
    );
    const ordersByShipmentId = new Map<string, typeof shipmentOrders>();
    for (const order of shipmentOrders) {
      const group = ordersByShipmentId.get(order.shippingId) ?? [];
      group.push(order);
      ordersByShipmentId.set(order.shippingId, group);
    }

    const result = { ...emptyResult };
    await this.orderRepository.updateDestinationStates(
      marketplaceAccountId,
      shipmentIds.flatMap((shippingId) => {
        const destinationStateCode =
          shipmentData.get(shippingId)?.destinationStateCode;
        return destinationStateCode
          ? [{ shippingId, destinationStateCode }]
          : [];
      }),
    );

    for (const shippingId of shipmentIds) {
      const cost = shipmentData.get(shippingId)?.cost ?? 0;
      const groupOrders = ordersByShipmentId.get(shippingId) ?? [];
      if (groupOrders.length === 0) continue;

      const allocations = allocateShippingCostByOrderRevenue(cost, groupOrders);
      await this.orderRepository.updateShippingCostAllocations(
        marketplaceAccountId,
        allocations,
      );

      result.processedShipments++;
      result.updatedOrders += allocations.length;
      result.positiveCostOrders += allocations.filter(
        (allocation) => allocation.shippingCost > 0,
      ).length;
      result.zeroCostOrders += allocations.filter(
        (allocation) => allocation.shippingCost === 0,
      ).length;
    }

    return result;
  }
}
