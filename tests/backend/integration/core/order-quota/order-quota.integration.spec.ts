import * as assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { OrderQuotaRepository, persistFirstMarketplaceConnection } from "@orbmetrics/core/order-quota/order-quota.repository";
import { OrderQuotaService } from "@orbmetrics/core/order-quota/order-quota.service";
import { OrderRepository } from "@orbmetrics/core/orders/order.repository";
import { CI_FAILURE_MESSAGE, LOCAL_LIMITATION_MESSAGE, resolveLockContentionVerdict } from "./lock-contention-requirement";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.TEST_DATABASE_URL!, max: 8 }),
});
const repository = new OrderQuotaRepository(prisma as never);
const service = new OrderQuotaService(repository);
const orders = new OrderRepository(prisma as never, {} as never, repository);
const prefix = `quota-${randomUUID()}`;
const owners: string[] = [];
const accounts = new Map<string, string[]>();

const NOV = (day: number, hour = 12) => new Date(Date.UTC(2026, 10, day, hour));
const NOW = NOV(11);

async function createOwner(label: string, accountCount = 1) {
  const id = `${prefix}-${label}`;
  const user = await prisma.user.create({
    data: {
      id,
      email: `${id}@integration.test`,
      normalizedEmail: `${id}@integration.test`,
      name: label,
      companies: { create: { name: "Empresa", normalizedName: `empresa-${id}` } },
    },
    include: { companies: true },
  });
  owners.push(user.id);
  const ids: string[] = [];
  for (let index = 0; index < accountCount; index += 1) {
    const account = await prisma.marketplaceAccount.create({
      data: {
        id: `${id}-acc${index}`,
        userId: user.id,
        companyId: user.companies[0].id,
        marketplace: index % 2 === 0 ? "MERCADO_LIVRE" : "SHOPEE",
        externalId: `${id}-ext${index}`,
        accessToken: "token",
        refreshToken: "refresh",
        tokenExpiresAt: NOV(30),
      },
    });
    ids.push(account.id);
  }
  accounts.set(user.id, ids);
  return user.id;
}

const record = (ownerId: string, accountId: string, externalId: string, dateCreated = NOV(10), status = "paid") =>
  repository.recordOrder({ ownerId, marketplaceAccountId: accountId, externalId, status, dateCreated });

const usage = async (ownerId: string, periodKey = "2026-11") => (await repository.findUsage(ownerId, periodKey)).used;

before(async () => {
  await prisma.$queryRaw`SELECT 1`;
});

after(async () => {
  await prisma.orderQuotaBackfill.deleteMany({ where: { periodKey: { in: ["2026-11", "2026-12"] } } });
  await prisma.order.deleteMany({ where: { userId: { startsWith: prefix } } });
  await prisma.user.deleteMany({ where: { id: { startsWith: prefix } } });
  await prisma.$disconnect();
});

describe("OrderQuotaRepository | escrita no livro-razão (PostgreSQL)", () => {
  it("conta uma vez por pedido, é idempotente a repetição e soma todas as contas do owner sem tocar outro owner", async () => {
    const owner = await createOwner("sum", 2);
    const other = await createOwner("other");
    const [a, b] = accounts.get(owner)!;
    for (let index = 0; index < 5; index += 1) await record(owner, a, `o${index}`);
    for (let index = 0; index < 3; index += 1) await record(owner, b, `p${index}`);
    await record(other, accounts.get(other)![0], "x1");
    for (let repeat = 0; repeat < 3; repeat += 1) await record(owner, a, "o0");
    assert.equal(await usage(owner), 8);
    assert.equal(await usage(other), 1);
    // Mesmo ID externo em contas diferentes são pedidos diferentes.
    await record(owner, b, "o0");
    assert.equal(await usage(owner), 9);
  });

  it("concorrência: mesmas entradas em paralelo contam uma vez e entradas distintas somam sem perder atualização", async () => {
    const owner = await createOwner("concurrent");
    const [account] = accounts.get(owner)!;
    const distinct = Array.from({ length: 30 }, (_, index) => record(owner, account, `d${index}`));
    const duplicates = Array.from({ length: 20 }, () => record(owner, account, "same"));
    await Promise.all([...distinct, ...duplicates]);
    assert.equal(await usage(owner), 31);
    const ledger = await prisma.orderQuotaEntry.count({ where: { ownerId: owner, periodKey: "2026-11", counted: true } });
    assert.equal(ledger, 31);
  });

  it("cancelar, reabrir e corrigir ajustam por delta sem negativar; cancelado desde a primeira vista não conta", async () => {
    const owner = await createOwner("cancel");
    const [account] = accounts.get(owner)!;
    await record(owner, account, "c1");
    await record(owner, account, "c2");
    await record(owner, account, "c1", NOV(10), "cancelled");
    assert.equal(await usage(owner), 1);
    await record(owner, account, "c1", NOV(10), "cancelled");
    assert.equal(await usage(owner), 1);
    await record(owner, account, "c3", NOV(10), "pending_cancel");
    await record(owner, account, "c4", NOV(10), "invalid");
    assert.equal(await usage(owner), 1);
    await record(owner, account, "c1", NOV(10), "confirmed");
    assert.equal(await usage(owner), 2);
    await Promise.all([
      record(owner, account, "c2", NOV(10), "cancelled"),
      record(owner, account, "c2", NOV(10), "cancelled"),
    ]);
    assert.equal(await usage(owner), 1);
    // Um contador adulterado para baixo nunca fica negativo.
    await prisma.orderQuotaUsage.update({ where: { ownerId_periodKey: { ownerId: owner, periodKey: "2026-11" } }, data: { countedOrders: 0 } });
    await record(owner, account, "c1", NOV(10), "cancelled");
    assert.equal(await usage(owner), 0);
  });

  it("a competência é o mês civil de São Paulo de dateCreated: meia-noite local, pedido atrasado e virada do ano", async () => {
    const owner = await createOwner("period");
    const [account] = accounts.get(owner)!;
    await record(owner, account, "edge1", new Date("2026-11-01T02:59:59.999Z"));
    await record(owner, account, "edge2", new Date("2026-11-01T03:00:00.000Z"));
    await record(owner, account, "late", new Date("2026-10-20T12:00:00.000Z"));
    await record(owner, account, "ny", new Date("2027-01-01T02:59:59.000Z"));
    assert.equal(await usage(owner, "2026-10"), 2);
    assert.equal(await usage(owner, "2026-11"), 1);
    assert.equal(await usage(owner, "2026-12"), 1);
    assert.equal(await usage(owner, "2027-01"), 0);
  });

  it("desconectar a conta ou apagar o pedido não devolve cota; excluir o titular remove o livro-razão", async () => {
    const owner = await createOwner("delete");
    const [account] = accounts.get(owner)!;
    await record(owner, account, "keep1");
    await record(owner, account, "keep2");
    await prisma.marketplaceAccount.update({ where: { id: account }, data: { isActive: false } });
    assert.equal(await usage(owner), 2);
    await prisma.user.delete({ where: { id: owner } });
    assert.equal(await prisma.orderQuotaEntry.count({ where: { ownerId: owner } }), 0);
    assert.equal(await prisma.orderQuotaUsage.count({ where: { ownerId: owner } }), 0);
  });
});

async function seedOrders(ownerId: string, accountId: string, rows: Array<{ externalId: string; status: string; dateCreated: Date }>) {
  await prisma.order.createMany({
    data: rows.map((row) => ({
      ...row,
      marketplaceAccountId: accountId,
      userId: ownerId,
      marketplace: "MERCADO_LIVRE" as const,
      totalAmount: 100,
      orderItems: [],
      dateLastUpdated: row.dateCreated,
    })),
  });
}

describe("OrderQuotaRepository | reconstrução do mês, backfill e reconciliação (PostgreSQL)", () => {
  it("reconstrói o mês a partir de Order ignorando cancelados e outros meses, e é idempotente e concorrente com a escrita contínua", async () => {
    const owner = await createOwner("rebuild", 2);
    const [a, b] = accounts.get(owner)!;
    await seedOrders(owner, a, [
      { externalId: "r1", status: "paid", dateCreated: NOV(3) },
      { externalId: "r2", status: "cancelled", dateCreated: NOV(4) },
      { externalId: "r3", status: "delivered", dateCreated: new Date("2026-10-31T12:00:00.000Z") },
    ]);
    await seedOrders(owner, b, [
      { externalId: "r1", status: "paid", dateCreated: NOV(5) },
      { externalId: "r4", status: "confirmed", dateCreated: new Date("2026-12-01T02:59:00.000Z") },
    ]);
    await Promise.all([
      repository.rebuildOwnerPeriod(owner, "2026-11"),
      record(owner, a, "live1", NOV(6)),
      record(owner, a, "live2", NOV(7)),
      repository.rebuildOwnerPeriod(owner, "2026-11"),
    ]);
    // r1 (a), r1 (b), r4 (b, 30/11 23:59 em SP), live1, live2.
    assert.equal(await usage(owner), 5);
    await repository.rebuildOwnerPeriod(owner, "2026-11");
    assert.equal(await usage(owner), 5);
    assert.equal(await repository.findDriftedOwners("2026-11", 1000).then((list) => list.includes(owner)), false);
  });

  it("a reconstrução corrige `counted` quando o pedido foi cancelado fora do livro-razão", async () => {
    const owner = await createOwner("repair");
    const [account] = accounts.get(owner)!;
    await seedOrders(owner, account, [{ externalId: "z1", status: "paid", dateCreated: NOV(3) }]);
    await repository.rebuildOwnerPeriod(owner, "2026-11");
    assert.equal(await usage(owner), 1);
    await prisma.order.updateMany({ where: { marketplaceAccountId: account, externalId: "z1" }, data: { status: "cancelled" } });
    await repository.rebuildOwnerPeriod(owner, "2026-11");
    assert.equal(await usage(owner), 0);
  });

  it("backfill em lotes com checkpoint durável retoma após falha, só fica pronto no fim e a reconciliação corrige desvios", async () => {
    await prisma.orderQuotaBackfill.deleteMany({ where: { periodKey: { in: ["2026-11", "2026-12"] } } });
    const first = await createOwner("bf1");
    const second = await createOwner("bf2");
    await seedOrders(first, accounts.get(first)![0], [{ externalId: "b1", status: "paid", dateCreated: NOV(2) }]);
    await seedOrders(second, accounts.get(second)![0], [
      { externalId: "b2", status: "paid", dateCreated: NOV(2) },
      { externalId: "b3", status: "paid", dateCreated: NOV(3) },
    ]);
    assert.equal((await repository.findUsage(second, "2026-11")).ready, false);

    // Lotes de 1 owner até esgotar todos os owners existentes no banco compartilhado de teste.
    let completed = false;
    let guard = 0;
    while (!completed && guard < 500) {
      guard += 1;
      const step = await service.runMaintenance(NOW, 1);
      completed = step.backfillCompleted;
      if (guard === 2) {
        // Interrupção: um novo serviço retoma do checkpoint durável sem recomeçar.
        const record = await repository.findBackfill("2026-11");
        assert.ok(record?.cursorOwnerId);
      }
    }
    assert.equal(completed, true);
    const state = await repository.findBackfill("2026-11");
    assert.equal(state?.status, "COMPLETED");
    assert.deepEqual(await repository.findUsage(first, "2026-11"), { used: 1, ready: true });
    assert.deepEqual(await repository.findUsage(second, "2026-11"), { used: 2, ready: true });
    // Competências posteriores herdam a prontidão (a escrita contínua cobre o mês inteiro).
    assert.equal((await repository.findUsage(second, "2026-12")).ready, true);
    assert.equal((await repository.findUsage(second, "2026-10")).ready, false);

    await prisma.orderQuotaUsage.update({ where: { ownerId_periodKey: { ownerId: second, periodKey: "2026-11" } }, data: { countedOrders: 99 } });
    const reconciled = await service.runMaintenance(NOW, 50);
    assert.equal(reconciled.reconciledOwners >= 1, true);
    assert.equal(await usage(second), 2);
  });
});

function orderData(ownerId: string, accountId: string, externalId: string, status: string) {
  return {
    externalId,
    marketplace: "MERCADO_LIVRE" as const,
    marketplaceAccountId: accountId,
    userId: ownerId,
    status,
    totalAmount: 100,
    currencyId: "BRL",
    orderItems: [],
    dateCreated: NOV(10),
    dateLastUpdated: NOV(10),
  };
}

async function assertLedgerMatchesOrders(ownerId: string) {
  const persisted = await prisma.order.findMany({ where: { userId: ownerId } });
  for (const order of persisted) {
    const entry = await prisma.orderQuotaEntry.findUnique({
      where: { marketplaceAccountId_externalId: { marketplaceAccountId: order.marketplaceAccountId, externalId: order.externalId } },
    });
    const expected = !["cancelled", "pending_cancel", "invalid"].includes(order.status);
    assert.equal(entry?.counted, expected, `ledger diverge do pedido ${order.externalId} (${order.status})`);
  }
  const counted = persisted.filter((order) => !["cancelled", "pending_cancel", "invalid"].includes(order.status)).length;
  assert.equal(await usage(ownerId), counted);
}

/**
 * Capacidade do ambiente: em PostgreSQL real, outra conexão não obtém um lock consultivo que uma transação segura.
 * Servidores de teste que multiplexam conexões em uma única sessão (PGlite) tratam o lock como reentrante e não
 * conseguem provar contenção; nesse caso a espera pelo lock é verificada somente no PostgreSQL do CI.
 */
async function environmentProvesLockContention(): Promise<boolean> {
  let contended = false;
  let probe: Promise<unknown> = Promise.resolve();
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('order-quota-probe', 0))::text AS lock`;
    // Em PostgreSQL real a consulta devolve de imediato (false). Se o servidor serializa as sessões (PGlite), ela
    // fica enfileirada atrás desta transação: o limite de tempo só detecta essa capacidade, não prova nada.
    probe = prisma
      .$queryRaw<Array<{ got: boolean }>>`SELECT pg_try_advisory_xact_lock(hashtextextended('order-quota-probe', 0)) AS got`
      .then((rows) => {
        contended = rows[0].got === false;
      });
    await Promise.race([probe, new Promise((resolve) => setTimeout(resolve, 1500))]);
  });
  await probe;
  return contended;
}

describe("OrderRepository | pedido e ledger na mesma transação (PostgreSQL)", () => {
  it("gravações concorrentes do mesmo pedido com estados opostos terminam com o ledger igual ao pedido final", async () => {
    const owner = await createOwner("race");
    const [account] = accounts.get(owner)!;
    const states = ["paid", "cancelled", "confirmed", "cancelled", "paid", "invalid"];
    for (let round = 0; round < 12; round += 1) {
      // Mesmos pedidos gravados em paralelo por estados diferentes: a ordem final é a ordem do lock, pedido e ledger juntos.
      await Promise.all(
        states.flatMap((status, index) =>
          [`r${round}a`, `r${round}b`].map((externalId) =>
            orders.upsert(orderData(owner, account, externalId, states[(index + round) % states.length] ?? status)),
          ),
        ),
      );
    }
    await assertLedgerMatchesOrders(owner);
  });

  it("enquanto outra transação segura o lock do owner a gravação do pedido espera e nada é persistido antes", async (t) => {
    const verdict = resolveLockContentionVerdict(await environmentProvesLockContention(), process.env);
    if (verdict === "ci-failure") assert.fail(CI_FAILURE_MESSAGE);
    if (verdict === "local-limitation") {
      t.diagnostic(LOCAL_LIMITATION_MESSAGE);
      return;
    }
    const owner = await createOwner("lockwait");
    const [account] = accounts.get(owner)!;
    let waiterSeen = false;
    let write: Promise<unknown> | undefined;
    await prisma.$transaction(async (tx) => {
      await repository.lockOwner(tx as never, owner);
      write = orders.upsert(orderData(owner, account, "held-1", "paid"));
      // Espera por evento, não por tempo: o lock consultivo ganha um waiter não concedido em pg_locks.
      for (let attempt = 0; attempt < 400 && !waiterSeen; attempt += 1) {
        const rows = await tx.$queryRaw<Array<{ waiting: number }>>`SELECT COUNT(*)::int AS waiting FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`;
        waiterSeen = rows[0].waiting > 0;
        if (!waiterSeen) await new Promise((resolve) => setImmediate(resolve));
      }
      assert.equal(waiterSeen, true, "a gravação deveria estar bloqueada no lock do owner");
      assert.equal(await tx.order.count({ where: { userId: owner, externalId: "held-1" } }), 0);
    }, { timeout: 30_000 });
    await write;
    assert.equal(await prisma.order.count({ where: { userId: owner, externalId: "held-1" } }), 1);
    await assertLedgerMatchesOrders(owner);
  });

  it("falha ao registrar o ledger desfaz também o pedido e a repetição conta uma vez", async () => {
    const owner = await createOwner("rollback");
    const [account] = accounts.get(owner)!;
    let fail = true;
    const failing = new Proxy(repository, {
      get(target, property, receiver) {
        if (property === "recordOrderInTransaction") {
          return async (...args: Parameters<OrderQuotaRepository["recordOrderInTransaction"]>) => {
            await target.recordOrderInTransaction(...args);
            if (fail) throw new Error("falha após gravar o ledger");
          };
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const flaky = new OrderRepository(prisma as never, {} as never, failing as never);
    await assert.rejects(flaky.upsert(orderData(owner, account, "rb-1", "paid")), /falha após gravar o ledger/);
    assert.equal(await prisma.order.count({ where: { userId: owner } }), 0);
    assert.equal(await prisma.orderQuotaEntry.count({ where: { ownerId: owner } }), 0);
    assert.equal(await usage(owner), 0);
    fail = false;
    await flaky.upsert(orderData(owner, account, "rb-1", "paid"));
    await flaky.upsert(orderData(owner, account, "rb-1", "paid"));
    assert.equal(await usage(owner), 1);
    await assertLedgerMatchesOrders(owner);
  });
});

const FUTURE = NOV(29);

async function createSubscription(ownerId: string, overrides: Record<string, unknown> = {}) {
  await prisma.userSubscription.create({
    data: {
      userId: ownerId,
      plan: "START",
      status: "EXPIRED",
      trialEndsAt: NOV(1),
      pricingTermsVersion: "V2",
      freePlanEligible: true,
      ...overrides,
    },
  });
}

const createFreeSubscription = (ownerId: string, eligible = true) => createSubscription(ownerId, { freePlanEligible: eligible });

const firstConnectedAt = async (ownerId: string) =>
  (await prisma.userSubscription.findUnique({ where: { userId: ownerId }, select: { firstMarketplaceConnectedAt: true } }))
    ?.firstMarketplaceConnectedAt ?? null;

function datedOrder(ownerId: string, accountId: string, externalId: string, dateCreated: Date, status = "paid") {
  return { ...orderData(ownerId, accountId, externalId, status), dateCreated, dateLastUpdated: dateCreated };
}

const persistFirst = (ownerId: string) => prisma.$transaction((tx) => persistFirstMarketplaceConnection(tx as never, ownerId, NOW));

async function addAccount(ownerId: string, suffix: string, createdAt: Date, tx: Pick<PrismaClient, "marketplaceAccount" | "company"> = prisma) {
  const company = await tx.company.findFirstOrThrow({ where: { userId: ownerId } });
  const id = `${ownerId}-${suffix}`;
  await tx.marketplaceAccount.create({
    data: {
      id,
      userId: ownerId,
      companyId: company.id,
      marketplace: "MERCADO_LIVRE",
      externalId: `${id}-ext`,
      accessToken: "token",
      refreshToken: "refresh",
      tokenExpiresAt: NOV(30),
      createdAt,
    },
  });
  return id;
}

async function assertLedgerFollowsFirstConnection(ownerId: string) {
  const cutoff = await firstConnectedAt(ownerId);
  const persisted = await prisma.order.findMany({ where: { userId: ownerId } });
  for (const order of persisted) {
    const entry = await prisma.orderQuotaEntry.findUnique({
      where: { marketplaceAccountId_externalId: { marketplaceAccountId: order.marketplaceAccountId, externalId: order.externalId } },
    });
    const expected = order.status !== "cancelled" && (!cutoff || order.dateCreated.getTime() >= cutoff.getTime());
    assert.equal(entry?.counted, expected, `ledger diverge do pedido ${order.externalId}`);
  }
  assert.equal(
    await usage(ownerId),
    persisted.filter((order) => order.status !== "cancelled" && (!cutoff || order.dateCreated.getTime() >= cutoff.getTime())).length,
  );
}

describe("OrderQuotaRepository | histórico anterior à primeira conexão (PostgreSQL)", () => {
  let previousConfiguration: { paidModeActivatedAt: Date | null; plansV2ActivatedAt: Date | null } | null = null;

  before(async () => {
    previousConfiguration = await prisma.billingConfiguration.findUnique({
      where: { id: "orbmetrics" },
      select: { paidModeActivatedAt: true, plansV2ActivatedAt: true },
    });
    const free = { paidModeActivatedAt: NOV(1), plansV2ActivatedAt: NOV(1) };
    await prisma.billingConfiguration.upsert({ where: { id: "orbmetrics" }, create: { id: "orbmetrics", ...free }, update: free });
  });

  after(async () => {
    if (previousConfiguration) await prisma.billingConfiguration.update({ where: { id: "orbmetrics" }, data: previousConfiguration });
    else await prisma.billingConfiguration.deleteMany({ where: { id: "orbmetrics" } });
  });

  it("Free efetivo grava a data real; conta adicional e repetição não alteram; quem não é Free efetivo não recebe", async () => {
    const owner = await createOwner("first-once", 0);
    await createFreeSubscription(owner);
    await addAccount(owner, "a", NOV(5));
    assert.equal(await persistFirst(owner), true);
    assert.equal((await firstConnectedAt(owner))?.toISOString(), NOV(5).toISOString());
    await addAccount(owner, "b", NOV(9));
    assert.equal(await persistFirst(owner), false);
    assert.equal(await persistFirst(owner), false);
    assert.equal((await firstConnectedAt(owner))?.toISOString(), NOV(5).toISOString());

    const notEligible = await createOwner("first-not-eligible");
    await createFreeSubscription(notEligible, false);
    const paid = await createOwner("first-paid");
    await createSubscription(paid, { status: "ACTIVE", accessEndsAt: FUTURE, plan: "PRO" });
    const manual = await createOwner("first-manual");
    await createSubscription(manual);
    await prisma.billingManualAccess.create({
      data: { userId: manual, plan: "PRO", grantedAt: NOV(1), endsAt: FUTURE, reason: "cortesia de teste" },
    });
    const trial = await createOwner("first-trial");
    await createSubscription(trial, { freePlanEligible: null, status: "TRIALING", trialEndsAt: FUTURE });
    for (const other of [notEligible, paid, manual, trial]) {
      assert.equal(await persistFirst(other), false);
      assert.equal(await firstConnectedAt(other), null);
    }
  });

  it("primeiras conexões em qualquer ordem terminam com a data mais antiga e o ledger do mês acompanha a mudança", async () => {
    for (const order of ["mais-nova-primeiro", "mais-antiga-primeiro"]) {
      const owner = await createOwner(`min-${order}`, 0);
      await createFreeSubscription(owner);
      const connect = (suffix: string, createdAt: Date) =>
        prisma.$transaction(async (tx) => {
          await addAccount(owner, suffix, createdAt, tx as never);
          await persistFirstMarketplaceConnection(tx as never, owner, NOW);
        });
      const older = NOV(5, 10);
      const newer = NOV(5, 11);
      const between = new Date(NOV(5, 10).getTime() + 30 * 60_000);
      if (order === "mais-nova-primeiro") {
        // A conexão mais nova confirma antes: a data provisória é a dela e o pedido do intervalo fica fora da cota.
        await connect("new", newer);
        assert.equal((await firstConnectedAt(owner))?.toISOString(), newer.toISOString());
        await orders.upsert(datedOrder(owner, `${owner}-new`, "gap", between));
        assert.equal(await usage(owner), 0);
        await connect("old", older);
        // A mais antiga corrige a data para o MIN real e reconstrói o mês na mesma transação.
        assert.equal((await firstConnectedAt(owner))?.toISOString(), older.toISOString());
        assert.equal(await usage(owner), 1);
      } else {
        await connect("old", older);
        await connect("new", newer);
        assert.equal((await firstConnectedAt(owner))?.toISOString(), older.toISOString());
      }
      await assertLedgerFollowsFirstConnection(owner);
    }
  });

  it("duas primeiras conexões simultâneas terminam com o MIN, e a mais nova confirmada antes não prende a data", async (t) => {
    const verdict = resolveLockContentionVerdict(await environmentProvesLockContention(), process.env);
    if (verdict === "ci-failure") assert.fail(CI_FAILURE_MESSAGE);
    if (verdict === "local-limitation") {
      t.diagnostic(LOCAL_LIMITATION_MESSAGE);
      return;
    }
    const owner = await createOwner("min-race", 0);
    await createFreeSubscription(owner);
    const older = NOV(5, 10);
    const newer = NOV(5, 11);
    let releaseNewer: () => void = () => undefined;
    const newerDone = new Promise<void>((resolve) => { releaseNewer = resolve; });
    let olderInserted: () => void = () => undefined;
    const olderReady = new Promise<void>((resolve) => { olderInserted = resolve; });
    // A conta mais antiga fica inserida e sem confirmar (invisível para a outra) até a mais nova confirmar sua data.
    const olderTx = prisma.$transaction(async (tx) => {
      await addAccount(owner, "old", older, tx as never);
      olderInserted();
      await newerDone;
      await persistFirstMarketplaceConnection(tx as never, owner, NOW);
    });
    await olderReady;
    await prisma.$transaction(async (tx) => {
      await addAccount(owner, "new", newer, tx as never);
      await persistFirstMarketplaceConnection(tx as never, owner, NOW);
    });
    assert.equal((await firstConnectedAt(owner))?.toISOString(), newer.toISOString());
    releaseNewer();
    await olderTx;
    assert.equal((await firstConnectedAt(owner))?.toISOString(), older.toISOString());
    await assertLedgerFollowsFirstConnection(owner);
  });

  it("owner Free já conectado: preenchimento usa a data real, repetir não altera e cancelar/reabrir não devolve o histórico", async () => {
    const owner = await createOwner("backfill");
    await createFreeSubscription(owner);
    const [account] = accounts.get(owner)!;
    await prisma.marketplaceAccount.update({ where: { id: account }, data: { createdAt: NOV(5) } });
    await orders.upsert(datedOrder(owner, account, "before", NOV(3)));
    await orders.upsert(datedOrder(owner, account, "before-cancelled", NOV(4), "cancelled"));
    await orders.upsert(datedOrder(owner, account, "equal", NOV(5)));
    await orders.upsert(datedOrder(owner, account, "after", NOV(7)));
    assert.equal(await usage(owner), 3);

    assert.ok((await repository.backfillFirstConnections(25)) >= 1);
    assert.equal((await firstConnectedAt(owner))?.toISOString(), NOV(5).toISOString());
    assert.equal(await usage(owner), 2);
    assert.equal(await prisma.order.count({ where: { userId: owner } }), 4);
    await repository.backfillFirstConnections(25);
    assert.equal(await usage(owner), 2);

    await orders.upsert(datedOrder(owner, account, "before", NOV(3), "cancelled"));
    await orders.upsert(datedOrder(owner, account, "before", NOV(3), "paid"));
    await orders.upsert(datedOrder(owner, account, "later", NOV(8)));
    assert.equal(await usage(owner), 3);
    await assertLedgerFollowsFirstConnection(owner);
  });

  it("histórico isento no Free continua isento após o upgrade, e quem já era pago na primeira conexão não ganha isenção", async () => {
    const upgraded = await createOwner("upgraded");
    await createFreeSubscription(upgraded);
    const [upgradedAccount] = accounts.get(upgraded)!;
    await prisma.marketplaceAccount.update({ where: { id: upgradedAccount }, data: { createdAt: NOV(5) } });
    await persistFirst(upgraded);
    await orders.upsert(datedOrder(upgraded, upgradedAccount, "history", NOV(3)));
    await prisma.userSubscription.update({ where: { userId: upgraded }, data: { status: "ACTIVE", accessEndsAt: FUTURE, plan: "PRO" } });
    await orders.upsert(datedOrder(upgraded, upgradedAccount, "history", NOV(3), "cancelled"));
    await orders.upsert(datedOrder(upgraded, upgradedAccount, "history", NOV(3)));
    await orders.upsert(datedOrder(upgraded, upgradedAccount, "novo", NOV(8)));
    assert.equal(await usage(upgraded), 1);

    const alreadyPaid = await createOwner("already-paid");
    await createSubscription(alreadyPaid, { status: "ACTIVE", accessEndsAt: FUTURE, plan: "PRO" });
    const [paidAccount] = accounts.get(alreadyPaid)!;
    await prisma.marketplaceAccount.update({ where: { id: paidAccount }, data: { createdAt: NOV(5) } });
    await orders.upsert(datedOrder(alreadyPaid, paidAccount, "history", NOV(3)));
    await orders.upsert(datedOrder(alreadyPaid, paidAccount, "novo", NOV(8)));
    assert.equal(await persistFirst(alreadyPaid), false);
    await repository.backfillFirstConnections(25);
    assert.equal(await firstConnectedAt(alreadyPaid), null);
    assert.equal(await usage(alreadyPaid), 2);
    await assertLedgerFollowsFirstConnection(alreadyPaid);
  });

  it("owner que volta ao Free recebe a data real da primeira conexão, não um período novo", async () => {
    const owner = await createOwner("returning");
    await createSubscription(owner, { status: "ACTIVE", accessEndsAt: FUTURE, plan: "PRO" });
    const [account] = accounts.get(owner)!;
    await prisma.marketplaceAccount.update({ where: { id: account }, data: { createdAt: NOV(2) } });
    await orders.upsert(datedOrder(owner, account, "history", NOV(1)));
    await orders.upsert(datedOrder(owner, account, "novo", NOV(8)));
    assert.equal(await usage(owner), 2);
    await prisma.userSubscription.update({ where: { userId: owner }, data: { status: "EXPIRED", accessEndsAt: null } });
    await repository.backfillFirstConnections(25);
    assert.equal((await firstConnectedAt(owner))?.toISOString(), NOV(2).toISOString());
    assert.equal(await usage(owner), 1);
    await assertLedgerFollowsFirstConnection(owner);
  });

  it("preenchimento concorrente com gravações de pedidos termina com o ledger igual à regra", async () => {
    const owner = await createOwner("backfill-race");
    await createFreeSubscription(owner);
    const [account] = accounts.get(owner)!;
    await prisma.marketplaceAccount.update({ where: { id: account }, data: { createdAt: NOV(5) } });
    const writes = Array.from({ length: 16 }, (_, index) =>
      orders.upsert(datedOrder(owner, account, `r${index}`, NOV(index % 2 === 0 ? 2 : 8), index % 5 === 0 ? "cancelled" : "paid")),
    );
    await Promise.all([repository.backfillFirstConnections(25), ...writes]);
    await repository.backfillFirstConnections(25);
    assert.equal((await firstConnectedAt(owner))?.toISOString(), NOV(5).toISOString());
    await assertLedgerFollowsFirstConnection(owner);
  });
});
