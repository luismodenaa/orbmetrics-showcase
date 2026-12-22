export const ML_ENDPOINT_INTERVAL_MS = {
  // Intervalo mínimo entre chamadas consecutivas a /orders por marketplaceAccountId. 1_500ms = 1,5s.
  orders: 1_500,
  // Intervalo mínimo entre páginas de descoberta de itens (/users/{seller}/items/search). 5_000ms = 5s.
  items_search: 5_000,
  // Intervalo mínimo entre chamadas de hidratação detalhada (/items?ids=...). 7_000ms = 7s.
  items_multiget: 7_000,
  // Intervalo mínimo entre updates de anúncios (/items/{id}). Compartilha quota da família items.
  items_update: 7_000,
  // Intervalo mínimo entre páginas de automação de preços por seller. 7_000ms = 7s.
  pricing_automation: 7_000,
  // Intervalo mínimo entre chamadas do recurso de visitas por item. 3_000ms = 3s.
  visits: 3_000,
  // Intervalo mínimo entre chamadas da família de Product Ads por conta. 3_000ms = 3s.
  ads: 3_000,
  // Intervalo mínimo entre chamadas da família de shipments (details, orders e costs). 1_200ms = 1,2s.
  shipments: 1_200,
  // Intervalo mínimo entre chamadas de /seller-promotions por conta. 1_000ms = 1s.
  promotions: 1_000,
  // Intervalo mínimo entre chamadas de pós-venda (/post-purchase/claims/returns). 1_500ms = 1,5s.
  post_purchase: 1_500,
} as const;

export const ML_ENDPOINT_FAMILY_INTERVAL_MS = {
  // Bucket compartilhado entre items_search e items_multiget para evitar pressão acumulada na família "items". 9_000ms = 9s.
  items_family: 9_000,
  // Bucket global compartilhado por todas as contas em Product Ads. 2_000ms = 1 request Ads a cada 2s no app.
  ads_global: 2_000,
  // Visitas compartilham uma cota de aplicação; contas distintas não podem somar rajadas.
  visits_global: 3_000,
} as const;

// Throttle global entre todas as contas para proteger quota do app como um todo. 500ms = 0,5s.
export const ML_GLOBAL_INTERVAL_MS = 500;

export const ML_RETRY_CONFIG = {
  // Número máximo de tentativas HTTP por chamada antes de propagar MlRateLimitError. 2 = tentativa inicial + 1 retry.
  maxAttempts: 2,
  // Espera padrão após 429 quando o header retry-after não vem na resposta do ML. 30_000ms = 30s.
  fallback429WaitMs: 30_000,
} as const;

export const ML_TOKEN_REFRESH_COORDINATION = {
  pollIntervalMs: 500,
  waitTimeoutMs: 130_000,
  staleClaimAfterMs: 130_000,
  maxClaimRounds: 2,
} as const;
