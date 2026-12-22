import type { Prisma } from "@prisma/client";
import type { OrderQuotaUsage } from "../../billing/billing-order-quota";
import type {
  OrderQuotaBackfillRecord,
  OrderQuotaRecordInput,
} from "../order-quota.types";

export interface IOrderQuotaRepository {
  /**
   * Registra (ou corrige) o pedido no livro-razão e ajusta o contador do owner na mesma transação, sob um lock por
   * owner. Idempotente: repetir a mesma entrada não altera nada; cancelar e reabrir ajustam por delta sem negativar.
   */
  recordOrder(input: OrderQuotaRecordInput): Promise<void>;
  /** Lock transacional por owner (mesma chave de recordOrder, backfill e recontagem). */
  lockOwner(tx: Prisma.TransactionClient, ownerId: string): Promise<void>;
  /** Registra o pedido no ledger dentro de uma transação que já tomou lockOwner (usada pela escrita do pedido). */
  recordOrderInTransaction(tx: Prisma.TransactionClient, input: OrderQuotaRecordInput): Promise<void>;
  /** Pedidos contados do owner na competência e se a medição dessa competência está pronta. */
  findUsage(ownerId: string, periodKey: string): Promise<OrderQuotaUsage>;
  findUsageByOwner(ownerIds: string[], periodKey: string): Promise<Map<string, OrderQuotaUsage>>;
  findBackfill(periodKey: string): Promise<OrderQuotaBackfillRecord | null>;
  startBackfill(periodKey: string): Promise<OrderQuotaBackfillRecord>;
  listOwnersAfter(cursorOwnerId: string | null, limit: number): Promise<string[]>;
  /** Reconstrói o mês do owner a partir de Order (inserindo o que falta e corrigindo `counted`) e recalcula o contador. */
  rebuildOwnerPeriod(ownerId: string, periodKey: string): Promise<void>;
  /** Preenche a primeira conexão dos Free elegíveis já conectados e reconstrói o mês, atomicamente por owner. */
  backfillFirstConnections(limit: number): Promise<number>;
  advanceBackfill(periodKey: string, cursorOwnerId: string, owners: number): Promise<void>;
  completeBackfill(periodKey: string, owners: number): Promise<void>;
  findDriftedOwners(periodKey: string, limit: number): Promise<string[]>;
  /** Recalcula o contador a partir do livro-razão, sob o lock do owner. */
  recountOwnerPeriod(ownerId: string, periodKey: string): Promise<void>;
}
