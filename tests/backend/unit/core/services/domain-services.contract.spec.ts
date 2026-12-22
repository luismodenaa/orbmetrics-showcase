import * as assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { Marketplace } from "@prisma/client";
import { CompanyService } from "@orbmetrics/core/marketplace-accounts/company.service";
import { PresenceService } from "@orbmetrics/core/presence/presence.service";
import { RevenueAwardsService } from "@orbmetrics/core/snapshots/revenue-awards.service";

function statusOf(error: unknown): number | undefined {
  return (error as { getStatus?: () => number }).getStatus?.();
}

function company(id: string, name = "Empresa") {
  return {
    id,
    userId: "user-1",
    name,
    normalizedName: name.toLowerCase(),
    createdAt: new Date("2026-08-01T00:00:00.000Z"),
    updatedAt: new Date("2026-08-01T00:00:00.000Z"),
  };
}

function companyHarness(overrides: Record<string, (...args: any[]) => unknown> = {}) {
  const cachePatterns: string[] = [];
  const defaults: Record<string, (...args: any[]) => unknown> = {
    findAllByUserId: () => [company("company-1"), company("company-2")],
    findByIdForUser: (_userId: string, id: string) => company(id),
    findByNormalizedName: () => null,
    create: (_userId: string, name: string) => company("company-new", name),
    updateName: (id: string, name: string) => company(id, name),
    countAccounts: () => 0,
    delete: () => undefined,
    assignAccount: () => true,
    findFirstByUserId: () => company("company-1"),
  };
  const repository = new Proxy({ ...defaults, ...overrides }, {
    get(source, property: string) {
      return (...args: unknown[]) => Promise.resolve(source[property](...args));
    },
  });
  const service = new CompanyService(repository as never, {
    delPattern: async (pattern: string) => cachePatterns.push(pattern),
  } as never);
  return { service, cachePatterns };
}

describe("CompanyService", () => {
  it("lista, cria e renomeia normalizando nome e invalidando escopos", async () => {
    const harness = companyHarness();
    assert.equal((await harness.service.list("user-1")).length, 2);
    assert.equal((await harness.service.create("user-1", "  Minha   Loja ")).name, "Minha Loja");
    assert.equal(
      (await harness.service.rename("user-1", "company-1", " Loja Nova ")).name,
      "Loja Nova",
    );
    assert.equal(harness.cachePatterns.length, 6);
    assert.equal(harness.cachePatterns.includes("ads:user-1:*"), true);
  });

  it("protege nome vazio, longo e duplicado", async () => {
    const harness = companyHarness({
      findByNormalizedName: () => company("company-other"),
    });
    await assert.rejects(harness.service.create("user-1", "  "), (error) => statusOf(error) === 400);
    await assert.rejects(harness.service.create("user-1", "x".repeat(81)), (error) => statusOf(error) === 400);
    await assert.rejects(harness.service.create("user-1", "Duplicada"), (error) => statusOf(error) === 409);
    await assert.rejects(
      harness.service.rename("user-1", "company-1", "Duplicada"),
      (error) => statusOf(error) === 409,
    );
  });

  it("traduz corrida de unique constraint em conflito", async () => {
    const duplicate = Object.assign(new Error("duplicate"), { code: "P2002" });
    const create = companyHarness({ create: () => { throw duplicate; } });
    await assert.rejects(create.service.create("user-1", "Nova"), (error) => statusOf(error) === 409);
    const rename = companyHarness({ updateName: () => { throw duplicate; } });
    await assert.rejects(rename.service.rename("user-1", "company-1", "Nova"), (error) => statusOf(error) === 409);
  });

  it("impede excluir empresa com contas ou a última empresa", async () => {
    const withAccounts = companyHarness({ countAccounts: () => 1 });
    await assert.rejects(withAccounts.service.delete("user-1", "company-1"), (error) => statusOf(error) === 400);
    const last = companyHarness({ findAllByUserId: () => [company("company-1")] });
    await assert.rejects(last.service.delete("user-1", "company-1"), (error) => statusOf(error) === 400);
  });

  it("exclui e traduz vínculo concorrente", async () => {
    const valid = companyHarness();
    await valid.service.delete("user-1", "company-1");
    assert.equal(valid.cachePatterns.length, 3);
    const foreignKey = companyHarness({
      delete: () => { throw Object.assign(new Error("fk"), { code: "P2003" }); },
    });
    await assert.rejects(foreignKey.service.delete("user-1", "company-1"), (error) => statusOf(error) === 400);
  });

  it("atribui conta, valida propriedade e resolve empresa padrão", async () => {
    const valid = companyHarness();
    await valid.service.assignAccount("user-1", "account-1", "company-1");
    assert.equal((await valid.service.resolveForConnection("user-1", "company-1")).id, "company-1");
    assert.equal((await valid.service.resolveForConnection("user-1")).id, "company-1");

    const missingCompany = companyHarness({ findByIdForUser: () => null });
    await assert.rejects(
      missingCompany.service.assignAccount("user-1", "account-1", "missing"),
      (error) => statusOf(error) === 404,
    );
    const missingAccount = companyHarness({ assignAccount: () => false });
    await assert.rejects(
      missingAccount.service.assignAccount("user-1", "missing", "company-1"),
      (error) => statusOf(error) === 404,
    );
  });

  it("cria empresa padrão e recupera corrida de criação", async () => {
    const created = companyHarness({ findFirstByUserId: () => null });
    assert.equal((await created.service.ensureDefaultForUser("user-1")).name, "Empresa principal");

    let lookup = 0;
    const race = companyHarness({
      findFirstByUserId: () => (++lookup === 1 ? null : company("company-concurrent")),
      create: () => { throw Object.assign(new Error("duplicate"), { code: "P2002" }); },
    });
    assert.equal((await race.service.ensureDefaultForUser("user-1")).id, "company-concurrent");

    const failure = companyHarness({
      findFirstByUserId: () => null,
      create: () => { throw new Error("database down"); },
    });
    await assert.rejects(failure.service.ensureDefaultForUser("user-1"), /database down/);
  });
});

function account(id: string, userId = "user-1", revenue = 0) {
  return {
    id,
    userId,
    marketplace: Marketplace.MERCADO_LIVRE,
    sellerName: `Seller ${id}`,
    externalId: `external-${id}`,
    isActive: true,
    revenue,
  };
}

describe("RevenueAwardsService", () => {
  it("recalcula ausentes, ordena por receita e aplica filtros", async () => {
    let aggregateLookup = 0;
    const findAggregates = mock.fn(async (ids: string[]) =>
      ++aggregateLookup === 1
        ? [{ marketplaceAccountId: ids[0], lifetimeRevenue: 100, currentTier: null, nextTier: 1_000_000, progressRatio: 0.0001, computedAt: new Date() }]
        : [
            { marketplaceAccountId: "a1", lifetimeRevenue: 100, currentTier: null, nextTier: 1_000_000, progressRatio: 0.0001, computedAt: new Date() },
            { marketplaceAccountId: "a2", lifetimeRevenue: 5_000_000, currentTier: 5_000_000, nextTier: 10_000_000, progressRatio: 0, computedAt: new Date() },
          ],
    );
    const upserts: unknown[][] = [];
    const service = new RevenueAwardsService(
      { getLifetimeRevenueByAccount: async () => [{ marketplaceAccountId: "a2", revenue: 5_000_000 }] } as never,
      { findAllByUserId: async () => [account("a1"), account("a2"), { ...account("off"), isActive: false }] } as never,
      { findByAccountIds: findAggregates, upsertMany: async (rows: unknown[]) => upserts.push(rows) } as never,
    );

    const result = await service.listForUser("user-1", { accountIds: ["a1", "a2"] });
    assert.deepEqual(result.map((row) => row.marketplaceAccountId), ["a2", "a1"]);
    assert.equal(upserts.length, 1);
    assert.equal((upserts[0]?.[0] as any).currentTier, 5_000_000);
  });

  it("calcula limites, progresso e respostas vazias", async () => {
    const upserts: any[][] = [];
    const service = new RevenueAwardsService(
      {
        getLifetimeRevenueByAccount: async () => [
          { marketplaceAccountId: "negative", revenue: -10 },
          { marketplaceAccountId: "middle", revenue: 3_000_000 },
          { marketplaceAccountId: "top", revenue: 30_000_000 },
        ],
      } as never,
      {
        findAllByUserId: async (userId: string) =>
          userId === "empty" ? [] : [account("negative"), account("middle"), account("top")],
        findAllActiveAccounts: async () => [],
      } as never,
      { upsertMany: async (rows: any[]) => upserts.push(rows), findByAccountIds: async () => [] } as never,
    );
    assert.deepEqual(await service.recomputeForUser("empty"), { usersProcessed: 1, accountsProcessed: 0 });
    assert.deepEqual(await service.recomputeForAllActive(), { usersProcessed: 0, accountsProcessed: 0 });
    await service.recomputeForUser("user-1");
    const [negative, middle, top] = upserts[0]!;
    assert.deepEqual([negative.currentTier, negative.nextTier, negative.progressRatio], [null, 1_000_000, 0]);
    assert.deepEqual([middle.currentTier, middle.nextTier, middle.progressRatio], [1_000_000, 5_000_000, 0.5]);
    assert.deepEqual([top.currentTier, top.nextTier, top.progressRatio], [25_000_000, null, 1]);
  });

  it("agrupa contas ativas por usuário no refresh global", async () => {
    const service = new RevenueAwardsService(
      { getLifetimeRevenueByAccount: async () => [] } as never,
      {
        findAllActiveAccounts: async () => [account("a1", "u1"), account("a2", "u1"), account("b1", "u2")],
        findAllByUserId: async (userId: string) => userId === "u1" ? [account("a1", "u1"), account("a2", "u1")] : [account("b1", "u2")],
      } as never,
      { upsertMany: async () => undefined } as never,
    );
    assert.deepEqual(await service.recomputeForAllActive(), { usersProcessed: 2, accountsProcessed: 3 });
  });
});

describe("PresenceService", () => {
  it("normaliza conexão, renova caminho e desconecta", async () => {
    const values = new Map<string, unknown>();
    const cache = {
      set: async (key: string, value: unknown) => values.set(key, value),
      get: async (key: string) => values.get(key) ?? null,
      del: async (key: string) => values.delete(key),
      scanKeys: async () => [...values.keys()],
    };
    const service = new PresenceService(cache as never);
    await service.connect({
      connectionId: "c1", userId: "u1", email: "u1@example.com", isMember: false,
      path: " /dashboard ", userAgent: ` ${"a".repeat(300)} `, ip: " 127.0.0.1 ",
    });
    const connected = (await service.listConnections())[0]!;
    assert.equal(connected.path, "/dashboard");
    assert.equal(connected.userAgent?.length, 240);
    assert.equal(connected.ip, "127.0.0.1");
    await service.touchConnection("c1", "invalid");
    assert.equal((await service.listConnections())[0]?.path, "/dashboard");
    await service.touchConnection("missing", "/ignored");
    await service.disconnectConnection("c1");
    assert.deepEqual(await service.listConnections(), []);
  });

  it("agrupa conexões, remove nulos e ordena pela atividade mais recente", async () => {
    const rows = new Map<string, unknown>([
      ["presence:connection:a", { connectionId: "a", userId: "u1", email: "old@example.com", isMember: true, ownerId: "owner", ownerName: "Owner", path: "/old", userAgent: "UA", ip: "1", connectedAt: "2026-08-20T10:00:00.000Z", lastSeenAt: "2026-08-20T11:00:00.000Z" }],
      ["presence:connection:b", { connectionId: "b", userId: "u1", email: "new@example.com", isMember: true, ownerId: "owner", ownerName: "Owner", path: "/new", userAgent: "UA", ip: null, connectedAt: "2026-08-20T09:00:00.000Z", lastSeenAt: "2026-08-20T12:00:00.000Z" }],
      ["presence:connection:c", { connectionId: "c", userId: "u2", email: "u2@example.com", isMember: false, ownerId: null, ownerName: null, path: null, userAgent: null, ip: null, connectedAt: "2026-08-20T13:00:00.000Z", lastSeenAt: "2026-08-20T13:00:00.000Z" }],
      ["presence:connection:gone", null],
    ]);
    const service = new PresenceService({
      scanKeys: async () => [...rows.keys()],
      get: async (key: string) => rows.get(key),
    } as never);
    const result = await service.listActiveUsers();
    assert.deepEqual(result.map((user) => user.id), ["u2", "u1"]);
    assert.equal(result[1]?.activeConnections, 2);
    assert.equal(result[1]?.email, "new@example.com");
    assert.equal(result[1]?.connectedAt, "2026-08-20T09:00:00.000Z");
    assert.deepEqual(result[1]?.currentPaths, ["/old", "/new"]);
    assert.deepEqual(result[1]?.userAgents, ["UA"]);
  });
});
