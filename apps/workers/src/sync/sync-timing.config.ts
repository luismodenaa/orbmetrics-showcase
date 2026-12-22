export const ORDER_RECONCILE_WINDOWS = {
  recentDaysBack: 1,
  auditDaysBack: 7,
} as const;

export const SYNC_QUEUE_BACKOFF_MS = {
  // Backoff padrão para retries automáticos da fila system.scheduler. 30_000ms = 30s.
  scheduler: 30_000,
  // Backoff padrão para retries da fila de ingestão por webhook. 10_000ms = 10s.
  webhook: 10_000,
  // Backoff padrão para retries da fila de reconciliação periódica de pedidos. 15_000ms = 15s.
  ordersRefresh: 15_000,
  // Backoff padrão para retries da fila de reconciliação periódica de itens. 30_000ms = 30s.
  itemsRefresh: 30_000,
  // Backoff padrão para retries da fila de reconciliação de visitas por item. 30_000ms = 30s.
  itemVisitsRefresh: 30_000,
  // Backoff padrão para retries da fila de reconciliação periódica de promoções. 30_000ms = 30s.
  promotionsRefresh: 30_000,
  // Backoff padrão para retries da fila de reconciliação diária de pós-venda. 60_000ms = 1min.
  postPurchaseReconcile: 60_000,
  // Shipment pode chegar antes do pedido no webhook; 60s permite que orders_v2 seja persistido sem rajada de retry.
  shipmentsReconcile: 60_000,
  // Backoff para mutações de promoção iniciadas pelo usuário. 30_000ms = 30s.
  promotionMutations: 30_000,
  // Backoff padrão para retries automáticos da fila de backfill histórico de Ads. 30 * 60_000ms = 30min.
  adsBackfill: 30 * 60_000,
  // Backoff padrão para retries da fila de enriquecimento histórico de frete. 60_000ms = 1min.
  shipmentsEnrich: 60_000,
  // Backoff padrão para retries da fila de atualização curta de Ads. 30_000ms = 30s.
  adsRefresh: 30_000,
  // Backoff padrão para requeue controlado da auditoria de Ads. 30_000ms = 30s.
  adsAudit: 30_000,
  // Backoff padrão para retries da fila de custo intradiário de Ads. 30_000ms = 30s.
  adsLiveCostRefresh: 30_000,
  positioningAnalysis: 30_000,
  salesDigest: 15_000,
  saleNotifications: 15_000,
  adminBroadcast: 15_000,
  // Backoff de Web Push para erros de rede, 429 e 5xx dos push services.
  webPush: 30_000,
} as const;

export const SYNC_WORKER_LOCK_DURATION_MS = {
  // Janela de lock padrão para workers que executam I/O externo com o Mercado Livre. 10min absorve chamadas lentas sem depender do default do BullMQ.
  marketplaceExternal: 10 * 60_000,
} as const;

export const SHIPMENT_ORDER_PENDING_CONFIG = {
  // Checks locais em +1h, +2h e +3h, ancorados na primeira ausência observada.
  intervalMs: 60 * 60_000,
  maxChecks: 3,
} as const;

export const SYNC_SUCCESS_CACHE_TTL_SECONDS = {
  // TTL do marcador de sucesso de marketplace.ads.reconcile por conta + D-1.
  // 36h cobre reexecuções manuais e o segundo slot do mesmo dia sem vazar para retenção longa.
  adsRefreshWindow: 36 * 60 * 60,
} as const;

export const SYNC_QUEUE_JITTER_MS = {
  // Jitter máximo aleatório aplicado ao enqueue de marketplace.orders.*.reconcile para espalhar carga entre contas. 60_000ms = 1min.
  ordersRefresh: 60_000,
  // Jitter máximo aleatório aplicado ao enqueue de marketplace.items.reconcile para evitar rajadas sincronizadas. 120_000ms = 2min.
  itemsRefresh: 120_000,
  // Jitter máximo aleatório aplicado ao enqueue de marketplace.visits.reconcile para evitar rajadas sincronizadas. 120_000ms = 2min.
  itemVisitsRefresh: 120_000,
  // Jitter máximo aleatório aplicado ao enqueue de marketplace.promotions.reconcile para dessicronizar contas. 60_000ms = 1min.
  promotionsRefresh: 60_000,
  // Jitter máximo aplicado ao enqueue de pós-venda. 5min evita rajada sem deixar execução manual parecendo travada.
  postPurchaseReconcile: 5 * 60_000,
  // Jitter máximo aleatório aplicado ao enqueue de marketplace.ads.reconcile. 60_000ms = 1min.
  adsRefresh: 60_000,
  // Jitter máximo aleatório aplicado ao enqueue de marketplace.ads.audit. 30min espalha reparos D-2 à noite.
  adsAudit: 30 * 60_000,
  // Jitter máximo aleatório aplicado ao enqueue de marketplace.ads.live-cost.refresh. 60_000ms = 1min.
  adsLiveCostRefresh: 60_000,
} as const;

export const SYNC_CAPACITY_DELAY_MS = {
  // Espera antes de tentar novamente um onboarding quando a conta já está ocupada por outro trabalho histórico pesado. 90_000ms = 1,5min.
  onboarding: 90_000,
  // Espera antes de tentar novamente marketplace.onboarding.history.ads quando a lease histórica da conta está ocupada. 90_000ms = 1,5min.
  adsBackfill: 90_000,
  // Espera antes de tentar novamente marketplace.onboarding.history.shipments quando Ads/history ou outra fase histórica pesada está ocupando a conta. 3 * 60_000ms = 3min.
  shipmentsEnrich: 3 * 60_000,
  // Espera base antes de tentar novamente a busca global de itens quando outra conta já está usando essa janela sensível. 10_000ms = 10s.
  itemsFamilyDomain: 10_000,
  // Espera base antes de tentar novamente ads_history quando outra conta já está usando a janela global desse domínio pesado. 20_000ms = 20s.
  adsHistoryDomain: 20_000,
  // Espera base antes de tentar novamente ads_audit quando outra auditoria pesada já está em execução. 5min.
  adsAuditDomain: 5 * 60_000,
} as const;

export const SYNC_CAPACITY_JITTER_MS = {
  // Jitter máximo adicionado ao requeue por contenção global da busca de itens para dessicronizar contas. 2_000ms = 2s.
  itemsFamilyDomain: 2_000,
  // Jitter máximo adicionado ao requeue por contenção global de ads_history para dessicronizar contas. 5_000ms = 5s.
  adsHistoryDomain: 5_000,
  // Jitter máximo adicionado ao requeue por contenção global de ads_audit. 30min.
  adsAuditDomain: 30 * 60_000,
} as const;

export const SYNC_ONBOARDING_HISTORY_CONFIG = {
  // Janela histórica padrão do onboarding inicial. Reduzida para 3 dias para minimizar volume de API no primeiro sync.
  totalDays: 3,
  // Tamanho do lote por janela histórica do onboarding inicial. Mantido igual à janela total para executar em uma única fatia.
  batchDays: 3,
} as const;

export const SYNC_CONTINUATION_CONFIG = {
  // Quantas páginas de items_search o onboarding pode consumir por execução antes de se auto-fracionar. 8 = até 8 páginas por job.
  itemsSearchPagesPerExecution: 8,
  // Delay entre uma execução e a continuação da fase items_search. 10_000ms = 10s.
  itemsSearchDelayMs: 10_000,
  // Quantos batches de multiget de itens o onboarding pode consumir por execução antes de se auto-fracionar. 16 = até 16 lotes por job.
  itemsMultigetBatchesPerExecution: 16,
  // Delay entre uma execução e a continuação da fase items_multiget. 10_000ms = 10s.
  itemsMultigetDelayMs: 10_000,
  // Quantos itens da fila dedicada de visitas podem ser processados por execução. 100 mantém cada job abaixo da janela de lock padrão.
  itemVisitsItemsPerExecution: 100,
  // Delay entre continuações consecutivas da fila dedicada de visitas. 10min reduz pressão contínua no endpoint de visits.
  itemVisitsContinuationDelayMs: 10 * 60_000,
  // Cooldown global da família de itens após cada fatia concluída. 0 = apenas serializa concorrência simultânea, sem impor espera extra entre contas.
  itemsFamilyCooldownMs: 0,
  // Quantas janelas históricas de Ads podem ser processadas por execução do backfill. 1 = 1 janela por job.
  adsHistoryWindowsPerExecution: 1,
  // Quantas campanhas por janela histórica de Ads podem ser processadas por execução. 16 = até 16 campanhas por job.
  adsHistoryCampaignsPerExecution: 16,
  // Delay entre uma execução e a continuação do backfill histórico de Ads. 20_000ms = 20s.
  adsBackfillDelayMs: 20_000,
  // Quantas páginas/requisições de repair da auditoria de Ads uma execução pode consumir antes de continuar em outro job.
  adsAuditRequestsPerExecution: 20,
  // Delay entre fatias de repair da auditoria de Ads. 5min reduz pressão contínua no Product Ads.
  adsAuditContinuationDelayMs: 5 * 60_000,
  // Delay inicial antes de começar o enriquecimento histórico de frete após o core onboarding. 30_000ms = 30s.
  shipmentsInitialDelayMs: 30_000,
  // Quantos pedidos de frete histórico podem ser tentados por execução antes de reenfileirar o próximo lote. 20 = até 20 orders por job.
  shipmentsBatchSize: 20,
  // Delay entre lotes consecutivos de shipment enrichment quando ainda há pedidos pendentes. 5_000ms = 5s.
  shipmentsInterBatchDelayMs: 5_000,
  // Cooldown aplicado ao reenfileirar o histórico de frete após MlRateLimitError terminal. 60_000ms = 1min.
  shipmentsRateLimitDelayMs: 60_000,
} as const;

export const SYNC_SCHEDULER_CRON = {
  // Cron default da renovação proativa de tokens. "30 * * * *" = todo hora no minuto 30.
  tokenRefresh: "30 * * * *",
  // Cron default da limpeza diária de logs técnicos. "0 2 * * *" = 02:00 UTC.
  auditLogsCleanup: "0 2 * * *",
  // Cron default do refresh incremental de itens. "0 */4 * * *" = a cada 4 horas.
  itemsRefreshDefault: "0 */4 * * *",
  // Cron default do reconcile de visitas por item. "0 */6 * * *" = a cada 6 horas.
  itemVisitsRefreshDefault: "0 */6 * * *",
  // Cron default da compactação semanal de snapshots. "0 3 * * 0" = domingo às 03:00 UTC.
  snapshotCompaction: "0 3 * * 0",
  // Cron default do reconcile diário de pós-venda. "10 9 * * *" = 09:10 UTC / 06:10 BRT.
  postPurchaseReconcileDaily: "10 9 * * *",
  // Janela default de marketplace.ads.reconcile. "0 14 * * *" = 14:00 UTC / 11:00 BRT.
  adsRefreshDaily: "0 14 * * *",
  // Janela default de marketplace.ads.audit. "20 1 * * *" = 01:20 UTC / 22:20 BRT do dia local anterior.
  adsAuditNightly: "20 1 * * *",
  // Cron default do refresh horário de custo intradiário de Ads. "0 * * * *" = todo início de hora.
  adsLiveCostRefreshHourly: "0 * * * *",
} as const;

export const SYNC_BACKPRESSURE_LIMITS = {
  // Quantidade máxima de jobs pendentes de onboarding ao recuperar contas liberadas após ação do marketplace.
  onboardingRecovery: 20,
  // Quantidade máxima de jobs pendentes em marketplace.ads.reconcile antes de o scheduler pular novo enqueue. 30 = soma de active + waiting + delayed.
  adsRefresh: 30,
  // Quantidade máxima de jobs pendentes em marketplace.ads.audit antes de o scheduler pular novo enqueue.
  adsAudit: 30,
  // Soma máxima de marketplace.ads.reconcile + marketplace.ads.audit + marketplace.onboarding.history.ads antes de considerar o domínio Ads congestionado.
  adsCombined: 40,
  // Quantidade máxima de jobs pendentes em marketplace.ads.live-cost.refresh antes de o scheduler pular novo enqueue. 60 = soma de active + waiting + delayed.
  adsLiveCostRefresh: 60,
  // Quantidade máxima de jobs pendentes em marketplace.orders.*.reconcile antes de o scheduler pular novo enqueue. 50 = soma de active + waiting + delayed.
  ordersRefresh: 50,
  // Quantidade máxima de jobs pendentes em marketplace.items.reconcile antes de o scheduler pular novo enqueue. 30 = soma de active + waiting + delayed.
  itemsRefresh: 30,
  // Quantidade máxima de jobs pendentes em marketplace.visits.reconcile antes de o scheduler pular novo enqueue. 30 = soma de active + waiting + delayed.
  itemVisitsRefresh: 30,
  // Quantidade máxima de jobs pendentes em marketplace.promotions.reconcile antes de o scheduler pular novo enqueue. 30 = soma de active + waiting + delayed.
  promotionsRefresh: 30,
  // Quantidade máxima de jobs pendentes em marketplace.post-purchase.reconcile antes de pular novo enqueue.
  postPurchaseReconcile: 20,
  // A fila não descarta jobs acima deste valor; o enqueue aplica delay progressivo para absorver rajadas do webhook.
  shipmentsReconcile: 100,
} as const;

export function readVisitBudget(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10_000) {
    throw new Error(`${name} deve ser um inteiro entre 1 e 10000`);
  }
  return parsed;
}

// Limites de chamadas lógicas do diagnóstico por dia civil de São Paulo.
// O retry HTTP interno do ML pode fazer uma segunda tentativa para a mesma chamada.
export const ITEM_DIAGNOSTIC_VISIT_BUDGET = {
  appDaily: readVisitBudget(process.env.ITEM_DIAGNOSTIC_VISITS_APP_DAILY_BUDGET, 1_000, "ITEM_DIAGNOSTIC_VISITS_APP_DAILY_BUDGET"),
  accountDaily: readVisitBudget(process.env.ITEM_DIAGNOSTIC_VISITS_ACCOUNT_DAILY_BUDGET, 1_000, "ITEM_DIAGNOSTIC_VISITS_ACCOUNT_DAILY_BUDGET"),
  pageSize: 20,
  lookbackDays: 150,
  persistenceBatchSize: 30,
  redisTtlSeconds: 3 * 24 * 60 * 60,
} as const;
