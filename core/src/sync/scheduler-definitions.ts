import { SYNC_QUEUES } from "./sync-queue-names";

export const SCHEDULER_CRITICALITIES = {
  LOW: "low",
  MEDIUM: "medium",
  HIGH: "high",
} as const;

export type SchedulerCriticality =
  (typeof SCHEDULER_CRITICALITIES)[keyof typeof SCHEDULER_CRITICALITIES];

export interface SchedulerDefinition {
  name: string;
  queueName: string;
  description: string;
  owner: "reconcile" | "maintenance" | "billing" | "runtime";
  criticality: SchedulerCriticality;
  expectedIntervalSeconds: number;
  healthGraceSeconds?: number;
  defaultPatterns: string[];
  timezone?: string;
  executionMode?: "bullmq" | "cron";
}

export const SCHEDULER_DEFINITIONS: SchedulerDefinition[] = [
  {
    name: "scheduler.onboarding.recovery",
    queueName: SYNC_QUEUES.SCHEDULER,
    description:
      "Retoma somente onboardings liberados após ação exigida pelo marketplace, sem disparar reconciles.",
    owner: "maintenance",
    criticality: SCHEDULER_CRITICALITIES.HIGH,
    expectedIntervalSeconds: 12 * 60 * 60,
    defaultPatterns: ["0 0,12 * * *"],
    timezone: "America/Sao_Paulo",
  },
  {
    name: "scheduler.orders.recent.reconcile",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Enfileira reconcile recente de pedidos por data de última atualização.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.HIGH,
    expectedIntervalSeconds: 6 * 60 * 60,
    defaultPatterns: ["0 11,15,19,23 * * *"],
  },
  {
    name: "scheduler.orders.audit.reconcile",
    queueName: SYNC_QUEUES.SCHEDULER,
    description:
      "Enfileira auditoria de pedidos a cada quatro dias para corrigir drift do incremental.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.HIGH,
    expectedIntervalSeconds: 4 * 24 * 60 * 60,
    defaultPatterns: ["0 6 */4 * *"],
  },
  {
    name: "scheduler.items.reconcile",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Enfileira reconcile incremental de itens para contas elegíveis.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.MEDIUM,
    expectedIntervalSeconds: 24 * 60 * 60,
    defaultPatterns: ["20 12 * * *"],
  },
  {
    name: "scheduler.visits.reconcile",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Enfileira reconcile agregado de visitas por conta para contas elegíveis.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.MEDIUM,
    expectedIntervalSeconds: 24 * 60 * 60,
    defaultPatterns: ["0 6 * * *"],
  },
  {
    name: "scheduler.item-visits.refresh",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Enfileira refresh diário de visitas por anúncio ativo do Mercado Livre.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.LOW,
    expectedIntervalSeconds: 24 * 60 * 60,
    defaultPatterns: ["30 11 * * *"],
    timezone: "America/Sao_Paulo",
  },
  {
    name: "scheduler.promotions.reconcile",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Enfileira reconcile incremental de promoções para contas elegíveis.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.MEDIUM,
    expectedIntervalSeconds: 24 * 60 * 60,
    defaultPatterns: ["40 8 * * *"],
  },
  {
    name: "scheduler.post-purchase.reconcile",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Enfileira reconcile diário de reclamações/devoluções pós-venda por última atualização.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.MEDIUM,
    expectedIntervalSeconds: 24 * 60 * 60,
    defaultPatterns: ["10 9 * * *"],
  },
  {
    name: "scheduler.ads.refresh",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Dispara o refresh curto de Product Ads para contas elegíveis.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.MEDIUM,
    expectedIntervalSeconds: 24 * 60 * 60,
    defaultPatterns: ["0 14 * * *"],
  },
  {
    name: "scheduler.ads.audit",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Audita D-2 de Product Ads por checksum e repara snapshots divergentes.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.MEDIUM,
    expectedIntervalSeconds: 24 * 60 * 60,
    defaultPatterns: ["20 1 * * *"],
  },
  {
    name: "scheduler.ads.live-cost.refresh",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Dispara o refresh horário do custo intradiário de Product Ads para contas elegíveis.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.MEDIUM,
    expectedIntervalSeconds: 60 * 60,
    defaultPatterns: ["0 * * * *"],
  },
  {
    name: "scheduler.shopee.ads.reconcile",
    queueName: SYNC_QUEUES.SCHEDULER,
    description:
      "Reconcilia Shopee Ads de D-2 a D-1 para contas elegíveis e promove snapshots completos.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.MEDIUM,
    expectedIntervalSeconds: 24 * 60 * 60,
    defaultPatterns: ["15 11 * * *"],
    timezone: "America/Sao_Paulo",
  },
  {
    name: "scheduler.shopee.ads.audit",
    queueName: SYNC_QUEUES.SCHEDULER,
    description:
      "Audita Shopee Ads de D-8 a D-1 para corrigir divergências dentro da janela de atribuição.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.MEDIUM,
    expectedIntervalSeconds: 24 * 60 * 60,
    defaultPatterns: ["40 22 * * *"],
    timezone: "America/Sao_Paulo",
  },
  {
    name: "scheduler.shopee.ads.live-cost.refresh",
    queueName: SYNC_QUEUES.SCHEDULER,
    description:
      "Atualiza por hora o gasto intradiário acumulado de Shopee Ads para contas elegíveis.",
    owner: "reconcile",
    criticality: SCHEDULER_CRITICALITIES.MEDIUM,
    expectedIntervalSeconds: 60 * 60,
    defaultPatterns: ["10 * * * *"],
    timezone: "America/Sao_Paulo",
  },
  {
    name: "scheduler.token.refresh",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Renova proativamente tokens que expiram em menos de 3 horas.",
    owner: "maintenance",
    criticality: SCHEDULER_CRITICALITIES.HIGH,
    expectedIntervalSeconds: 60 * 60,
    defaultPatterns: ["30 * * * *"],
  },
  {
    name: "scheduler.audit.logs.cleanup",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Remove logs técnicos expirados e recibos LGPD fora da retenção.",
    owner: "maintenance",
    criticality: SCHEDULER_CRITICALITIES.LOW,
    expectedIntervalSeconds: 60 * 60,
    defaultPatterns: ["37 * * * *"],
  },
  {
    name: "scheduler.observability.retention-backfill",
    queueName: SYNC_QUEUES.SCHEDULER,
    description:
      "Preenche expiresAt legado em lotes pequenos durante o rollout expand/contract.",
    owner: "maintenance",
    criticality: SCHEDULER_CRITICALITIES.LOW,
    expectedIntervalSeconds: 15 * 60,
    defaultPatterns: ["*/15 * * * *"],
  },
  {
    name: "scheduler.snapshots.compaction",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Compacta snapshots analíticos e limpa retenção histórica.",
    owner: "maintenance",
    criticality: SCHEDULER_CRITICALITIES.LOW,
    expectedIntervalSeconds: 7 * 24 * 60 * 60,
    defaultPatterns: ["0 3 * * 0"],
  },
  {
    name: "scheduler.reputation.refresh",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Atualiza dados de reputação do seller para contas ativas.",
    owner: "maintenance",
    criticality: SCHEDULER_CRITICALITIES.LOW,
    expectedIntervalSeconds: 24 * 60 * 60,
    defaultPatterns: ["0 4 * * *"],
  },
  {
    name: "scheduler.revenue-awards.refresh",
    queueName: SYNC_QUEUES.SCHEDULER,
    description: "Atualiza os aggregates persistidos das plaquinhas de faturamento por conta.",
    owner: "maintenance",
    criticality: SCHEDULER_CRITICALITIES.LOW,
    expectedIntervalSeconds: 24 * 60 * 60,
    defaultPatterns: ["30 4 * * *"],
  },
  {
    name: "scheduler.web-push.recovery",
    queueName: SYNC_QUEUES.SCHEDULER,
    description:
      "Recupera dispatches Web Push persistidos que não chegaram à fila ou ficaram stale.",
    owner: "maintenance",
    criticality: SCHEDULER_CRITICALITIES.HIGH,
    expectedIntervalSeconds: 60,
    defaultPatterns: ["* * * * *"],
  },
  {
    name: "scheduler.sales-digest.dispatch",
    queueName: SYNC_QUEUES.SCHEDULER,
    description:
      "Enfileira resumos de vendas por e-mail (manhã/noite) conforme preferências do usuário. Execução manual ignora horário e dedupe do dia.",
    owner: "maintenance",
    criticality: SCHEDULER_CRITICALITIES.LOW,
    expectedIntervalSeconds: 15 * 60,
    defaultPatterns: ["*/15 * * * *"],
  },
];

export const DIRECT_SCHEDULER_DEFINITIONS: SchedulerDefinition[] = [
  {
    name: "scheduler.billing.marketplace-access",
    queueName: "direct-cron",
    description:
      "Suspende ou reativa marketplaces conforme o estado autoritativo da assinatura.",
    owner: "billing",
    criticality: SCHEDULER_CRITICALITIES.HIGH,
    expectedIntervalSeconds: 5 * 60,
    healthGraceSeconds: 60,
    defaultPatterns: ["* * * * *"],
    executionMode: "cron",
  },
  {
    name: "scheduler.billing.provider-sync",
    queueName: "direct-cron",
    description:
      "Retoma intenções persistidas de alteração externa de assinatura na Cakto.",
    owner: "billing",
    criticality: SCHEDULER_CRITICALITIES.HIGH,
    expectedIntervalSeconds: 5 * 60,
    healthGraceSeconds: 60,
    defaultPatterns: ["* * * * *"],
    executionMode: "cron",
  },
  {
    name: "scheduler.billing.orphan-refunds",
    queueName: "direct-cron",
    description:
      "Reconcilia pagamentos órfãos e solicita reembolso quando necessário.",
    owner: "billing",
    criticality: SCHEDULER_CRITICALITIES.HIGH,
    expectedIntervalSeconds: 5 * 60,
    healthGraceSeconds: 60,
    defaultPatterns: ["* * * * *"],
    executionMode: "cron",
  },
  {
    name: "scheduler.billing.cakto-webhooks",
    queueName: "direct-cron",
    description:
      "Processa, recupera e aplica eventos Cakto persistidos antes do ACK.",
    owner: "billing",
    criticality: SCHEDULER_CRITICALITIES.HIGH,
    expectedIntervalSeconds: 5 * 60,
    healthGraceSeconds: 60,
    defaultPatterns: ["*/10 * * * * *"],
    executionMode: "cron",
  },
  {
    name: "scheduler.runtime.config-sync",
    queueName: "direct-cron",
    description:
      "Aplica configurações de concorrência e agenda persistidas aos workers.",
    owner: "runtime",
    criticality: SCHEDULER_CRITICALITIES.HIGH,
    expectedIntervalSeconds: 5 * 60,
    healthGraceSeconds: 60,
    defaultPatterns: ["* * * * *"],
    executionMode: "cron",
  },
];

export const OPERATIONAL_SCHEDULER_DEFINITIONS: SchedulerDefinition[] = [
  ...SCHEDULER_DEFINITIONS,
  ...DIRECT_SCHEDULER_DEFINITIONS,
];

/** Nome do scheduler de digest — útil para execução manual com force no admin. */
export const SALES_DIGEST_DISPATCH_SCHEDULER_NAME =
  "scheduler.sales-digest.dispatch";

export function getSchedulerDefinition(name: string): SchedulerDefinition | undefined {
  return SCHEDULER_DEFINITIONS.find((definition) => definition.name === name);
}
