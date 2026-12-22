import { Injectable, Logger } from "@nestjs/common";
import { CacheService } from "../../cache/cache.service";
import {
  ML_ENDPOINT_FAMILY_INTERVAL_MS,
  ML_ENDPOINT_INTERVAL_MS,
  ML_GLOBAL_INTERVAL_MS,
} from "./ml-timing.config";

// ─── Intervalos mínimos por família de endpoint ────────────────────────────────

/**
 * Tempo mínimo entre chamadas consecutivas por (accountId × endpoint).
 * Ajustar aqui é suficiente para tunar o throughput — toda a lógica escala
 * automaticamente.
 */
const ENDPOINT_INTERVAL_MS = ML_ENDPOINT_INTERVAL_MS;

export type Endpoint = keyof typeof ML_ENDPOINT_INTERVAL_MS;

/**
 * Alguns endpoints compartilham pressão real de quota mesmo com sensibilidades
 * diferentes. Hoje o caso crítico é a família de itens:
 * search → multiget em sequência durante o onboarding.
 *
 * Mantemos o throttle específico por endpoint, mas adicionamos um bucket
 * compartilhado por conta para evitar que o orçamento total de "items" seja
 * consumido pela soma das duas fases.
 */
const ENDPOINT_FAMILY_INTERVAL_MS = ML_ENDPOINT_FAMILY_INTERVAL_MS;

type EndpointFamily = keyof typeof ENDPOINT_FAMILY_INTERVAL_MS;

const ENDPOINT_FAMILY_BY_ENDPOINT: Partial<Record<Endpoint, EndpointFamily>> = {
  items_search: "items_family",
  items_multiget: "items_family",
  items_update: "items_family",
  pricing_automation: "items_family",
};

const GLOBAL_ENDPOINT_FAMILY_BY_ENDPOINT: Partial<Record<Endpoint, EndpointFamily>> = {
  ads: "ads_global",
  visits: "visits_global",
};

/**
 * Throttle global entre todas as contas (proteção contra limite por app).
 * Cadência mínima global configurada em ml-timing.config.ts.
 */
const GLOBAL_INTERVAL_MS = ML_GLOBAL_INTERVAL_MS;

// ─── MlRateLimiter ────────────────────────────────────────────────────────────

/**
 * Throttle distribuído para a API do Mercado Livre.
 *
 * Estado mantido no Redis (via CacheService) — compartilhado entre todos os
 * workers e processos. Garante que múltiplos jobs simultâneos (diferentes
 * contas ou mesmo processo) respeitem os limites sem coordenação manual.
 *
 * Dois níveis de throttle por chamada:
 *   1. Global (chave __global__): limita o throughput total da aplicação
 *   2. Por conta × família lógica: limita orçamento compartilhado quando dois
 *      endpoints distintos pressionam a mesma quota real
 *   3. Por conta × endpoint: limita o throughput específico do endpoint
 *
 * Não há circuit breaker nem penalty adaptativa — o BullMQ com backoff
 * exponencial é o mecanismo correto para falhas persistentes.
 */
@Injectable()
export class MlRateLimiter {
  private readonly logger = new Logger(MlRateLimiter.name);
  private lastCongestionLogAt = 0;

  constructor(private readonly cache: CacheService) {}

  /**
   * Aguarda até que seja seguro fazer a próxima chamada para o endpoint dado.
   * Deve ser chamado ANTES de cada request à API ML.
   *
   * @param accountId  marketplaceAccountId (chave estável — não usa accessToken)
   * @param endpoint   família do endpoint ("orders" | "items_search" | "items_multiget" | "ads" | "shipments")
   */
  async throttle(accountId: string, endpoint: Endpoint): Promise<void> {
    await this._acquireSlot("__global__", GLOBAL_INTERVAL_MS);
    const globalFamily = GLOBAL_ENDPOINT_FAMILY_BY_ENDPOINT[endpoint];
    if (globalFamily) {
      await this._acquireSlot(
        `__global__:${globalFamily}`,
        ENDPOINT_FAMILY_INTERVAL_MS[globalFamily],
      );
    }
    const family = ENDPOINT_FAMILY_BY_ENDPOINT[endpoint];
    if (family) {
      await this._acquireSlot(
        `${accountId}:${family}`,
        ENDPOINT_FAMILY_INTERVAL_MS[family],
      );
    }
    await this._acquireSlot(`${accountId}:${endpoint}`, ENDPOINT_INTERVAL_MS[endpoint]);
  }

  // ── Internals ───────────────────────────────────────────────────────────────

  /** Reserva um slot distribuído único e aguarda uma única vez até ele. */
  private async _acquireSlot(key: string, intervalMs: number): Promise<void> {
    const waitMs = await this.cache.reserveRateLimitSlot(`ml_rl:v2:${key}`, intervalMs);
    if (waitMs <= 0) return;

    this.logCongestionIfNeeded(key, waitMs);
    await this._sleep(waitMs);
  }

  private logCongestionIfNeeded(key: string, waitMs: number): void {
    const now = Date.now();
    if (waitMs < 5_000 || now - this.lastCongestionLogAt < 30_000) return;

    this.lastCongestionLogAt = now;
    const shortKey = key.length > 20 ? `${key.slice(0, 16)}…` : key;
    this.logger.warn(
      `[rl] fila distribuída congestionada [${shortKey}] — slot reservado em ${waitMs}ms`,
    );
  }

  private _sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }
}
