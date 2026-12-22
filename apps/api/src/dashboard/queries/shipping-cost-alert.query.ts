import { Injectable } from "@nestjs/common";
import {
  ShippingCostMonitoringRepository,
  type ShippingCostMonitoringAlert,
} from "@orbmetrics/core";

@Injectable()
export class ShippingCostAlertQuery {
  constructor(private readonly repository: ShippingCostMonitoringRepository) {}

  execute(
    userId: string,
    filters: {
      accountIds: string[];
      dateFrom: Date;
      dateTo: Date;
    },
  ): Promise<ShippingCostMonitoringAlert> {
    return this.repository.getAlertSummary(userId, filters);
  }
}
