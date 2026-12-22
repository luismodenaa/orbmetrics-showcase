import {
  Injectable,
  OnApplicationShutdown,
  OnModuleInit,
  Logger,
} from "@nestjs/common";
import Redis from "ioredis";

@Injectable()
export class CacheService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(CacheService.name);
  private client: Redis;

  onModuleInit() {
    const url = process.env.REDIS_URL ?? "redis://localhost:6380";
    this.client = new Redis(url, {
      maxRetriesPerRequest: 3,
      lazyConnect: false,
    });

    this.client.on("connect", () => this.logger.log("Redis conectado"));
    this.client.on("error", (err) =>
      this.logger.error("Redis erro", err.message),
    );
  }

  async onApplicationShutdown() {
    await this.client.quit();
  }

  /** Retorna o valor ou null se não existir / expirado */
  async get<T>(key: string): Promise<T | null> {
    const value = await this.client.get(key);
    if (!value) return null;
    try {
      return JSON.parse(value) as T;
    } catch {
      return value as unknown as T;
    }
  }

  /** Salva com TTL em segundos */
  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    await this.client.set(key, JSON.stringify(value), "EX", ttlSeconds);
  }

  /** Salva sem expiração para estados monotônicos de coordenação. */
  async setPersistent(key: string, value: unknown): Promise<void> {
    await this.client.set(key, JSON.stringify(value));
  }

  /** Salva string bruta somente se a chave ainda não existir */
  async setIfAbsentRaw(
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    const result = await this.client.set(key, value, "EX", ttlSeconds, "NX");
    return result === "OK";
  }

  /** Remove a chave apenas se o valor atual for igual ao esperado */
  async deleteIfMatchesRaw(key: string, expectedValue: string): Promise<boolean> {
    const result = await this.client.eval(
      `
        if redis.call("get", KEYS[1]) == ARGV[1] then
          return redis.call("del", KEYS[1])
        end
        return 0
      `,
      1,
      key,
      expectedValue,
    );
    return Number(result) === 1;
  }

  /** Renova o TTL apenas se o caller ainda for o dono da chave. */
  async expireIfMatchesRaw(
    key: string,
    expectedValue: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    const result = await this.client.eval(
      `
        if redis.call("get", KEYS[1]) == ARGV[1] then
          return redis.call("expire", KEYS[1], ARGV[2])
        end
        return 0
      `,
      1,
      key,
      expectedValue,
      ttlSeconds,
    );
    return Number(result) === 1;
  }

  /** Remove uma ou mais chaves */
  async del(...keys: string[]): Promise<void> {
    if (keys.length > 0) await this.client.del(...keys);
  }

  /** Remove todas as chaves que correspondem ao padrão (use com cuidado) */
  async delPattern(pattern: string): Promise<void> {
    const keys = await this.client.keys(pattern);
    if (keys.length > 0) await this.client.del(...keys);
  }

  /** Lista chaves por padrão usando SCAN para evitar bloquear Redis. */
  async scanKeys(pattern: string, count = 100): Promise<string[]> {
    const keys: string[] = [];
    let cursor = "0";

    do {
      const [nextCursor, batch] = await this.client.scan(
        cursor,
        "MATCH",
        pattern,
        "COUNT",
        count,
      );
      cursor = nextCursor;
      keys.push(...batch);
    } while (cursor !== "0");

    return keys;
  }

  /** Increments a counter, returns new value */
  async incr(key: string, ttlSeconds?: number): Promise<number> {
    const val = await this.client.incr(key);
    if (ttlSeconds && val === 1) {
      await this.client.expire(key, ttlSeconds);
    }
    return val;
  }

  /**
   * Reserva atomicamente o próximo instante disponível de uma cadência
   * distribuída e retorna quanto o caller deve aguardar.
   *
   * Diferente de INCR por janela, cada caller recebe um slot futuro único já na
   * primeira tentativa. Isso evita que todos os concorrentes acordem juntos e
   * disputem novamente a mesma janela.
   */
  async reserveRateLimitSlot(key: string, intervalMs: number): Promise<number> {
    const result = await this.client.eval(
      `
        local redisTime = redis.call("TIME")
        local nowMs = (tonumber(redisTime[1]) * 1000) + math.floor(tonumber(redisTime[2]) / 1000)
        local nextMs = tonumber(redis.call("GET", KEYS[1])) or nowMs

        if nextMs < nowMs then
          nextMs = nowMs
        end

        local waitMs = nextMs - nowMs
        local reservedUntilMs = nextMs + tonumber(ARGV[1])
        local ttlMs = math.max(tonumber(ARGV[1]) * 2, waitMs + tonumber(ARGV[1]) + 1000)

        redis.call("SET", KEYS[1], reservedUntilMs, "PX", ttlMs)
        return waitMs
      `,
      1,
      key,
      intervalMs,
    );

    return Math.max(0, Number(result));
  }

  async publish(channel: string, value: unknown): Promise<number> {
    return this.client.publish(channel, JSON.stringify(value));
  }
}
