import * as assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import Redis from "ioredis";
import { CacheService } from "@orbmetrics/core/cache/cache.service";

const redisUrl = process.env.TEST_REDIS_URL!;
const prefix = `integration:${randomUUID()}`;
const cache = new CacheService();
const redis = new Redis(redisUrl, { maxRetriesPerRequest: 3 });

describe("CacheService (Redis)", () => {
  before(async () => {
    cache.onModuleInit();
    await redis.ping();
  });

  after(async () => {
    const keys = await redis.keys(`${prefix}:*`);
    if (keys.length > 0) await redis.del(...keys);
    await Promise.all([cache.onApplicationShutdown(), redis.quit()]);
  });

  it("preserva JSON, string bruta, TTL e estado persistente", async () => {
    const jsonKey = `${prefix}:json`;
    const rawKey = `${prefix}:raw`;
    const persistentKey = `${prefix}:persistent`;

    await cache.set(jsonKey, { amount: 42 }, 30);
    await redis.set(rawKey, "raw-value", "EX", 30);
    await cache.setPersistent(persistentKey, { checkpoint: 7 });

    assert.deepEqual(await cache.get(jsonKey), { amount: 42 });
    assert.equal(await cache.get(rawKey), "raw-value");
    assert.equal(await redis.ttl(jsonKey) > 0, true);
    assert.equal(await redis.ttl(persistentKey), -1);
    assert.deepEqual(await cache.get(persistentKey), { checkpoint: 7 });
  });

  it("garante ownership atômico ao adquirir, renovar e liberar lock", async () => {
    const key = `${prefix}:lock`;

    assert.equal(await cache.setIfAbsentRaw(key, "owner-a", 30), true);
    assert.equal(await cache.setIfAbsentRaw(key, "owner-b", 30), false);
    assert.equal(await cache.expireIfMatchesRaw(key, "owner-b", 60), false);
    assert.equal(await cache.expireIfMatchesRaw(key, "owner-a", 60), true);
    assert.equal(await redis.ttl(key) > 30, true);
    assert.equal(await cache.deleteIfMatchesRaw(key, "owner-b"), false);
    assert.equal(await cache.deleteIfMatchesRaw(key, "owner-a"), true);
    assert.equal(await redis.exists(key), 0);
  });

  it("percorre todos os cursores de SCAN e remove somente o padrão", async () => {
    const pipeline = redis.pipeline();
    for (let index = 0; index < 250; index += 1) {
      pipeline.set(`${prefix}:scan:${index}`, String(index));
    }
    pipeline.set(`${prefix}:preserve`, "yes");
    await pipeline.exec();

    const keys = await cache.scanKeys(`${prefix}:scan:*`, 7);
    assert.equal(new Set(keys).size, 250);

    await cache.delPattern(`${prefix}:scan:*`);
    assert.equal((await cache.scanKeys(`${prefix}:scan:*`)).length, 0);
    assert.equal(await cache.get(`${prefix}:preserve`), "yes");
  });

  it("inicializa o TTL do contador apenas no primeiro incremento", async () => {
    const key = `${prefix}:counter`;

    assert.equal(await cache.incr(key, 30), 1);
    const firstTtl = await redis.ttl(key);
    assert.equal(await cache.incr(key, 90), 2);
    const secondTtl = await redis.ttl(key);

    assert.equal(firstTtl > 0 && firstTtl <= 30, true);
    assert.equal(secondTtl <= firstTtl, true);
  });

  it("reserva slots distribuídos únicos sob concorrência", async () => {
    const key = `${prefix}:rate-limit`;
    const waits = (
      await Promise.all(
        Array.from({ length: 5 }, () => cache.reserveRateLimitSlot(key, 100)),
      )
    ).sort((left, right) => left - right);

    assert.equal(waits[0] <= 10, true);
    assert.equal(new Set(waits).size, waits.length);
    for (let index = 1; index < waits.length; index += 1) {
      assert.equal(waits[index] - waits[index - 1] >= 95, true);
    }
  });

  it("publica payload serializado para subscribers reais", async () => {
    const channel = `${prefix}:channel`;
    const subscriber = new Redis(redisUrl, { maxRetriesPerRequest: 3 });
    await subscriber.subscribe(channel);
    const received = new Promise<string>((resolve) => {
      subscriber.once("message", (_channel, message) => resolve(message));
    });

    assert.equal(await cache.publish(channel, { event: "ready" }), 1);
    assert.deepEqual(JSON.parse(await received), { event: "ready" });
    await subscriber.quit();
  });

  it("ignora remoção vazia e remove várias chaves explicitamente", async () => {
    const first = `${prefix}:del:first`;
    const second = `${prefix}:del:second`;
    await Promise.all([cache.set(first, 1, 30), cache.set(second, 2, 30)]);

    await cache.del();
    await cache.del(first, second);

    assert.deepEqual(await Promise.all([cache.get(first), cache.get(second)]), [
      null,
      null,
    ]);
  });
});
