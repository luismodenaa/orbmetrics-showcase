export const ORDER_QUOTA_BACKFILL_STATUS = {
  RUNNING: "RUNNING",
  COMPLETED: "COMPLETED",
} as const;

export type OrderQuotaBackfillStatus =
  (typeof ORDER_QUOTA_BACKFILL_STATUS)[keyof typeof ORDER_QUOTA_BACKFILL_STATUS];

/** Pedido canônico persistido, como o livro-razão o enxerga. */
export interface OrderQuotaRecordInput {
  ownerId: string;
  marketplaceAccountId: string;
  externalId: string;
  status: string;
  dateCreated: Date;
}

export interface OrderQuotaBackfillRecord {
  periodKey: string;
  status: string;
  cursorOwnerId: string | null;
  ownersProcessed: number;
}

export interface OrderQuotaMaintenanceResult {
  periodKey: string;
  backfillOwners: number;
  backfillCompleted: boolean;
  /** Owners corrigidos neste passo: primeira conexão preenchida ou contador desviado. */
  reconciledOwners: number;
}

/** Lote por execução do scheduler: pequeno, para nunca monopolizar o pool do worker. */
export const ORDER_QUOTA_MAINTENANCE_BATCH_SIZE = 25;
