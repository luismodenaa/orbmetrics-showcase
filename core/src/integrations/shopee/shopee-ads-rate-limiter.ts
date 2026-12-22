import { Injectable } from "@nestjs/common";
import { CacheService } from "../../cache/cache.service";
import type { ShopeeAdsEndpoint } from "./shopee-ads.constants";

// Operational pacing defaults, not claims about provider quotas. Every family
// can be tightened independently from environment configuration.
const CONSERVATIVE_DEFAULT_INTERVAL_MS = 2_000;

@Injectable()
export class ShopeeAdsRateLimiter {
  constructor(private readonly cache: CacheService) {}

  async throttle(
    marketplaceAccountId: string,
    partnerId: string,
    endpoint: ShopeeAdsEndpoint,
  ): Promise<void> {
    // Reserva os três domínios antes de aguardar. Assim chamadas concorrentes
    // recebem slots distribuídos estáveis e um fluxo com endpoints encadeados
    // não entra em starvation consumindo novamente o primeiro domínio no retry.
    const waits = await Promise.all([
      this.reserve(
        `partner:${partnerId}`,
        this.interval("SHOPEE_ADS_RATE_LIMIT_PARTNER_MS"),
      ),
      this.reserve(
        `shop:${marketplaceAccountId}`,
        this.interval("SHOPEE_ADS_RATE_LIMIT_SHOP_MS"),
      ),
      this.reserve(
        `endpoint:${marketplaceAccountId}:${endpoint}`,
        this.interval(
          `SHOPEE_ADS_RATE_LIMIT_ENDPOINT_${this.envSuffix(endpoint)}_MS`,
          "SHOPEE_ADS_RATE_LIMIT_ENDPOINT_MS",
        ),
      ),
    ]);
    const waitMs = Math.max(...waits);
    if (waitMs > 0) await this.waitForReservedSlot(waitMs);
  }

  private reserve(key: string, intervalMs: number): Promise<number> {
    return this.cache.reserveRateLimitSlot(`shopee_ads_rl:${key}`, intervalMs);
  }

  /** A espera pertence ao limiter; processors continuam sem sleeps ad hoc. */
  private waitForReservedSlot(waitMs: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, waitMs));
  }

  private interval(primaryKey: string, fallbackKey?: string): number {
    const raw =
      process.env[primaryKey]?.trim() ||
      (fallbackKey ? process.env[fallbackKey]?.trim() : undefined);
    if (!raw) return CONSERVATIVE_DEFAULT_INTERVAL_MS;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0
      ? parsed
      : CONSERVATIVE_DEFAULT_INTERVAL_MS;
  }

  private envSuffix(endpoint: ShopeeAdsEndpoint): string {
    return endpoint.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();
  }
}
