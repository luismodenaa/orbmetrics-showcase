import { Inject, Injectable } from "@nestjs/common";
import {
  orderQuotaPeriodKeyOf,
  type OrderQuotaUsage,
} from "../billing/billing-order-quota";
import type { IOrderQuotaRepository } from "./interfaces/i-order-quota.repository";
import type { IOrderQuotaService } from "./interfaces/i-order-quota.service";
import { ORDER_QUOTA_REPOSITORY } from "./order-quota.tokens";
import {
  ORDER_QUOTA_BACKFILL_STATUS,
  ORDER_QUOTA_MAINTENANCE_BATCH_SIZE,
  type OrderQuotaMaintenanceResult,
} from "./order-quota.types";

@Injectable()
export class OrderQuotaService implements IOrderQuotaService {
  constructor(
    @Inject(ORDER_QUOTA_REPOSITORY)
    private readonly repository: IOrderQuotaRepository,
  ) {}

  /** Medição do owner na competência corrente. Erros de banco sobem: acesso por cota nunca falha aberto. */
  getUsage(ownerId: string, now: Date): Promise<OrderQuotaUsage> {
    return this.repository.findUsage(ownerId, orderQuotaPeriodKeyOf(now));
  }

  getUsageByOwner(ownerIds: string[], now: Date): Promise<Map<string, OrderQuotaUsage>> {
    return this.repository.findUsageByOwner(ownerIds, orderQuotaPeriodKeyOf(now));
  }

  async hasCompletedCurrentBackfill(now: Date): Promise<boolean> {
    const backfill = await this.repository.findBackfill(orderQuotaPeriodKeyOf(now));
    return backfill?.status === ORDER_QUOTA_BACKFILL_STATUS.COMPLETED;
  }

  /**
   * Um passo limitado e retomável da manutenção da medição: avança o backfill do mês corrente (checkpoint durável por
   * owner) e, depois de pronto, reconcilia um lote de contadores desviados. Seguro para rodar em paralelo e repetir.
   */
  async runMaintenance(
    now: Date,
    batchSize: number = ORDER_QUOTA_MAINTENANCE_BATCH_SIZE,
  ): Promise<OrderQuotaMaintenanceResult> {
    const periodKey = orderQuotaPeriodKeyOf(now);
    const firstConnectionOwners = await this.repository.backfillFirstConnections(batchSize);
    const backfill = await this.repository.startBackfill(periodKey);
    const result: OrderQuotaMaintenanceResult = {
      periodKey,
      backfillOwners: 0,
      backfillCompleted: backfill.status === ORDER_QUOTA_BACKFILL_STATUS.COMPLETED,
      reconciledOwners: firstConnectionOwners,
    };

    if (!result.backfillCompleted) {
      const owners = await this.repository.listOwnersAfter(backfill.cursorOwnerId, batchSize);
      for (const ownerId of owners) {
        await this.repository.rebuildOwnerPeriod(ownerId, periodKey);
        result.backfillOwners += 1;
      }
      const lastOwner = owners[owners.length - 1];
      if (owners.length < batchSize) {
        await this.repository.completeBackfill(periodKey, owners.length);
        result.backfillCompleted = true;
      } else if (lastOwner) {
        await this.repository.advanceBackfill(periodKey, lastOwner, owners.length);
      }
      return result;
    }

    const drifted = await this.repository.findDriftedOwners(periodKey, batchSize);
    for (const ownerId of drifted) {
      await this.repository.recountOwnerPeriod(ownerId, periodKey);
      result.reconciledOwners += 1;
    }
    return result;
  }
}
