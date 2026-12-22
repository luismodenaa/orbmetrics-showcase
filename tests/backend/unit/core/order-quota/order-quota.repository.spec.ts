import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OrderQuotaRepository, persistFirstMarketplaceConnection } from "@orbmetrics/core/order-quota/order-quota.repository";

const FREE_CONFIGURATION = { paidModeActivatedAt: new Date("2026-10-01T00:00:00.000Z"), plansV2ActivatedAt: new Date("2026-11-01T00:00:00.000Z") };
type Raw = { sql: string; values: unknown[] };
type Entry = { marketplaceAccountId: string; externalId: string; ownerId: string; periodKey: string; counted: boolean };

/** Prisma falso mínimo: entradas em memória e registro ordenado das instruções SQL de cada transação. */
function harness(options: {
  drifted?: string[];
  usageRow?: number | null;
  completed?: boolean;
  firstConnectedAt?: Date | null;
  firstOwners?: string[];
  subscription?: Record<string, unknown>;
  configuration?: { paidModeActivatedAt: Date | null; plansV2ActivatedAt: Date | null } | null;
  firstChanged?: boolean;
} = {}) {
  const entries = new Map<string, Entry>();
  const log: string[] = [];
  const raws: Raw[] = [];
  const txOptions: unknown[] = [];
  const key = (where: { marketplaceAccountId_externalId: { marketplaceAccountId: string; externalId: string } }) =>
    `${where.marketplaceAccountId_externalId.marketplaceAccountId}:${where.marketplaceAccountId_externalId.externalId}`;
  const tx = {
    $queryRaw: async (query: Raw) => {
      raws.push(query);
      if (query.sql.includes("RETURNING")) { log.push("first-update"); return options.firstChanged ? [{ changed: 1 }] : []; }
      log.push("lock");
      return [];
    },
    $executeRaw: async (query: Raw) => { log.push(query.sql.includes("GREATEST") ? "adjust" : query.sql.includes("INSERT INTO \"OrderQuotaEntry\"") ? "rebuild" : "recount"); raws.push(query); return 1; },
    userSubscription: {
      findUnique: async () => ({ firstMarketplaceConnectedAt: options.firstConnectedAt ?? null, ...options.subscription }),
    },
    billingConfiguration: {
      findUnique: async () => (options.configuration === undefined ? FREE_CONFIGURATION : options.configuration),
    },
    orderQuotaEntry: {
      findUnique: async ({ where }: any) => entries.get(key(where)) ?? null,
      create: async ({ data }: any) => { log.push("create"); entries.set(`${data.marketplaceAccountId}:${data.externalId}`, data); return data; },
      update: async ({ where, data }: any) => { log.push("update"); entries.set(key(where), { ...entries.get(key(where))!, ...data }); return data; },
    },
  };
  const backfillCalls: Array<[string, unknown]> = [];
  const prisma = {
    $transaction: async (operation: (client: typeof tx) => Promise<unknown>, transactionOptions: unknown) => {
      txOptions.push(transactionOptions);
      return operation(tx);
    },
    $queryRaw: async (query: Raw) => { raws.push(query); return (options.drifted ?? []).map((ownerId) => ({ ownerId })); },
    billingConfiguration: {
      findUnique: async () => (options.configuration === undefined ? FREE_CONFIGURATION : options.configuration),
    },
    userSubscription: {
      findMany: async (args: unknown) => { backfillCalls.push(["subscriptions", args]); return (options.firstOwners ?? []).map((userId) => ({ userId })); },
    },
    orderQuotaUsage: {
      findUnique: async () => (options.usageRow === null || options.usageRow === undefined ? null : { countedOrders: options.usageRow }),
      findMany: async (args: unknown) => {
        backfillCalls.push(["usages", args]);
        return [{ ownerId: "owner-1", countedOrders: 42 }];
      },
    },
    orderQuotaBackfill: {
      findFirst: async (args: unknown) => { backfillCalls.push(["findFirst", args]); return options.completed ? { periodKey: "2026-11" } : null; },
      findUnique: async (args: unknown) => { backfillCalls.push(["findUnique", args]); return { periodKey: "2026-11", status: "RUNNING", cursorOwnerId: null, ownersProcessed: 0 }; },
      upsert: async (args: unknown) => { backfillCalls.push(["upsert", args]); return { periodKey: "2026-11", status: "RUNNING", cursorOwnerId: null, ownersProcessed: 0 }; },
      update: async (args: unknown) => { backfillCalls.push(["update", args]); return {}; },
    },
    marketplaceAccount: {
      findMany: async (args: unknown) => { backfillCalls.push(["findMany", args]); return [{ userId: "a" }, { userId: "b" }]; },
    },
  };
  return { repository: new OrderQuotaRepository(prisma as never), entries, log, raws, backfillCalls, txOptions };
}

const base = { ownerId: "owner-1", marketplaceAccountId: "acc-1", externalId: "order-1" };
const NOV = new Date("2026-11-10T12:00:00.000Z");

it("lê cotas da página em lote após confirmar a cobertura do backfill", async () => {
  const complete = harness({ completed: true });
  const waiting = harness();
  const owners = ["owner-1", "owner-2"];
  assert.deepEqual(await complete.repository.findUsageByOwner(owners, "2026-11"), new Map([
    ["owner-1", { used: 42, ready: true }], ["owner-2", { used: 0, ready: true }],
  ]));
  assert.deepEqual(complete.backfillCalls.map(([action]) => action), ["findFirst", "usages"]);
  assert.deepEqual(complete.backfillCalls[1][1], {
    where: { ownerId: { in: owners }, periodKey: "2026-11" },
    select: { ownerId: true, countedOrders: true },
  });
  assert.deepEqual(await waiting.repository.findUsageByOwner(owners, "2026-11"), new Map([
    ["owner-1", { used: 0, ready: false }], ["owner-2", { used: 0, ready: false }],
  ]));
  assert.deepEqual(waiting.backfillCalls.map(([action]) => action), ["findFirst"]);
});

describe("OrderQuotaRepository | recordOrder", () => {
  it("pedido novo conta uma vez: lock do owner, entrada e ajuste +1 na competência de São Paulo", async () => {
    const { repository, log, raws, entries, txOptions } = harness();
    await repository.recordOrder({ ...base, status: "paid", dateCreated: NOV });
    assert.deepEqual(log, ["lock", "create", "adjust"]);
    assert.equal(entries.get("acc-1:order-1")?.periodKey, "2026-11");
    assert.equal(entries.get("acc-1:order-1")?.counted, true);
    assert.deepEqual(raws[0].values, ["order-quota:owner-1"]);
    assert.deepEqual(raws[1].values, ["owner-1", "2026-11", 1, 1]);
    assert.deepEqual(txOptions, [{ maxWait: 10_000, timeout: 30_000 }]);
  });

  it("pedido novo já cancelado entra no livro-razão sem contar", async () => {
    for (const status of ["cancelled", "pending_cancel", "invalid"]) {
      const { repository, log, entries } = harness();
      await repository.recordOrder({ ...base, status, dateCreated: NOV });
      assert.deepEqual(log, ["lock", "create"], status);
      assert.equal(entries.get("acc-1:order-1")?.counted, false);
    }
  });

  it("repetir a mesma entrada não altera nada (idempotência)", async () => {
    const { repository, log } = harness();
    await repository.recordOrder({ ...base, status: "paid", dateCreated: NOV });
    log.length = 0;
    await repository.recordOrder({ ...base, status: "confirmed", dateCreated: NOV });
    await repository.recordOrder({ ...base, status: "delivered", dateCreated: NOV });
    assert.deepEqual(log, ["lock", "lock"]);
  });

  it("cancelar ajusta -1 e reabrir ajusta +1 sempre pelo delta", async () => {
    const { repository, log, raws } = harness();
    await repository.recordOrder({ ...base, status: "paid", dateCreated: NOV });
    log.length = 0;
    raws.length = 0;
    await repository.recordOrder({ ...base, status: "cancelled", dateCreated: NOV });
    assert.deepEqual(log, ["lock", "update", "adjust"]);
    assert.deepEqual(raws[1].values, ["owner-1", "2026-11", 0, -1]);
    log.length = 0;
    raws.length = 0;
    await repository.recordOrder({ ...base, status: "paid", dateCreated: NOV });
    assert.deepEqual(log, ["lock", "update", "adjust"]);
    assert.deepEqual(raws[1].values, ["owner-1", "2026-11", 1, 1]);
  });

  it("cancelado que continua cancelado e corrigido de cancelado para cancelado não ajusta o contador", async () => {
    const { repository, log } = harness();
    await repository.recordOrder({ ...base, status: "cancelled", dateCreated: NOV });
    log.length = 0;
    await repository.recordOrder({ ...base, status: "invalid", dateCreated: NOV });
    assert.deepEqual(log, ["lock"]);
  });

  it("mudança de competência move a contagem: -1 no mês antigo e +1 no novo", async () => {
    const { repository, raws } = harness();
    await repository.recordOrder({ ...base, status: "paid", dateCreated: new Date("2026-10-31T12:00:00.000Z") });
    raws.length = 0;
    await repository.recordOrder({ ...base, status: "paid", dateCreated: new Date("2026-11-01T03:00:00.000Z") });
    assert.deepEqual(raws.map((raw) => raw.values), [
      ["order-quota:owner-1"],
      ["owner-1", "2026-10", 0, -1],
      ["owner-1", "2026-11", 1, 1],
    ]);
  });
});

describe("OrderQuotaRepository | registro dentro de transação alheia", () => {
  it("recordOrderInTransaction não abre transação nem toma lock: quem grava o pedido já os tomou", async () => {
    const { repository, log, txOptions } = harness();
    await repository.recordOrderInTransaction(
      { $queryRaw: async () => { log.push("lock-proprio"); }, $executeRaw: async () => 1, userSubscription: { findUnique: async () => null }, orderQuotaEntry: { findUnique: async () => null, create: async () => { log.push("create"); } } } as never,
      { ...base, status: "paid", dateCreated: NOV },
    );
    assert.deepEqual(log, ["create"]);
    assert.deepEqual(txOptions, []);
  });

  it("lockOwner usa a mesma chave por owner de recordOrder, backfill e recontagem", async () => {
    const { repository, raws, log } = harness();
    await repository.recordOrder({ ...base, status: "paid", dateCreated: NOV });
    await repository.recountOwnerPeriod("owner-1", "2026-11");
    const keys = raws.filter((raw) => raw.sql.includes("pg_advisory_xact_lock")).map((raw) => raw.values[0]);
    assert.deepEqual(keys, ["order-quota:owner-1", "order-quota:owner-1"]);
    assert.equal(log.filter((entry) => entry === "lock").length, 2);
  });
});

describe("OrderQuotaRepository | leitura e manutenção", () => {
  it("findUsage devolve o contador e a prontidão; sem linha, 0 contado e sem competência pronta, não pronto", async () => {
    assert.deepEqual(await harness({ usageRow: 7, completed: true }).repository.findUsage("o", "2026-11"), { used: 7, ready: true });
    assert.deepEqual(await harness({ usageRow: null }).repository.findUsage("o", "2026-11"), { used: 0, ready: false });
    const { repository, backfillCalls } = harness({ usageRow: 0, completed: true });
    await repository.findUsage("o", "2026-12");
    assert.deepEqual(backfillCalls[0], ["findFirst", { where: { status: "COMPLETED", periodKey: { lte: "2026-12" } }, select: { periodKey: true } }]);
  });

  it("backfill: lê, inicia, avança com checkpoint e conclui", async () => {
    const { repository, backfillCalls } = harness();
    assert.equal((await repository.findBackfill("2026-11"))?.status, "RUNNING");
    assert.equal((await repository.startBackfill("2026-11")).periodKey, "2026-11");
    await repository.advanceBackfill("2026-11", "owner-b", 25);
    await repository.completeBackfill("2026-11", 3);
    const updates = backfillCalls.filter(([name]) => name === "update").map(([, args]) => args as any);
    assert.deepEqual(updates[0], { where: { periodKey: "2026-11" }, data: { cursorOwnerId: "owner-b", ownersProcessed: { increment: 25 } } });
    assert.equal(updates[1].data.status, "COMPLETED");
    assert.deepEqual(updates[1].data.ownersProcessed, { increment: 3 });
    assert.ok(updates[1].data.completedAt instanceof Date);
  });

  it("lista owners distintos por ordem a partir do checkpoint", async () => {
    const { repository, backfillCalls } = harness();
    assert.deepEqual(await repository.listOwnersAfter(null, 2), ["a", "b"]);
    await repository.listOwnersAfter("a", 5);
    assert.deepEqual((backfillCalls[0][1] as any).where, {});
    assert.deepEqual((backfillCalls[1][1] as any).where, { userId: { gt: "a" } });
    assert.deepEqual((backfillCalls[1][1] as any).distinct, ["userId"]);
    assert.equal((backfillCalls[1][1] as any).take, 5);
  });

  it("reconstruir o mês trava o owner, insere do Order com limites de São Paulo e recalcula o contador na mesma transação", async () => {
    const { repository, log, raws } = harness();
    await repository.rebuildOwnerPeriod("owner-1", "2026-11");
    assert.deepEqual(log, ["lock", "rebuild", "recount"]);
    const rebuild = raws[1];
    assert.match(rebuild.sql, /FROM "Order" o/);
    assert.match(rebuild.sql, /ON CONFLICT \("marketplaceAccountId", "externalId"\) DO UPDATE/);
    assert.equal(rebuild.values.includes("2026-11"), true);
    assert.equal((rebuild.values.find((value) => value instanceof Date) as Date).toISOString(), "2026-11-01T03:00:00.000Z");
    assert.equal(rebuild.values.includes("cancelled"), true);
    assert.equal(rebuild.values.includes("pending_cancel"), true);
    assert.equal(rebuild.values.includes("invalid"), true);
  });

  it("recontar usa o lock do owner e apenas o livro-razão", async () => {
    const { repository, log, raws } = harness();
    await repository.recountOwnerPeriod("owner-1", "2026-11");
    assert.deepEqual(log, ["lock", "recount"]);
    assert.match(raws[1].sql, /FROM "OrderQuotaEntry"/);
    assert.doesNotMatch(raws[1].sql, /FROM "Order" /);
  });

  it("encontra owners com contador desviado do livro-razão", async () => {
    const { repository, raws } = harness({ drifted: ["o1", "o2"] });
    assert.deepEqual(await repository.findDriftedOwners("2026-11", 10), ["o1", "o2"]);
    assert.match(raws[0].sql, /"countedOrders" <>/);
    assert.deepEqual(raws[0].values, ["2026-11", 10]);
  });
});

describe("OrderQuotaRepository | histórico anterior à primeira conexão", () => {
  const FIRST = new Date("2026-11-10T12:00:00.000Z");

  it("pedido anterior à primeira conexão não conta; igual ou posterior conta", async () => {
    const { repository, entries, raws } = harness({ firstConnectedAt: FIRST });
    await repository.recordOrder({ ...base, externalId: "before", status: "paid", dateCreated: new Date(FIRST.getTime() - 1) });
    await repository.recordOrder({ ...base, externalId: "equal", status: "paid", dateCreated: FIRST });
    await repository.recordOrder({ ...base, externalId: "after", status: "paid", dateCreated: new Date(FIRST.getTime() + 1) });
    assert.equal(entries.get("acc-1:before")?.counted, false);
    assert.equal(entries.get("acc-1:equal")?.counted, true);
    assert.equal(entries.get("acc-1:after")?.counted, true);
    // Só os dois pedidos posteriores ajustam o contador; o histórico fica registrado, mas fora da cota.
    assert.equal(raws.filter((raw) => raw.sql.includes("GREATEST")).length, 2);
  });

  it("histórico gratuito não volta a contar ao cancelar e reabrir nem ao mudar de status", async () => {
    const { repository, log, entries } = harness({ firstConnectedAt: FIRST });
    const before = { ...base, dateCreated: new Date(FIRST.getTime() - 86_400_000) };
    await repository.recordOrder({ ...before, status: "paid" });
    log.length = 0;
    await repository.recordOrder({ ...before, status: "cancelled" });
    await repository.recordOrder({ ...before, status: "paid" });
    assert.deepEqual(log, ["lock", "lock"]);
    assert.equal(entries.get("acc-1:order-1")?.counted, false);
  });

  it("sem primeira conexão registrada (nula) nenhum pedido é excluído", async () => {
    const { repository, entries } = harness({ firstConnectedAt: null });
    await repository.recordOrder({ ...base, status: "paid", dateCreated: new Date("2020-01-01T00:00:00.000Z") });
    assert.equal(entries.get("acc-1:order-1")?.counted, true);
  });

  it("reconstruir o mês exclui o histórico pela primeira conexão da assinatura", async () => {
    const { repository, raws } = harness();
    await repository.rebuildOwnerPeriod("owner-1", "2026-11");
    const rebuild = raws.find((raw) => raw.sql.includes('INSERT INTO "OrderQuotaEntry"'))!;
    assert.match(rebuild.sql, /LEFT JOIN "UserSubscription" s ON s\."userId" = o\."userId"/);
    assert.match(rebuild.sql, /s\."firstMarketplaceConnectedAt" IS NULL OR o\."dateCreated" >= s\."firstMarketplaceConnectedAt"/);
  });

  it("preenchimento dos já conectados: só candidatos sem pago nem cortesia vigentes, por owner e na mesma transação", async () => {
    const { repository, log, backfillCalls, txOptions } = harness({
      firstOwners: ["o1", "o2"],
      subscription: { freePlanEligible: true, plan: "START", status: "EXPIRED", trialEndsAt: new Date("2026-10-01T00:00:00.000Z"), accessEndsAt: null, pricingTermsVersion: "V2", manualAccess: null },
      firstChanged: true,
    });
    assert.equal(await repository.backfillFirstConnections(25), 2);
    const query = backfillCalls.find(([name]) => name === "subscriptions")![1] as any;
    assert.equal(query.take, 25);
    assert.equal(query.where.freePlanEligible, true);
    assert.equal(query.where.firstMarketplaceConnectedAt, null);
    assert.deepEqual(query.where.user, { marketplaceAccounts: { some: {} } });
    // Reaproveita os filtros de entitlement da suspensão: pago e cortesia vigentes ficam de fora.
    assert.equal(query.where.NOT.length, 2);
    assert.ok(query.where.NOT.some((filter: any) => filter.manualAccess));
    assert.ok(query.where.NOT.some((filter: any) => filter.accessEndsAt));
    // Por owner: lock, UPDATE da data, reconstrução e recontagem — tudo dentro de uma transação por owner.
    assert.deepEqual(log, ["lock", "first-update", "rebuild", "recount", "lock", "first-update", "rebuild", "recount"]);
    assert.deepEqual(txOptions, [{ maxWait: 10_000, timeout: 30_000 }, { maxWait: 10_000, timeout: 30_000 }]);
  });

  it("antes da ativação do Free ninguém é candidato e nada é consultado", async () => {
    for (const configuration of [null, { paidModeActivatedAt: null, plansV2ActivatedAt: new Date() }, { paidModeActivatedAt: new Date(), plansV2ActivatedAt: null }]) {
      const { repository, backfillCalls, log } = harness({ configuration, firstOwners: ["o1"] });
      assert.equal(await repository.backfillFirstConnections(25), 0);
      assert.deepEqual(backfillCalls, []);
      assert.deepEqual(log, []);
    }
  });

  it("falha na reconstrução propaga: a transação reverte data e contador e o próximo ciclo repete", async () => {
    const { repository } = harness({
      firstOwners: ["o1"],
      firstChanged: true,
      subscription: { freePlanEligible: true, plan: "START", status: "EXPIRED", trialEndsAt: new Date("2026-10-01T00:00:00.000Z"), accessEndsAt: null, pricingTermsVersion: "V2", manualAccess: null },
    });
    const prisma = (repository as unknown as { prisma: { $transaction: (task: (tx: any) => Promise<unknown>) => Promise<unknown> } }).prisma;
    const transaction = prisma.$transaction;
    prisma.$transaction = (task) => transaction.call(prisma, (tx: any) => task({ ...tx, $executeRaw: async () => { throw new Error("falha na reconstrução"); } }));
    await assert.rejects(repository.backfillFirstConnections(25), /falha na reconstrução/);
  });
});

describe("persistFirstMarketplaceConnection | primeira conexão sob o lock do owner", () => {
  const NOW = new Date("2026-11-11T15:00:00.000Z");
  const PAST = new Date("2026-10-01T00:00:00.000Z");
  const FUTURE = new Date("2026-12-11T15:00:00.000Z");
  const freeSubscription = { freePlanEligible: true, plan: "START", status: "EXPIRED", trialEndsAt: PAST, accessEndsAt: null, pricingTermsVersion: "V2", manualAccess: null };
  const run = (options: Parameters<typeof harness>[0]) => {
    const context = harness(options);
    const tx = (context.repository as unknown as { prisma: { $transaction: (task: (tx: any) => Promise<unknown>) => Promise<boolean> } }).prisma;
    return { ...context, call: () => tx.$transaction((client) => persistFirstMarketplaceConnection(client, "owner-1", NOW)) };
  };

  it("Free efetivo grava o MIN real sob o lock e reconstrói o mês na mesma transação", async () => {
    const { call, log, raws } = run({ subscription: freeSubscription, firstChanged: true });
    assert.equal(await call(), true);
    assert.deepEqual(log, ["lock", "first-update", "rebuild", "recount"]);
    assert.deepEqual(raws[0].values, ["order-quota:owner-1"]);
    const update = raws[1].sql;
    assert.match(update, /MIN\("createdAt"\) AS "first" FROM "MarketplaceAccount" WHERE "userId" =/);
    // Só recua: grava quando a data é nula ou o MIN visível é mais antigo; nunca avança nem renova.
    assert.match(update, /s\."firstMarketplaceConnectedAt" IS NULL OR m\."first" < s\."firstMarketplaceConnectedAt"/);
    assert.equal(raws.find((raw) => raw.sql.includes('INSERT INTO "OrderQuotaEntry"'))!.values.includes("2026-11"), true);
  });

  it("sem mudança de data (conta adicional ou reconexão) nada é reconstruído", async () => {
    const { call, log } = run({ subscription: freeSubscription, firstChanged: false });
    assert.equal(await call(), false);
    assert.deepEqual(log, ["lock", "first-update"]);
  });

  it("quem já tem a data pode recuar para um MIN mais antigo mesmo após upgrade, e o ledger acompanha", async () => {
    const paid = { ...freeSubscription, status: "ACTIVE", accessEndsAt: FUTURE };
    const { call, log } = run({ subscription: paid, firstConnectedAt: new Date("2026-11-10T11:00:00.000Z"), firstChanged: true });
    assert.equal(await call(), true);
    assert.deepEqual(log, ["lock", "first-update", "rebuild", "recount"]);
  });

  it("não concede data nova a pago, cortesia, trial, legado ou fora do cadastro elegível; nunca antes da ativação do Free", async () => {
    const cases: Array<[string, Parameters<typeof harness>[0]]> = [
      ["pago vigente", { subscription: { ...freeSubscription, status: "ACTIVE", accessEndsAt: FUTURE, plan: "PRO" } }],
      ["cancelado dentro do período", { subscription: { ...freeSubscription, status: "CANCELED", accessEndsAt: FUTURE } }],
      ["cortesia vigente", { subscription: { ...freeSubscription, manualAccess: { plan: "PRO", endsAt: FUTURE, revokedAt: null } } }],
      ["trial vigente", { subscription: { ...freeSubscription, freePlanEligible: null, status: "TRIALING", trialEndsAt: FUTURE } }],
      ["fora do cadastro elegível", { subscription: { ...freeSubscription, freePlanEligible: null } }],
      ["Free ainda não ativado", { subscription: freeSubscription, configuration: { paidModeActivatedAt: PAST, plansV2ActivatedAt: null } }],
      ["modo beta", { subscription: freeSubscription, configuration: null }],
    ];
    for (const [label, options] of cases) {
      const { call, log } = run({ ...options, firstChanged: true });
      assert.equal(await call(), false, label);
      assert.deepEqual(log, ["lock"], label);
    }
  });

  it("assinatura inexistente não grava nada", async () => {
    const context = run({});
    const tx = (context.repository as unknown as { prisma: { $transaction: (task: (tx: any) => Promise<unknown>) => Promise<boolean> } }).prisma;
    assert.equal(await tx.$transaction((client) => persistFirstMarketplaceConnection({ ...client, userSubscription: { findUnique: async () => null } }, "owner-1", NOW)), false);
  });
});
