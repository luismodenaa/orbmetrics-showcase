import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace, Prisma, SystemRole } from "@prisma/client";
import { McpConnectionContentionError } from "@orbmetrics/core/customer-mcp/interfaces/i-mcp-connection.repository";
import { McpAccessRepository } from "@orbmetrics/core/customer-mcp/repositories/mcp-access.repository";
import { McpAuditRepository } from "@orbmetrics/core/customer-mcp/repositories/mcp-audit.repository";
import { McpConnectionRepository } from "@orbmetrics/core/customer-mcp/repositories/mcp-connection.repository";
import { NOW } from "./fakes";

type Call = { method: string; args: unknown };

function prismaDouble(results: Record<string, unknown>) {
  const calls: Call[] = [];
  const handler = (model: string) =>
    new Proxy(
      {},
      {
        get: (_target, method: string) => async (args: unknown) => {
          calls.push({ method: `${model}.${method}`, args });
          const value = results[`${model}.${method}`];
          return typeof value === "function" ? (value as (input: unknown) => unknown)(args) : value;
        },
      },
    );
  const prisma = new Proxy(
    {},
    { get: (_target, model: string) => handler(model) },
  );
  return { prisma: prisma as never, calls };
}

const row = {
  id: "c1",
  publicId: "pub",
  ownerId: "o1",
  userId: "u1",
  name: "Cliente",
  expiresAt: NOW,
  revokedAt: null,
  lastUsedAt: null,
  createdAt: NOW,
  accounts: [{ marketplaceAccountId: "a1" }, { marketplaceAccountId: "a2" }],
  user: { name: "Ana" },
};

describe("McpConnectionRepository", () => {
  it("creates the connection with its account snapshot in one write and maps the record", async () => {
    const { prisma, calls } = prismaDouble({ "mcpConnection.create": row });
    const record = await new McpConnectionRepository(prisma).create({
      ownerId: "o1",
      userId: "u1",
      name: "Cliente",
      publicId: "pub",
      tokenHash: "hash",
      expiresAt: NOW,
      accountIds: ["a1", "a2"],
    });
    assert.deepEqual(record.accountIds, ["a1", "a2"]);
    assert.equal(record.userName, "Ana");
    const data = (calls[0].args as { data: Record<string, unknown> }).data;
    assert.equal(data.tokenHash, "hash");
    assert.deepEqual(data.accounts, { create: [{ marketplaceAccountId: "a1" }, { marketplaceAccountId: "a2" }] });
  });

  it("finds by hash and by owner scope, returning null when absent", async () => {
    const found = prismaDouble({ "mcpConnection.findUnique": row, "mcpConnection.findFirst": null });
    const repository = new McpConnectionRepository(found.prisma);
    assert.equal((await repository.findByTokenHash("hash"))?.id, "c1");
    assert.equal(await repository.findOwned("c1", "other"), null);
    assert.deepEqual((found.calls[1].args as { where: unknown }).where, { id: "c1", ownerId: "other" });
    const missing = prismaDouble({ "mcpConnection.findUnique": null, "mcpConnection.findFirst": row });
    assert.equal(await new McpConnectionRepository(missing.prisma).findByTokenHash("x"), null);
    assert.equal((await new McpConnectionRepository(missing.prisma).findOwned("c1", "o1"))?.id, "c1");
  });

  it("lists bounded results scoped to user+owner or to the owner", async () => {
    const { prisma, calls } = prismaDouble({ "mcpConnection.findMany": [row] });
    const repository = new McpConnectionRepository(prisma);
    assert.equal((await repository.listByUser("u1", "o1")).length, 1);
    assert.equal((await repository.listByOwner("o1")).length, 1);
    assert.deepEqual((calls[0].args as { where: unknown }).where, { userId: "u1", ownerId: "o1" });
    assert.deepEqual((calls[1].args as { where: unknown }).where, { ownerId: "o1" });
    assert.equal((calls[0].args as { take: number }).take, 100);
    assert.equal((calls[1].args as { take: number }).take, 200);
  });

  it("counts only active connections and revokes only active ones", async () => {
    const { prisma, calls } = prismaDouble({
      "mcpConnection.count": 3,
      "mcpConnection.updateMany": (args: { where: { revokedAt?: null } }) => ({
        count: args.where.revokedAt === null ? 1 : 0,
      }),
    });
    const repository = new McpConnectionRepository(prisma);
    assert.equal(await repository.countActiveByUser("u1", NOW), 3);
    assert.deepEqual((calls[0].args as { where: unknown }).where, {
      userId: "u1",
      revokedAt: null,
      expiresAt: { gt: NOW },
    });
    assert.equal(await repository.revoke("c1", "o1", "u1", NOW), true);
    assert.deepEqual((calls[1].args as { where: unknown }).where, { id: "c1", ownerId: "o1", revokedAt: null });
    assert.deepEqual((calls[1].args as { data: unknown }).data, { revokedAt: NOW, revokedByUserId: "u1" });
  });

  it("reports an already revoked connection as unchanged and throttles lastUsedAt", async () => {
    const { prisma, calls } = prismaDouble({ "mcpConnection.updateMany": { count: 0 } });
    const repository = new McpConnectionRepository(prisma);
    assert.equal(await repository.revoke("c1", "o1", "u1", NOW), false);
    const older = new Date(NOW.getTime() - 300_000);
    await repository.touchLastUsed("c1", NOW, older);
    assert.deepEqual(calls[1].args, {
      where: { id: "c1", OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: older } }] },
      data: { lastUsedAt: NOW },
    });
  });
});

describe("McpAccessRepository", () => {
  it("lê somente os campos de ativação e exige modo pago e planos v2 persistidos", async () => {
    for (const [configuration, expected] of [
      [null, false],
      [{ paidModeActivatedAt: new Date(), plansV2ActivatedAt: null }, false],
      [{ paidModeActivatedAt: new Date(), plansV2ActivatedAt: new Date() }, true],
    ] as const) {
      const { prisma, calls } = prismaDouble({ "billingConfiguration.findUnique": configuration });
      assert.equal(await new McpAccessRepository(prisma).findFreePlanAvailable(), expected);
      assert.deepEqual(calls[0].args, {
        where: { id: "orbmetrics" },
        select: { paidModeActivatedAt: true, plansV2ActivatedAt: true },
      });
    }
  });

  it("reads the subscription facts of the owner only", async () => {
    const facts = { plan: "PRO" };
    const { prisma, calls } = prismaDouble({ "userSubscription.findUnique": facts });
    assert.equal(await new McpAccessRepository(prisma).findSubscription("o1"), facts);
    assert.deepEqual((calls[0].args as { where: unknown }).where, { userId: "o1" });
  });

  it("maps identity with membership and role permissions, or null without a user", async () => {
    const user = {
      id: "u1",
      name: "Ana",
      timezone: "America/Sao_Paulo",
      role: SystemRole.USER,
      memberOf: { ownerId: "o1", isActive: true, deletedAt: null, role: { permissions: { a: 1 } } },
    };
    const { prisma } = prismaDouble({ "user.findUnique": user });
    assert.deepEqual(await new McpAccessRepository(prisma).findIdentity("u1"), {
      id: "u1",
      name: "Ana",
      timezone: "America/Sao_Paulo",
      systemRole: SystemRole.USER,
      membership: { ownerId: "o1", isActive: true, deletedAt: null, permissions: { a: 1 } },
    });
    const owner = prismaDouble({ "user.findUnique": { ...user, memberOf: null } });
    assert.equal((await new McpAccessRepository(owner.prisma).findIdentity("u1"))?.membership, null);
    const none = prismaDouble({ "user.findUnique": null });
    assert.equal(await new McpAccessRepository(none.prisma).findIdentity("x"), null);
  });

  it("lists only the owner's accounts without secrets and labels them", async () => {
    const rows = [
      { id: "a1", marketplace: Marketplace.MERCADO_LIVRE, sellerName: " Loja ", externalId: "9", isActive: true, lastSyncAt: NOW },
      { id: "a2", marketplace: Marketplace.SHOPEE, sellerName: null, externalId: "77", isActive: false, lastSyncAt: null },
    ];
    const { prisma, calls } = prismaDouble({ "marketplaceAccount.findMany": rows });
    const result = await new McpAccessRepository(prisma).findAccounts("o1", ["a1"]);
    assert.deepEqual(result.map((item) => item.label), ["Loja", "77"]);
    const args = calls[0].args as { where: unknown; select: Record<string, boolean> };
    assert.deepEqual(args.where, { userId: "o1", id: { in: ["a1"] } });
    assert.equal("accessToken" in args.select || "refreshToken" in args.select, false);
    await new McpAccessRepository(prisma).findAccounts("o1");
    assert.deepEqual((calls[1].args as { where: unknown }).where, { userId: "o1" });
  });
});

describe("McpAuditRepository", () => {
  it("persists the entry, lists expired ids oldest first and deletes by id", async () => {
    const { prisma, calls } = prismaDouble({
      "mcpAuditEvent.findMany": [{ id: "e1" }, { id: "e2" }],
      "mcpAuditEvent.deleteMany": { count: 2 },
    });
    const repository = new McpAuditRepository(prisma);
    const entry = {
      connectionId: "c1",
      ownerId: "o1",
      userId: "u1",
      tool: "list_accounts",
      outcome: "SUCCESS",
      errorCode: null,
      durationMs: 5,
      resultCount: 1,
      expiresAt: NOW,
    };
    await repository.record(entry);
    assert.deepEqual(calls[0].args, { data: entry });
    assert.deepEqual(await repository.findExpiredIds(NOW, 10), ["e1", "e2"]);
    assert.equal(await repository.deleteExpiredByIds(["e1", "e2"]), 2);
    assert.deepEqual((calls[2].args as { where: unknown }).where, { id: { in: ["e1", "e2"] } });
  });
});

/**
 * Minimal serializable-snapshot database: each transaction reads a snapshot taken at its start and,
 * at commit, fails with P2034 when it read the table and another transaction committed a write meanwhile.
 */
function serializableConnections(seed: number) {
  const rows: Array<Record<string, unknown>> = Array.from({ length: seed }, (_, index) => ({
    ...row,
    id: `seed-${index}`,
    userId: "u1",
    expiresAt: new Date(NOW.getTime() + 86_400_000),
  }));
  let version = 0;
  const attempts: number[] = [];
  const prisma = {
    $transaction: async (work: (tx: unknown) => Promise<unknown>, options: { isolationLevel?: string }) => {
      assert.equal(options.isolationLevel, "Serializable");
      attempts.push(1);
      const snapshot = [...rows];
      const started = version;
      const pending: Array<Record<string, unknown>> = [];
      let read = false;
      await new Promise((resolve) => setImmediate(resolve));
      const result = await work({
        mcpConnection: {
          count: async (args: { where: { userId: string } }) => {
            read = true;
            await new Promise((resolve) => setImmediate(resolve));
            return snapshot.filter((item) => item.userId === args.where.userId).length;
          },
          create: async (args: { data: Record<string, unknown> }) => {
            const created = { ...row, id: `new-${rows.length + pending.length}`, userId: args.data.userId, accounts: [{ marketplaceAccountId: "a1" }] };
            pending.push(created);
            return created;
          },
        },
      });
      if (read && version !== started) {
        throw new Prisma.PrismaClientKnownRequestError("serialization failure", { code: "P2034", clientVersion: "test" });
      }
      if (pending.length > 0) {
        rows.push(...pending);
        version += 1;
      }
      return result;
    },
  };
  return { prisma: prisma as never, rows, attempts };
}

const newConnection = (name: string) => ({
  ownerId: "o1",
  userId: "u1",
  name,
  publicId: `pub-${name}`,
  tokenHash: `hash-${name}`,
  expiresAt: new Date(NOW.getTime() + 86_400_000),
  accountIds: ["a1"],
});

describe("McpConnectionRepository.createWithinLimit", () => {
  it("never exceeds the limit when creations race: 3 concurrent creators with 8 active connections yield exactly 2", async () => {
    const db = serializableConnections(8);
    const repository = new McpConnectionRepository(db.prisma);
    const outcomes = await Promise.all(["a", "b", "c"].map((name) => repository.createWithinLimit(newConnection(name), NOW, 10)));
    assert.equal(outcomes.filter((outcome) => outcome !== null).length, 2);
    assert.equal(outcomes.filter((outcome) => outcome === null).length, 1);
    assert.equal(db.rows.length, 10);
    assert.ok(db.attempts.length > 3, "the conflicting transactions were retried");
  });

  it("stays at the limit under heavier contention and only reports typed outcomes", async () => {
    const db = serializableConnections(9);
    const repository = new McpConnectionRepository(db.prisma);
    const outcomes = await Promise.allSettled(
      Array.from({ length: 12 }, (_, index) => repository.createWithinLimit(newConnection(`n${index}`), NOW, 10)),
    );
    assert.ok(db.rows.length <= 10, "limit of 10 holds");
    assert.equal(db.rows.length, 10);
    for (const outcome of outcomes) {
      assert.ok(
        outcome.status === "fulfilled" || outcome.reason instanceof McpConnectionContentionError,
        "no raw P2034 escapes the repository",
      );
    }
    assert.equal(outcomes.filter((o) => o.status === "fulfilled" && o.value !== null).length, 1);
  });

  it("retries only serialization conflicts and propagates other failures immediately", async () => {
    let calls = 0;
    const failing = {
      $transaction: async () => {
        calls += 1;
        throw new Error("connection reset");
      },
    };
    await assert.rejects(new McpConnectionRepository(failing as never).createWithinLimit(newConnection("x"), NOW, 10), /connection reset/);
    assert.equal(calls, 1);
    let conflicts = 0;
    const alwaysConflict = {
      $transaction: async () => {
        conflicts += 1;
        throw new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "test" });
      },
    };
    await assert.rejects(
      new McpConnectionRepository(alwaysConflict as never).createWithinLimit(newConnection("y"), NOW, 10),
      McpConnectionContentionError,
    );
    assert.equal(conflicts, 5);
  });
});
