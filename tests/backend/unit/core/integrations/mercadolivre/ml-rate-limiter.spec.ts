import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CacheService } from "@orbmetrics/core/cache/cache.service";
import { MlRateLimiter } from "@orbmetrics/core/integrations/mercadolivre/ml-rate-limiter";
import { RecordingRateLimitCache } from "../../../../support/recording-rate-limit-cache";

describe("CACHE-004 | MlRateLimiter distribuído", () => {
  it("reserva global, família e endpoint usando marketplaceAccountId", async () => {
    const cache = new RecordingRateLimitCache();
    const limiter = new MlRateLimiter(cache as unknown as CacheService);

    await limiter.throttle("account-123", "items_search");

    assert.deepEqual(cache.reservations, [
      { key: "ml_rl:v2:__global__", intervalMs: 500 },
      { key: "ml_rl:v2:account-123:items_family", intervalMs: 9_000 },
      { key: "ml_rl:v2:account-123:items_search", intervalMs: 5_000 },
    ]);
  });

  it("Ads adiciona bucket global da família sem remover o bucket por conta", async () => {
    const cache = new RecordingRateLimitCache();
    const limiter = new MlRateLimiter(cache as unknown as CacheService);

    await limiter.throttle("account-ads", "ads");

    assert.deepEqual(cache.reservations, [
      { key: "ml_rl:v2:__global__", intervalMs: 500 },
      { key: "ml_rl:v2:__global__:ads_global", intervalMs: 2_000 },
      { key: "ml_rl:v2:account-ads:ads", intervalMs: 3_000 },
    ]);
  });

  it("visitas de contas distintas compartilham um bucket da aplicação", async () => {
    const cache = new RecordingRateLimitCache();
    const limiter = new MlRateLimiter(cache as unknown as CacheService);

    await limiter.throttle("account-a", "visits");
    await limiter.throttle("account-b", "visits");

    assert.deepEqual(cache.reservations, [
      { key: "ml_rl:v2:__global__", intervalMs: 500 },
      { key: "ml_rl:v2:__global__:visits_global", intervalMs: 3_000 },
      { key: "ml_rl:v2:account-a:visits", intervalMs: 3_000 },
      { key: "ml_rl:v2:__global__", intervalMs: 500 },
      { key: "ml_rl:v2:__global__:visits_global", intervalMs: 3_000 },
      { key: "ml_rl:v2:account-b:visits", intervalMs: 3_000 },
    ]);
  });

  it("isola a cadência de duas contas com o mesmo endpoint", async () => {
    const cache = new RecordingRateLimitCache();
    const limiter = new MlRateLimiter(cache as unknown as CacheService);

    await limiter.throttle("account-a", "orders");
    await limiter.throttle("account-b", "orders");

    assert.deepEqual(
      cache.reservations.filter((entry) => entry.key.endsWith(":orders")),
      [
        { key: "ml_rl:v2:account-a:orders", intervalMs: 1_500 },
        { key: "ml_rl:v2:account-b:orders", intervalMs: 1_500 },
      ],
    );
  });

  it("aguarda slot congestionado e evita espera física no teste", async () => {
    const waits = [5_001, 0, 0, 0, 5_001, 0, 0, 0];
    const cache = {
      async reserveRateLimitSlot() {
        return waits.shift() ?? 0;
      },
    };
    const limiter = new MlRateLimiter(cache as unknown as CacheService);
    (limiter as unknown as { _sleep: () => Promise<void> })._sleep = async () => undefined;

    await limiter.throttle("account-congested", "items_search");
    await limiter.throttle("account-congested-with-a-long-identifier", "items_search");
  });
});
