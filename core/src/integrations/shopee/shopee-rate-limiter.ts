import { Injectable, Logger } from "@nestjs/common";
import { CacheService } from "../../cache/cache.service";
import type { ShopeeEndpointFamily } from "./shopee.constants";

const DEFAULT_GLOBAL_INTERVAL_MS = 900;
const DEFAULT_ACCOUNT_INTERVAL_MS = 700;

const DEFAULT_ENDPOINT_INTERVAL_MS: Record<ShopeeEndpointFamily, number> = {
  auth: 1_000,
  shop: 1_000,
  orders_list: 1_200,
  orders_detail: 1_500,
  escrow: 2_000,
  items_list: 1_400,
  items_detail: 1_800,
};

@Injectable()
export class ShopeeRateLimiter {
  private readonly logger = new Logger(ShopeeRateLimiter.name);

  constructor(private readonly cache: CacheService) {}

  async throttle(accountId: string, endpoint: ShopeeEndpointFamily): Promise<void> {
    await this.acquireSlot(
      "__global__",
      this.intervalFromEnv("SHOPEE_RATE_LIMIT_GLOBAL_MS", DEFAULT_GLOBAL_INTERVAL_MS),
    );
    await this.acquireSlot(
      accountId,
      this.intervalFromEnv("SHOPEE_RATE_LIMIT_ACCOUNT_MS", DEFAULT_ACCOUNT_INTERVAL_MS),
    );
    await this.acquireSlot(
      `${accountId}:${endpoint}`,
      this.endpointInterval(endpoint),
    );
  }

  private endpointInterval(endpoint: ShopeeEndpointFamily): number {
    const envKey = `SHOPEE_RATE_LIMIT_${endpoint.toUpperCase()}_MS`;
    return this.intervalFromEnv(envKey, DEFAULT_ENDPOINT_INTERVAL_MS[endpoint]);
  }

  private intervalFromEnv(key: string, fallback: number): number {
    const raw = process.env[key]?.trim();
    if (!raw) return fallback;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }

  private async acquireSlot(key: string, intervalMs: number): Promise<void> {
    const ttlSec = Math.ceil(intervalMs / 1000) + 1;
    const bucket = Math.floor(Date.now() / intervalMs);
    const redisKey = `shopee_rl:${key}:${bucket}`;
    const count = await this.cache.incr(redisKey, ttlSec);
    if (count === 1) return;

    const msIntoWindow = Date.now() % intervalMs;
    const waitMs = intervalMs - msIntoWindow + 100;
    const shortKey = key.length > 28 ? `${key.slice(0, 24)}...` : key;
    this.logger.log(
      `[shopee-rl] slot ocupado (count=${count}) [${shortKey}] aguardando ${waitMs}ms`,
    );
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return this.acquireSlot(key, intervalMs);
  }
}
