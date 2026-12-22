import type { OrderQuotaUsage } from "../../billing/billing-order-quota";
import type { OrderQuotaMaintenanceResult } from "../order-quota.types";

export interface IOrderQuotaService {
  getUsage(ownerId: string, now: Date): Promise<OrderQuotaUsage>;
  getUsageByOwner(ownerIds: string[], now: Date): Promise<Map<string, OrderQuotaUsage>>;
  hasCompletedCurrentBackfill(now: Date): Promise<boolean>;
  runMaintenance(now: Date, batchSize?: number): Promise<OrderQuotaMaintenanceResult>;
}

export const ORDER_QUOTA_SERVICE = "ORDER_QUOTA_SERVICE";
