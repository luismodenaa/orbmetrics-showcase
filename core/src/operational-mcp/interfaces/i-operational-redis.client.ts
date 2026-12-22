import type { RedisOptions } from "ioredis";

export const OPERATIONAL_REDIS_CLIENT = Symbol("OPERATIONAL_REDIS_CLIENT");

export const OPERATIONAL_REDIS_CLIENT_FACTORY = Symbol("OPERATIONAL_REDIS_CLIENT_FACTORY");
export type OperationalRedisClientFactory = (
  url: string,
  options: RedisOptions,
) => IOperationalRedisClient;

export interface IOperationalRedisPipeline {
  llen(key: string): this;
  zcard(key: string): this;
  lrange(key: string, start: number, stop: number): this;
  hget(key: string, field: string): this;
  exec(): Promise<Array<[Error | null, unknown]> | null>;
}

export interface IOperationalRedisClient {
  readonly status?: string;
  connect?(): Promise<unknown>;
  ping(): Promise<string>;
  pipeline(): IOperationalRedisPipeline;
  disconnect(): void;
  on?(event: "error", listener: (error: Error) => void): this;
}
