import * as assert from "node:assert/strict";
import { it } from "node:test";
import { SYNC_QUEUES } from "@orbmetrics/core/sync/sync-queue-names";
import { OperationalRedisRepository } from "@orbmetrics/core/operational-mcp/repositories/operational-redis.repository";
import { IOperationalRedisClient, OperationalRedisClientFactory, IOperationalRedisPipeline } from "@orbmetrics/core/operational-mcp/interfaces/i-operational-redis.client";

// Regressões de QA independentes para o ciclo de vida do cliente Redis (revisão seq539).
// Este arquivo não importa helpers de operational-redis.spec.ts, para não depender dos fakes que o Sênior altera.

const now = new Date("2026-11-06T12:00:00.000Z");
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

function emptyPipeline(): IOperationalRedisPipeline {
  const pipeline: IOperationalRedisPipeline = {
    llen() { return pipeline; },
    zcard() { return pipeline; },
    lrange() { return pipeline; },
    hget() { return pipeline; },
    async exec() { return [] as Array<[Error | null, unknown]>; },
  };
  return pipeline;
}

class QaClient implements IOperationalRedisClient {
  state = "wait";
  connects = 0;
  pings = 0;
  pipelines = 0;
  disconnects = 0;

  constructor(
    readonly label: string,
    private readonly events: string[],
    private readonly connectImpl: (client: QaClient) => Promise<void>,
  ) {}

  get status(): string { return this.state; }
  connect(): Promise<unknown> {
    this.connects++;
    return this.connectImpl(this);
  }
  async ping(): Promise<string> {
    this.pings++;
    this.events.push(`${this.label}:ping`);
    return "PONG";
  }
  pipeline(): IOperationalRedisPipeline {
    this.pipelines++;
    this.events.push(`${this.label}:pipeline`);
    return emptyPipeline();
  }
  disconnect(): void {
    this.disconnects++;
    this.events.push(`${this.label}:disconnect`);
    this.state = "end";
  }
  on(): this { return this; }
}

async function withRedisUrl(run: () => Promise<void>): Promise<void> {
  const previous = process.env.OPERATIONAL_MCP_REDIS_URL;
  process.env.OPERATIONAL_MCP_REDIS_URL = "redis://qa-user:qa-synthetic-password@127.0.0.1:6380/0";
  try {
    await run();
  } finally {
    if (previous === undefined) delete process.env.OPERATIONAL_MCP_REDIS_URL;
    else process.env.OPERATIONAL_MCP_REDIS_URL = previous;
  }
}

it("QA: close during a shared pending connect makes both waiting calls unavailable without ping or pipeline on the late client", async () => {
  await withRedisUrl(async () => {
    const events: string[] = [];
    const clients: QaClient[] = [];
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const factory: OperationalRedisClientFactory = () => {
      const client = new QaClient(`c${clients.length}`, events, async self => {
        await gate;
        self.state = "ready";
      });
      clients.push(client);
      return client;
    };
    const repository = new OperationalRedisRepository(undefined, factory);
    const first = repository.ping(now);
    const second = repository.queueStates(SYNC_QUEUES.ORDERS_RECENT_RECONCILE, now);
    await tick();
    assert.equal(clients.length, 1, "both calls share one client");
    assert.equal(clients[0].connects, 1, "both calls share one connect");

    repository.onModuleDestroy();
    release();
    const results = await Promise.all([first, second]);

    assert.deepEqual(results.map(result => result.status), ["unavailable", "unavailable"]);
    assert.equal(clients[0].pings, 0, "no PING after close, even if connect resolved late as ready");
    assert.equal(clients[0].pipelines, 0, "no pipeline after close, even if connect resolved late as ready");
  });
});

it("QA: close during a pending connect closes the late-resolved client (no orphan connection)", async () => {
  await withRedisUrl(async () => {
    const events: string[] = [];
    const clients: QaClient[] = [];
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const factory: OperationalRedisClientFactory = () => {
      const client = new QaClient(`c${clients.length}`, events, async self => {
        await gate;
        self.state = "ready";
        events.push(`${self.label}:connect-resolved`);
      });
      clients.push(client);
      return client;
    };
    const repository = new OperationalRedisRepository(undefined, factory);
    const pending = repository.ping(now);
    await tick();
    repository.onModuleDestroy();
    release();
    await pending;
    await tick();

    const resolvedAt = events.indexOf("c0:connect-resolved");
    assert.notEqual(resolvedAt, -1, "the late connect did resolve in this scenario");
    assert.ok(events.lastIndexOf("c0:disconnect") > resolvedAt, "client that resolves after close must be disconnected after its connect completes");
  });
});

it("QA: a connect that completes after timeout does not disconnect the replacement client, which keeps serving reads", async () => {
  await withRedisUrl(async () => {
    const events: string[] = [];
    const clients: QaClient[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });
    const factory: OperationalRedisClientFactory = () => {
      const index = clients.length;
      const client = new QaClient(`c${index}`, events, async self => {
        if (index === 0) await firstGate;
        self.state = "ready";
      });
      clients.push(client);
      return client;
    };
    const repository = new OperationalRedisRepository(undefined, factory);

    assert.equal((await repository.ping(now)).status, "unavailable", "hung connect times out");
    assert.equal(clients[0].disconnects, 1, "timed-out client is closed");
    assert.equal((await repository.ping(now)).status, "healthy", "next call creates and uses a replacement client");
    assert.equal(clients.length, 2);

    releaseFirst();
    await tick();
    assert.equal(clients[1].disconnects, 0, "late completion of the superseded client must not close the replacement");
    assert.equal((await repository.ping(now)).status, "healthy");
    assert.equal(clients[1].pings, 2, "replacement answers every call");
    assert.equal(clients[0].pings, 0, "superseded client is never used for commands");
    assert.equal(clients.length, 2, "no extra client is created by the late completion");
    repository.onModuleDestroy();
    assert.equal(clients[1].disconnects, 1, "close still closes the replacement exactly once");
  });
});

it("QA: after close, healthy ping and queue reads issue zero commands and create no new client", async () => {
  await withRedisUrl(async () => {
    const events: string[] = [];
    const clients: QaClient[] = [];
    const factory: OperationalRedisClientFactory = () => {
      const client = new QaClient(`c${clients.length}`, events, async self => { self.state = "ready"; });
      clients.push(client);
      return client;
    };
    const repository = new OperationalRedisRepository(undefined, factory);
    assert.equal((await repository.ping(now)).status, "healthy");
    repository.onModuleDestroy();
    repository.onModuleDestroy();

    assert.equal((await repository.ping(now)).status, "unavailable");
    assert.equal((await repository.queueStates(undefined, now)).status, "unavailable");
    assert.equal(clients.length, 1, "no client is created after close");
    assert.equal(clients[0].pings, 1, "only the pre-close PING was sent");
    assert.equal(clients[0].pipelines, 0, "no pipeline was built");
    assert.equal(clients[0].disconnects, 1, "close is idempotent");
  });
});

it("QA: a client that was never connected is not left open when the module closes", async () => {
  await withRedisUrl(async () => {
    const events: string[] = [];
    const clients: QaClient[] = [];
    const factory: OperationalRedisClientFactory = () => {
      const client = new QaClient(`c${clients.length}`, events, async self => { self.state = "ready"; });
      clients.push(client);
      return client;
    };
    const repository = new OperationalRedisRepository(undefined, factory);
    repository.onModuleDestroy();
    assert.equal(clients.length, 0, "no client is created by construction or close alone");
    assert.equal((await repository.ping(now)).status, "unavailable");
    assert.equal(clients.length, 0, "a call after close creates no client");
  });
});
