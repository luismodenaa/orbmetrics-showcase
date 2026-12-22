import * as assert from "node:assert/strict";
import { it } from "node:test";
import { SYNC_QUEUES } from "@orbmetrics/core/sync/sync-queue-names";
import { OPERATIONAL_REDIS_OPTIONS, OperationalRedisRepository } from "@orbmetrics/core/operational-mcp/repositories/operational-redis.repository";
import { IOperationalRedisClient, OperationalRedisClientFactory, IOperationalRedisPipeline } from "@orbmetrics/core/operational-mcp/interfaces/i-operational-redis.client";

const now = new Date("2026-11-06T12:00:00.000Z");
type Command = { name: string; args: unknown[] };
type FakeReply = unknown[] | Array<[Error | null, unknown]>;

class FakePipeline implements IOperationalRedisPipeline {
  constructor(private readonly commands: Command[], private readonly reply: (commands: Command[]) => FakeReply) {}
  llen(key: string): this { this.commands.push({ name: "llen", args: [key] }); return this; }
  zcard(key: string): this { this.commands.push({ name: "zcard", args: [key] }); return this; }
  lrange(key: string, start: number, stop: number): this { this.commands.push({ name: "lrange", args: [key, start, stop] }); return this; }
  hget(key: string, field: string): this { this.commands.push({ name: "hget", args: [key, field] }); return this; }
  async exec(): Promise<Array<[Error | null, unknown]>> {
    const values = this.reply(this.commands);
    if (values.length > 0 && Array.isArray(values[0]) && values[0].length === 2 && (values[0][0] === null || values[0][0] instanceof Error)) {
      return values as Array<[Error | null, unknown]>;
    }
    return values.map(value => [null, value] as [Error | null, unknown]);
  }
}

class FakeRedis implements IOperationalRedisClient {
  commands: Command[] = [];
  disconnects = 0;
  pings = 0;
  pipelineCalls = 0;
  constructor(private readonly reply?: (commands: Command[], call: number) => FakeReply) {}
  ping = async () => { this.pings++; return "PONG"; };
  pipeline(): IOperationalRedisPipeline {
    this.pipelineCalls++;
    const call = this.pipelineCalls;
    return new FakePipeline(this.commands, commands => this.reply ? this.reply(commands, call) : []);
  }
  disconnect(): void { this.disconnects++; }
}

it("uses only allowlisted read commands and keys; reports current queue counts and oldest waiting age", async () => {
  const queue = SYNC_QUEUES.ORDERS_RECENT_RECONCILE;
  const redis = new FakeRedis((commands, call) => call === 1
    ? [2, 1, 3, 4, 5, 0, ["job-wait"], ["job-paused"]]
    : [String(now.getTime() - 2_000), String(now.getTime() - 1_000)]);
  const repository = new OperationalRedisRepository(redis);
  const result = await repository.queueStates(queue, now);
  assert.equal(result.status, "unknown");
  assert.deepEqual(result.data, {
    queues: [{ queueName: queue, waiting: 3, prioritized: 0, active: 3, delayed: 4, failed: 5, oldestWaitingAt: new Date(now.getTime() - 2_000).toISOString(), oldestWaitingAgeMs: 2_000 }],
    truncated: false,
    backlogTrend: { status: "unavailable", reason: "NO_HISTORY" },
  });
  assert.deepEqual(redis.commands.slice(0, 8).map(command => command.name), ["llen", "llen", "llen", "zcard", "zcard", "zcard", "lrange", "lrange"]);
  assert.deepEqual(redis.commands.slice(8).map(command => command.name), ["hget", "hget"]);
  assert.deepEqual(redis.commands[0].args, [`bull:${queue}:wait`]);
  assert.deepEqual(redis.commands[1].args, [`bull:${queue}:paused`]);
  assert.deepEqual(redis.commands[3].args, [`bull:${queue}:delayed`]);
  assert.deepEqual(redis.commands[4].args, [`bull:${queue}:failed`]);
  assert.deepEqual(redis.commands[5].args, [`bull:${queue}:prioritized`]);
  assert.deepEqual(redis.commands[6].args, [`bull:${queue}:wait`, -1, -1]);
  assert.deepEqual(redis.commands[8].args, [`bull:${queue}:job-wait`, "timestamp"]);
  assert.deepEqual(redis.commands[9].args, [`bull:${queue}:job-paused`, "timestamp"]);
  for (const command of redis.commands) assert.ok(["llen", "zcard", "lrange", "hget"].includes(command.name));
  assert.equal(JSON.stringify(result).includes("job-wait"), false);
  assert.equal(JSON.stringify(result).includes("timestamp"), false);
});

it("rejects forged queue names before any command and does not inspect arbitrary keys", async () => {
  const redis = new FakeRedis(() => []);
  const repository = new OperationalRedisRepository(redis);
  await assert.rejects(repository.queueStates("marketplace.secret;KEYS *", now));
  await assert.rejects(repository.queueStates("__proto__", now));
  assert.equal(redis.commands.length, 0);
  assert.equal(redis.pipelineCalls, 0);
});

it("returns unavailable without creating a client when no private Redis URL is configured", async () => {
  const previous = process.env.OPERATIONAL_MCP_REDIS_URL;
  delete process.env.OPERATIONAL_MCP_REDIS_URL;
  try {
    const repository = new OperationalRedisRepository();
    assert.deepEqual(await repository.ping(now), { observedAt: now.toISOString(), source: "Redis", status: "unavailable", facts: [], hypotheses: [], nextSteps: [], data: { reason: "REDIS_NOT_CONFIGURED" } });
    assert.deepEqual(await repository.queueStates(undefined, now), { observedAt: now.toISOString(), source: "Redis", status: "unavailable", facts: [], hypotheses: [], nextSteps: [], data: { reason: "REDIS_NOT_CONFIGURED" } });
  } finally {
    if (previous === undefined) delete process.env.OPERATIONAL_MCP_REDIS_URL;
    else process.env.OPERATIONAL_MCP_REDIS_URL = previous;
  }
});

it("refuses a nonzero Redis database URL rather than requiring SELECT permission", async () => {
  const previous = process.env.OPERATIONAL_MCP_REDIS_URL;
  process.env.OPERATIONAL_MCP_REDIS_URL = "redis://synthetic-user:synthetic-password@127.0.0.1:6380/2";
  try {
    const repository = new OperationalRedisRepository();
    const result = await repository.ping(now);
    assert.equal(result.status, "unavailable");
    assert.equal(JSON.stringify(result).includes("synthetic"), false);
  } finally {
    if (previous === undefined) delete process.env.OPERATIONAL_MCP_REDIS_URL;
    else process.env.OPERATIONAL_MCP_REDIS_URL = previous;
  }
});

it("sanitizes Redis timeouts, missing/future timestamps and always closes only its own client", async () => {
  const previous = process.env.OPERATIONAL_MCP_REDIS_URL;
  delete process.env.OPERATIONAL_MCP_REDIS_URL;
  try {
    const down = new FakeRedis(() => { throw new Error("Command timed out: redis://user:secret@host TOKEN private"); });
    const repository = new OperationalRedisRepository(down);
    const result = await repository.queueStates(SYNC_QUEUES.ITEMS_RECONCILE, now);
    assert.equal(result.status, "unavailable");
    assert.equal(JSON.stringify(result).includes("secret"), false);
    assert.equal(JSON.stringify(result).includes("host"), false);
    repository.onModuleDestroy();
    assert.equal(down.disconnects, 1);
    repository.onModuleDestroy();
    assert.equal(down.disconnects, 1, "client closes exactly once");

    const queue = SYNC_QUEUES.ITEMS_RECONCILE;
    const odd = new FakeRedis((_, call) => call === 1 ? [1, 0, 0, 0, 0, 0, ["job"], []] : [String(now.getTime() + 1)]);
    const unknownAge = await new OperationalRedisRepository(odd).queueStates(queue, now);
    assert.equal((unknownAge.data as any).queues[0].oldestWaitingAt, null);
    assert.equal((unknownAge.data as any).queues[0].oldestWaitingAgeMs, null);

    const missing = new FakeRedis((_, call) => call === 1 ? [1, 0, 0, 0, 0, 0, ["job"], []] : [null]);
    const missingAge = await new OperationalRedisRepository(missing).queueStates(queue, now);
    assert.equal((missingAge.data as any).queues[0].oldestWaitingAgeMs, null);
  } finally {
    if (previous === undefined) delete process.env.OPERATIONAL_MCP_REDIS_URL;
    else process.env.OPERATIONAL_MCP_REDIS_URL = previous;
  }
});

it("treats a command-level pipeline error as an all-or-unavailable snapshot", async () => {
  const redis = new FakeRedis(commands => commands.map((_, index) => index === 0 ? [new Error("TOKEN raw-password"), null] : [null, 0]));
  const result = await new OperationalRedisRepository(redis).queueStates(SYNC_QUEUES.ORDERS_RECENT_RECONCILE, now);
  assert.equal(result.status, "unavailable");
  assert.equal(JSON.stringify(result).includes("raw-password"), false);
  assert.equal((result.data as any).reason, "REDIS_UNAVAILABLE");
});

it("rejects malformed counts and unbounded list replies before building queue output", async () => {
  const wrongCount = new FakeRedis(() => ["999999999999999999999", 0, 0, 0, 0, 0, [], []]);
  const first = await new OperationalRedisRepository(wrongCount).queueStates(SYNC_QUEUES.ITEMS_RECONCILE, now);
  assert.equal(first.status, "unavailable");
  const oversizedList = new FakeRedis(() => [2, 0, 0, 0, 0, 0, ["job-a", "job-b"], []]);
  const second = await new OperationalRedisRepository(oversizedList).queueStates(SYNC_QUEUES.ITEMS_RECONCILE, now);
  assert.equal(second.status, "unavailable");
});

it("pings only Redis and bounds all client retry/connection behavior", async () => {
  const redis = new FakeRedis(() => []);
  const repository = new OperationalRedisRepository(redis);
  assert.equal((await repository.ping(now)).status, "healthy");
  assert.equal(redis.pings, 1);
  assert.deepEqual(redis.commands, []);
  assert.equal(OPERATIONAL_REDIS_OPTIONS.lazyConnect, true);
  assert.equal(OPERATIONAL_REDIS_OPTIONS.enableReadyCheck, false);
  assert.equal(OPERATIONAL_REDIS_OPTIONS.maxRetriesPerRequest, 0);
  assert.equal(OPERATIONAL_REDIS_OPTIONS.commandTimeout, 500);
  assert.equal(OPERATIONAL_REDIS_OPTIONS.connectTimeout, 500);
  assert.equal(OPERATIONAL_REDIS_OPTIONS.retryStrategy?.(1), null, "automatic retries stay disabled; a later operation recreates a failed client");
  assert.equal(OPERATIONAL_REDIS_OPTIONS.enableOfflineQueue, false);
  assert.equal(OPERATIONAL_REDIS_OPTIONS.autoResendUnfulfilledCommands, false);
  assert.equal(OPERATIONAL_REDIS_OPTIONS.autoResubscribe, false);
  assert.equal(OPERATIONAL_REDIS_OPTIONS.enableAutoPipelining, false);
  assert.equal(OPERATIONAL_REDIS_OPTIONS.disableClientInfo, true);
});

it("caps the queue inventory at 50 and does not derive backlog from SQL history", async () => {
  const redis = new FakeRedis(commands => commands.map(command => command.name === "lrange" ? [] : 0));
  const repository = new OperationalRedisRepository(redis);
  const result = await repository.queueStates(undefined, now);
  const queues = (result.data as any).queues;
  assert.ok(queues.length <= 50);
  assert.equal(queues.length, 30);
  assert.equal(queues.length, Object.values(SYNC_QUEUES).length);
  assert.equal((result.data as any).truncated, false);
  assert.deepEqual((result.data as any).backlogTrend, { status: "unavailable", reason: "NO_HISTORY" });
  assert.equal(redis.commands.length, Object.values(SYNC_QUEUES).length * 8, "empty queues issue no HGET commands");
});

it("counts prioritized jobs as waiting but leaves oldest age unknown when priority jobs exist", async () => {
  const queue = SYNC_QUEUES.ORDERS_RECENT_RECONCILE;
  const onlyPrioritized = new FakeRedis((_, call) => call === 1 ? [0, 0, 0, 0, 0, 4, [], []] : []);
  const prioritizedResult = await new OperationalRedisRepository(onlyPrioritized).queueStates(queue, now);
  assert.deepEqual((prioritizedResult.data as any).queues[0], {
    queueName: queue, waiting: 4, prioritized: 4, active: 0, delayed: 0, failed: 0,
    oldestWaitingAt: null, oldestWaitingAgeMs: null,
  });
  assert.equal(onlyPrioritized.commands.some(command => command.name === "hget"), false, "priority score is never interpreted as an enqueue timestamp");
  assert.equal(JSON.stringify(prioritizedResult).includes("bull:"), false);

  const mixed = new FakeRedis((_, call) => call === 1
    ? [1, 1, 0, 0, 0, 2, ["wait-id"], ["paused-id"]]
    : [String(now.getTime() - 10_000), String(now.getTime() - 20_000)]);
  const mixedResult = await new OperationalRedisRepository(mixed).queueStates(queue, now);
  assert.equal((mixedResult.data as any).queues[0].waiting, 4, "wait + paused + prioritized");
  assert.equal((mixedResult.data as any).queues[0].prioritized, 2);
  assert.equal((mixedResult.data as any).queues[0].oldestWaitingAt, null, "prioritized jobs have no safely comparable timestamp");
  assert.deepEqual(mixed.commands[5].args, [`bull:${queue}:prioritized`]);
});

it("recreates a failed owned connection on a later call and coalesces concurrent connects", async () => {
  const previous = process.env.OPERATIONAL_MCP_REDIS_URL;
  process.env.OPERATIONAL_MCP_REDIS_URL = "redis://synthetic-user:synthetic-password@127.0.0.1:6380/0";
  try {
    const clients: Array<IOperationalRedisClient & { state: string; disconnects: number; connectCalls: number }> = [];
    let first = true;
    let releaseConnect!: () => void;
    const connectGate = new Promise<void>(resolve => { releaseConnect = resolve; });
    const factory: OperationalRedisClientFactory = () => {
      const client = {
        state: "wait",
        disconnects: 0,
        connectCalls: 0,
        get status() { return this.state; },
        async connect() {
          this.connectCalls++;
          if (first) {
            first = false;
            throw new Error("synthetic unavailable");
          }
          this.state = "connect";
          await connectGate;
          this.state = "ready";
        },
        async ping() { return "PONG"; },
        pipeline() { return new FakePipeline([], () => []); },
        disconnect() { this.disconnects++; this.state = "end"; },
        on() { return this; },
      };
      clients.push(client);
      return client;
    };
    const repository = new OperationalRedisRepository(undefined, factory);
    assert.equal((await repository.ping(now)).status, "unavailable");
    assert.equal(clients[0].disconnects, 1, "failed client is closed and discarded");

    const a = repository.ping(now);
    const b = repository.ping(now);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(clients.length, 2, "concurrent calls share a single replacement client");
    assert.equal(clients[1].connectCalls, 1, "concurrent calls share the in-flight connect promise");
    releaseConnect();
    assert.deepEqual((await Promise.all([a, b])).map(result => result.status), ["healthy", "healthy"]);

    clients[1].state = "end";
    assert.equal((await repository.ping(now)).status, "healthy", "a later call replaces an externally disconnected client");
    assert.equal(clients.length, 3);
    repository.onModuleDestroy();
    repository.onModuleDestroy();
    assert.equal(clients[2].disconnects, 1, "close is idempotent for the currently owned client");
    assert.equal(clients[1].disconnects, 1, "superseded client was closed once");
  } finally {
    if (previous === undefined) delete process.env.OPERATIONAL_MCP_REDIS_URL;
    else process.env.OPERATIONAL_MCP_REDIS_URL = previous;
  }
});

it("bounds a hung connect to 500ms and allows one later recovery attempt", async () => {
  const previous = process.env.OPERATIONAL_MCP_REDIS_URL;
  process.env.OPERATIONAL_MCP_REDIS_URL = "redis://synthetic-user:synthetic-password@127.0.0.1:6380/0";
  try {
    const clients: Array<IOperationalRedisClient & { state: string; disconnects: number }> = [];
    const factory: OperationalRedisClientFactory = () => {
      const index = clients.length;
      const client = {
        state: "wait",
        disconnects: 0,
        get status() { return this.state; },
        async connect() {
          if (index === 0) await new Promise<void>(() => undefined);
          this.state = "ready";
        },
        async ping() { return "PONG"; },
        pipeline() { return new FakePipeline([], () => []); },
        disconnect() { this.disconnects++; this.state = "end"; },
        on() { return this; },
      };
      clients.push(client);
      return client;
    };
    const repository = new OperationalRedisRepository(undefined, factory);
    const startedAt = Date.now();
    assert.equal((await repository.ping(now)).status, "unavailable");
    assert.ok(Date.now() - startedAt >= 450 && Date.now() - startedAt < 900, "connection attempt is bounded near 500ms");
    assert.equal(clients[0].disconnects, 1);
    assert.equal((await repository.ping(now)).status, "healthy");
    assert.equal(clients.length, 2, "recovery creates one fresh client only on the later call");
    repository.onModuleDestroy();
  } finally {
    if (previous === undefined) delete process.env.OPERATIONAL_MCP_REDIS_URL;
    else process.env.OPERATIONAL_MCP_REDIS_URL = previous;
  }
});

type ControlledClient = IOperationalRedisClient & { state: string; disconnects: number; commands: number; settle: () => void };
function controlledFactory(clients: ControlledClient[], hangFirstOnly = false): OperationalRedisClientFactory {
  return () => {
    const index = clients.length;
    let settle!: () => void;
    const gate = new Promise<void>(resolve => { settle = resolve; });
    const client: ControlledClient = {
      state: "wait", disconnects: 0, commands: 0, settle: () => settle(),
      get status() { return this.state; },
      async connect() {
        if (hangFirstOnly && index > 0) { this.state = "ready"; return; }
        this.state = "connect";
        await gate;
        this.state = "ready"; // a late connect completes even though the client was already disconnected
      },
      async ping() { this.commands++; return "PONG"; },
      pipeline() { this.commands++; return new FakePipeline([], () => []); },
      disconnect() { this.disconnects++; this.state = "end"; },
      on() { return this; },
    };
    clients.push(client);
    return client;
  };
}
async function withRedisUrl(run: () => Promise<void>) {
  const previous = process.env.OPERATIONAL_MCP_REDIS_URL;
  process.env.OPERATIONAL_MCP_REDIS_URL = "redis://synthetic-user:synthetic-password@127.0.0.1:6380/0";
  try { await run(); } finally {
    if (previous === undefined) delete process.env.OPERATIONAL_MCP_REDIS_URL;
    else process.env.OPERATIONAL_MCP_REDIS_URL = previous;
  }
}

it("close during a pending connect: late completion sends no commands and the late client is disconnected", () => withRedisUrl(async () => {
  const clients: ControlledClient[] = [];
  const repository = new OperationalRedisRepository(undefined, controlledFactory(clients));
  const a = repository.ping(now);
  const b = repository.queueStates(undefined, now);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(clients.length, 1, "concurrent calls share one client");
  repository.onModuleDestroy();
  clients[0].settle();
  const results = await Promise.all([a, b]);
  assert.deepEqual(results.map(result => result.status), ["unavailable", "unavailable"]);
  assert.equal(clients[0].commands, 0, "no ping or pipeline on the closed client");
  assert.equal(clients[0].disconnects, 2, "closed on shutdown and again when the late connect settles");
  assert.equal(clients[0].state, "end");
  repository.onModuleDestroy();
  assert.equal(clients[0].disconnects, 2, "close stays idempotent");
  assert.equal((await repository.ping(now)).status, "unavailable");
  assert.equal(clients.length, 1, "no reconnect after close");
}));

it("a connect that resolves after timeout is disconnected without touching the replacement client", () => withRedisUrl(async () => {
  const clients: ControlledClient[] = [];
  const repository = new OperationalRedisRepository(undefined, controlledFactory(clients, true));
  assert.equal((await repository.ping(now)).status, "unavailable", "first attempt times out at 500ms");
  assert.equal(clients[0].disconnects, 1);
  assert.equal((await repository.ping(now)).status, "healthy", "later call uses a fresh client");
  assert.equal(clients.length, 2);
  const replacementDisconnects = clients[1].disconnects;
  clients[0].settle();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(clients[0].disconnects, 2, "late old client is disconnected again");
  assert.equal(clients[0].commands, 0, "old client never receives commands");
  assert.equal(clients[1].disconnects, replacementDisconnects, "replacement is untouched");
  assert.equal((await repository.ping(now)).status, "healthy");
  assert.equal(clients.length, 2, "no automatic reconnect");
  repository.onModuleDestroy();
  assert.equal(clients[1].disconnects, 1);
}));
