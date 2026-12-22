import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AdsAuditRunKind, AdsAuditRunStatus, Marketplace, Prisma } from "@prisma/client";
import { AdsSnapshotRepository } from "@orbmetrics/core/snapshots/ads-snapshot.repository";

const date = new Date("2026-08-12T00:00:00.000Z");
const nextDate = new Date("2026-08-13T00:00:00.000Z");

function daily(overrides: Record<string, unknown> = {}) {
  return {
    marketplaceAccountId: "account-1", userId: "user-1", marketplace: Marketplace.MERCADO_LIVRE,
    date, adSpend: 10, clicks: 5, prints: 100, ctr: 0.05, cpc: 2, acos: 25,
    roas: 4, cvr: 0.2, directAmount: 30, indirectAmount: 10, totalAmount: 40,
    organicUnitsAmount: 5, sov: 0.4, ...overrides,
  } as any;
}

function campaign(overrides: Record<string, unknown> = {}) {
  return {
    ...daily(), campaignId: "campaign-1", campaignName: "Campaign", status: "active",
    acosTarget: null, unitsQuantity: 3, strategy: null, budget: null, roasTarget: null,
    organicUnitsQuantity: 1, organicItemsQuantity: 1, advertisingItemsQuantity: 2,
    ...overrides,
  } as any;
}

function item(overrides: Record<string, unknown> = {}) {
  return {
    ...daily(), itemId: "MLB1", campaignId: "campaign-1", unitsQuantity: 3,
    organicUnitsQuantity: 1, organicItemsQuantity: 1, advertisingItemsQuantity: 2,
    ...overrides,
  } as any;
}

describe("AdsSnapshotRepository | persistência e leitura", () => {
  it("ignora batches vazios e faz upsert dos três níveis", async () => {
    const calls: Array<{ target: string; args: any }> = [];
    const model = (target: string) => ({
      upsert: async (args: any) => calls.push({ target, args }),
    });
    const repository = new AdsSnapshotRepository({
      dailyAdSnapshot: model("daily"),
      dailyAdCampaignSnapshot: model("campaign"),
      dailyAdItemSnapshot: model("item"),
    } as never);
    await repository.upsertMany([]);
    await repository.upsertManyCampaigns([]);
    await repository.upsertManyItems([]);
    await repository.upsertMany([daily()]);
    await repository.upsertManyCampaigns([campaign()]);
    await repository.upsertManyItems([item()]);
    assert.deepEqual(calls.map((call) => call.target), ["daily", "campaign", "item"]);
    assert.equal(calls[0]?.args.update.adSpend, 10);
    assert.equal(calls[1]?.args.update.campaignName, "Campaign");
    assert.equal(calls[2]?.args.update.totalAmount, 40);
  });

  it("aplica escopo por contas, marketplace ou global nas leituras", async () => {
    const where: any[] = [];
    const findMany = async (args: any) => { where.push(args); return [daily()]; };
    const repository = new AdsSnapshotRepository({
      dailyAdSnapshot: { findMany, deleteMany: async (args: any) => where.push(args) },
      dailyAdCampaignSnapshot: { findMany },
      dailyAdItemSnapshot: { findMany },
    } as never);
    assert.equal((await repository.getByUserId("user-1", { accountIds: ["account-1"], dateFrom: date, dateTo: nextDate })).length, 1);
    await repository.getByUserId("user-1", { marketplace: Marketplace.MERCADO_LIVRE, dateFrom: date, dateTo: nextDate });
    await repository.getByAccountId("account-1", { dateFrom: date, dateTo: nextDate });
    await repository.getCampaignsByUserId("user-1", { campaignId: "c1", dateFrom: date, dateTo: nextDate });
    await repository.getLatestCampaignsByUserId("user-1", "c1", {});
    await repository.getItemsByUserId("user-1", { dateFrom: date, dateTo: nextDate });
    await repository.deleteOlderThan(date);
    assert.deepEqual(where[0].where.marketplaceAccountId, { in: ["account-1"] });
    assert.equal(where[1].where.marketplace, Marketplace.MERCADO_LIVRE);
    assert.deepEqual(where[3].where.campaignId, "c1");
    assert.deepEqual(where[4].distinct, ["marketplaceAccountId"]);
  });

  it("agrega campanhas por conta e usa diário apenas sem fonte canônica", async () => {
    const repository = new AdsSnapshotRepository({
      dailyAdCampaignSnapshot: {
        findMany: async () => [
          campaign({ campaignId: "c1", adSpend: 10, clicks: 5, prints: 100, totalAmount: 40, cvr: 0.2, sov: 0.4 }),
          campaign({ campaignId: "c2", adSpend: 30, clicks: 15, prints: 300, totalAmount: 60, cvr: 0.4, sov: 0.8 }),
        ],
      },
      dailyAdSnapshot: {
        findMany: async () => [daily({ adSpend: 999 }), daily({ marketplaceAccountId: "account-2", adSpend: 5, clicks: 0, prints: 0, totalAmount: 0 })],
      },
    } as never);
    const result = await repository.getDailyAccountRollupsByAccountId("account-1", { dateFrom: date, dateTo: date });
    assert.equal(result.length, 2);
    assert.deepEqual(
      { source: result[0]?.source, spend: result[0]?.adSpend, ctr: result[0]?.ctr, cpc: result[0]?.cpc, acos: result[0]?.acos, roas: result[0]?.roas, cvr: result[0]?.cvr, sov: result[0]?.sov },
      { source: "campaigns", spend: 40, ctr: 0.05, cpc: 2, acos: 40, roas: 2.5, cvr: 0.35, sov: 0.7 },
    );
    assert.equal(result[1]?.source, "daily");
  });

  it("usa o diário autoritativo da Shopee também no leitor por conta", async () => {
    const repository = new AdsSnapshotRepository({
      dailyAdCampaignSnapshot: {
        findMany: async () => [
          campaign({
            marketplace: Marketplace.SHOPEE,
            adSpend: 888,
            clicks: 8,
            prints: 80,
            totalAmount: 160,
          }),
        ],
      },
      dailyAdSnapshot: {
        findMany: async () => [
          daily({
            marketplace: Marketplace.SHOPEE,
            adSpend: 20,
            clicks: 10,
            prints: 100,
            ctr: 0.1,
            cpc: 2,
            acos: 20,
            roas: 5,
            cvr: 0.4,
            directAmount: 100,
            indirectAmount: 0,
            totalAmount: 100,
          }),
        ],
      },
    } as never);

    const result = await repository.getDailyAccountRollupsByAccountId(
      "account-1",
      { dateFrom: date, dateTo: date },
    );

    assert.equal(result.length, 1);
    assert.equal(result[0]?.source, "daily");
    assert.equal(result[0]?.marketplace, Marketplace.SHOPEE);
    assert.equal(result[0]?.adSpend, 20);
    assert.equal(result[0]?.totalAmount, 100);
  });

  it("consolida Mercado Livre por campanhas e Shopee pelo diário", async () => {
    const repository = new AdsSnapshotRepository({
      $queryRaw: async () => [
        {
          ...campaign({
            marketplaceAccountId: "account-ml",
            adSpend: 10,
            clicks: 10,
            prints: 100,
            cvr: 0.2,
            directAmount: 50,
            indirectAmount: 0,
            totalAmount: 50,
          }),
          source: "campaigns",
        },
        {
          ...daily({
            marketplaceAccountId: "account-ml",
            adSpend: 999,
            totalAmount: 999,
          }),
          source: "daily",
        },
        {
          ...campaign({
            marketplaceAccountId: "account-shopee",
            marketplace: Marketplace.SHOPEE,
            adSpend: 888,
            totalAmount: 888,
          }),
          source: "campaigns",
        },
        {
          ...daily({
            marketplaceAccountId: "account-shopee",
            marketplace: Marketplace.SHOPEE,
            adSpend: 20,
            clicks: 10,
            prints: 100,
            cvr: 0.4,
            directAmount: 100,
            indirectAmount: 0,
            totalAmount: 100,
          }),
          source: "daily",
        },
      ],
    } as never);

    const summary = await repository.getSummary("user-1", {
      dateFrom: date,
      dateTo: date,
    });

    assert.deepEqual(summary, {
      totalCost: 30,
      totalClicks: 20,
      totalPrints: 200,
      avgAcos: 20,
      avgRoas: 5,
      avgCvr: 0.3,
      totalDirectAmount: 150,
      totalIndirectAmount: 0,
      totalAmount: 150,
    });
  });

  it("calcula resumo consolidado inclusive sem receita ou cliques", async () => {
    const repository = new AdsSnapshotRepository({ $queryRaw: async () => [
      { ...daily(), source: "daily" },
      { ...daily({ marketplaceAccountId: "account-2", adSpend: 0, clicks: 0, prints: 0, directAmount: 0, indirectAmount: 0, totalAmount: 0, cvr: 0 }), source: "daily" },
    ] } as never);
    const result = await repository.getSummary("user-1", { dateFrom: date, dateTo: date });
    assert.deepEqual(result, {
      totalCost: 10, totalClicks: 5, totalPrints: 100, avgAcos: 25, avgRoas: 4,
      avgCvr: 0.2, totalDirectAmount: 30, totalIndirectAmount: 10, totalAmount: 40,
    });
    const empty = new AdsSnapshotRepository({ $queryRaw: async () => [] } as never);
    assert.deepEqual(await empty.getSummary("user-1", { dateFrom: date, dateTo: date }), {
      totalCost: 0, totalClicks: 0, totalPrints: 0, avgAcos: 0, avgRoas: 0,
      avgCvr: 0, totalDirectAmount: 0, totalIndirectAmount: 0, totalAmount: 0,
    });
    assert.deepEqual(await empty.getDailyAccountRollupsByUserId("user-1", { accountIds: [], dateFrom: date, dateTo: date }), []);
  });

  it("resume campanhas e itens com métricas opcionais ausentes", async () => {
    const rows = [
      { adSpend: 10, clicks: 2, prints: 20, directAmount: 30, indirectAmount: 5, totalAmount: 35,
        unitsQuantity: 2, organicUnitsQuantity: 1, organicUnitsAmount: 4, organicItemsQuantity: 1, advertisingItemsQuantity: 2 },
      { adSpend: 1, clicks: 1, prints: 5, directAmount: 2, indirectAmount: 0, totalAmount: 2 },
    ];
    const repository = new AdsSnapshotRepository({
      dailyAdCampaignSnapshot: { findMany: async () => rows },
      dailyAdItemSnapshot: { findMany: async () => rows },
    } as never);
    const expected = { rowCount: 2, cost: 11, clicks: 3, prints: 25, directAmount: 32, indirectAmount: 5,
      totalAmount: 37, unitsQuantity: 2, organicUnitsQuantity: 1, organicUnitsAmount: 4,
      organicItemsQuantity: 1, advertisingItemsQuantity: 2 };
    assert.deepEqual(await repository.getCampaignSummaryByAccountAndDate("account-1", date), expected);
    assert.deepEqual(await repository.getItemSummaryByAccountAndDate("account-1", date), expected);
  });

  it("reconstrói total diário removendo legado antes de criar os rollups", async () => {
    const operations: string[] = [];
    const repository = new AdsSnapshotRepository({
      dailyAdCampaignSnapshot: { findMany: async () => [campaign()] },
      dailyAdSnapshot: {
        deleteMany: () => (async () => { operations.push("delete"); return { count: 1 }; })(),
        createMany: () => (async () => { operations.push("create"); return { count: 1 }; })(),
      },
      $transaction: async (promises: Promise<unknown>[]) => Promise.all(promises),
    } as never);
    assert.equal(await repository.rebuildAccountDailyTotalsFromCampaigns({ marketplaceAccountId: "account-1", userId: "user-1", marketplace: Marketplace.MERCADO_LIVRE, dateFrom: date, dateTo: date }), 1);
    assert.deepEqual(operations, ["delete", "create"]);

    const emptyOps: string[] = [];
    const empty = new AdsSnapshotRepository({
      dailyAdCampaignSnapshot: { findMany: async () => [] },
      dailyAdSnapshot: { deleteMany: () => (async () => { emptyOps.push("delete"); })(), createMany: () => { throw new Error("must not create"); } },
      $transaction: async (promises: Promise<unknown>[]) => Promise.all(promises),
    } as never);
    assert.equal(await empty.rebuildAccountDailyTotalFromCampaigns({ marketplaceAccountId: "account-1", userId: "user-1", marketplace: Marketplace.MERCADO_LIVRE, date }), undefined);
    assert.deepEqual(emptyOps, ["delete"]);
  });

  it("normaliza métricas nulas e razões zeradas no rollup canônico", () => {
    const internal = new AdsSnapshotRepository({} as never) as any;
    const row = {
      userId: "u", marketplaceAccountId: "a", marketplace: Marketplace.MERCADO_LIVRE, date,
      adSpend: null, clicks: null, prints: null, directAmount: null, indirectAmount: null,
      totalAmount: null, organicUnitsAmount: null, sov: null, cvr: null,
    };
    const rollups = internal.resolveAccountRollups([row, row], []);
    assert.equal(rollups.length, 1);
    assert.deepEqual(rollups[0], {
      userId: "u", marketplaceAccountId: "a", marketplace: Marketplace.MERCADO_LIVRE, date,
      adSpend: 0, clicks: 0, prints: 0, ctr: 0, cpc: 0, acos: 0, roas: 0, cvr: 0,
      directAmount: 0, indirectAmount: 0, totalAmount: 0, organicUnitsAmount: 0, sov: 0,
      source: "campaigns",
    });
    assert.deepEqual(internal.toDailySnapshotData(rollups[0]), {
      marketplaceAccountId: "a", userId: "u", marketplace: Marketplace.MERCADO_LIVRE, date,
      adSpend: 0, clicks: 0, prints: 0, ctr: 0, cpc: 0, acos: 0, roas: 0, cvr: 0,
      directAmount: 0, indirectAmount: 0, totalAmount: 0, organicUnitsAmount: 0, sov: 0,
    });
  });

  it("cobre filtros opcionais ausentes e marketplace no rollup SQL", async () => {
    const calls: any[] = [];
    const repository = new AdsSnapshotRepository({
      $queryRaw: async (query: unknown) => { calls.push(query); return []; },
      dailyAdCampaignSnapshot: { findMany: async (args: any) => { calls.push(args); return []; } },
    } as never);
    assert.deepEqual(await repository.getDailyAccountRollupsByUserId("u", {
      marketplace: Marketplace.SHOPEE, dateFrom: date, dateTo: nextDate,
    }), []);
    assert.deepEqual(await repository.getCampaignsByUserId("u", {
      dateFrom: date, dateTo: nextDate,
    }), []);
    assert.equal(calls.length, 2);
  });

  it("repete conflitos de promoção e propaga falha comum", async () => {
    const conflict = new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "test" });
    let attempts = 0;
    const repository = new AdsSnapshotRepository({
      $transaction: async (operation: (tx: unknown) => unknown) => {
        attempts += 1;
        if (attempts < 3) throw conflict;
        return operation({});
      },
    } as never);
    assert.equal(await (repository as any).withPromotionTransactionRetry(async () => "ok"), "ok");
    assert.equal(attempts, 3);
    const fatalError = new Error("fatal");
    const fatal = new AdsSnapshotRepository({ $transaction: async () => { throw fatalError; } } as never);
    await assert.rejects((fatal as any).withPromotionTransactionRetry(async () => "x"), (error: unknown) => error === fatalError);
  });
});

describe("AdsSnapshotRepository | lifecycle de auditoria", () => {
  it("recupera run por ID somente dentro do escopo", async () => {
    const valid = new AdsSnapshotRepository({ adsAuditRun: { findFirst: async () => ({ id: "run-1" }) } } as never);
    assert.equal((await valid.getOrCreateAuditRun({ id: "run-1", marketplaceAccountId: "account-1", kind: AdsAuditRunKind.CAMPAIGN, dateFrom: date, dateTo: date })).id, "run-1");
    const missing = new AdsSnapshotRepository({ adsAuditRun: { findFirst: async () => null } } as never);
    await assert.rejects(missing.getOrCreateAuditRun({ id: "run-1", marketplaceAccountId: "account-1", kind: AdsAuditRunKind.CAMPAIGN, dateFrom: date, dateTo: date }), /não pertence ao escopo/);
  });

  it("reutiliza run ativo, vincula falha manual ou cria um novo", async () => {
    const execute = async (active: any, manualFailureId?: string) => {
      const actions: string[] = [];
      const tx = {
        $queryRaw: async () => actions.push("lock"),
        adsAuditRun: {
          findFirst: async () => active,
          update: async ({ data }: any) => { actions.push("update"); return { ...active, ...data }; },
          create: async ({ data }: any) => { actions.push("create"); return { id: "new", ...data }; },
        },
      };
      const repository = new AdsSnapshotRepository({ $transaction: async (fn: any) => fn(tx) } as never);
      return { result: await repository.getOrCreateAuditRun({ marketplaceAccountId: "account-1", kind: AdsAuditRunKind.CAMPAIGN, dateFrom: date, dateTo: date, manualFailureId }), actions };
    };
    assert.deepEqual((await execute({ id: "active", manualFailureId: "existing" })).actions, ["lock"]);
    assert.deepEqual((await execute({ id: "active", manualFailureId: null }, "failure-1")).actions, ["lock", "update"]);
    assert.deepEqual((await execute(null)).actions, ["lock", "create"]);
  });

  it("staging de item atualiza checksum apenas na página final", async () => {
    const updates: any[] = [];
    const staged = [{ id: "stage", runId: "run", createdAt: new Date(), ...item() }];
    const tx = {
      adsAuditItemStage: { deleteMany: async () => undefined, createMany: async () => undefined, findMany: async () => staged },
      adsAuditRun: { update: async ({ data }: any) => { updates.push(data); return data; } },
    };
    const repository = new AdsSnapshotRepository({ $transaction: async (fn: any) => fn(tx) } as never);
    await repository.stageItemAuditPage("run", [item()], 10);
    assert.equal(updates.length, 1);
    assert.equal(updates[0].status, AdsAuditRunStatus.FETCHING);
    updates.length = 0;
    await repository.stageItemAuditPage("run", [], null);
    assert.equal(typeof updates[1].expectedChecksum, "string");
  });

  it("reivindica, libera, agenda retry e falha com ownership", async () => {
    let updateCount = 1;
    const updates: any[] = [];
    const repository = new AdsSnapshotRepository({
      adsAuditRun: {
        updateMany: async (args: any) => { updates.push(args); return { count: updateCount }; },
        findUnique: async () => ({ checkCount: 3 }),
      },
    } as never);
    assert.equal(await repository.claimAuditRun("run", "worker", date), true);
    await repository.releaseAuditRun("run", "worker");
    assert.equal(await repository.markAuditRunRetryWait("run", "worker"), 3);
    await repository.markAuditRunFailed("run");
    updateCount = 0;
    assert.equal(await repository.claimAuditRun("run", "other", date), false);
    assert.equal(await repository.markAuditRunRetryWait("run", "other"), null);
    assert.equal(updates.length, 6);
  });

  it("remove runs abandonados em lote e retorna cedo sem candidatos", async () => {
    const empty = new AdsSnapshotRepository({ adsAuditRun: { findMany: async () => [], deleteMany: async () => { throw new Error("must not delete"); } } } as never);
    assert.equal(await empty.deleteAbandonedAuditRuns(date, 10), 0);
    const repository = new AdsSnapshotRepository({ adsAuditRun: { findMany: async () => [{ id: "a" }, { id: "b" }], deleteMany: async () => ({ count: 2 }) } } as never);
    assert.equal(await repository.deleteAbandonedAuditRuns(date, 10), 2);
  });

  it("promove itens atomicamente e valida o checksum canônico", async () => {
    const staged = [{ id: "stage", runId: "run", createdAt: new Date(), ...item() }];
    const checksum = (new AdsSnapshotRepository({} as never) as any).checksumItemRows(staged);
    let canonical: any[] = [];
    const run = { id: "run", marketplaceAccountId: "account-1", dateFrom: date, dateTo: date, status: AdsAuditRunStatus.READY_TO_PROMOTE, expectedChecksum: checksum };
    const tx = {
      $queryRaw: async () => [],
      adsAuditRun: { findUnique: async () => run, update: async ({ data }: any) => ({ ...run, ...data }) },
      adsAuditItemStage: { findMany: async () => staged },
      dailyAdItemSnapshot: {
        deleteMany: async () => { canonical = []; },
        createMany: async ({ data }: any) => { canonical = data; },
        findMany: async () => canonical,
      },
    };
    const repository = new AdsSnapshotRepository({ $transaction: async (fn: any) => fn(tx) } as never);
    const promoted = await repository.promoteItemAuditRun("run");
    assert.equal(promoted.status, AdsAuditRunStatus.COMPLETED);
    assert.equal(promoted.actualChecksum, checksum);
  });

  it("protege promoção ausente, já concluída, não pronta e checksum divergente", async () => {
    const runWith = (run: any, canonical: any[] = []) => new AdsSnapshotRepository({
      $transaction: async (fn: any) => fn({
        $queryRaw: async () => [], adsAuditRun: { findUnique: async () => run, update: async ({ data }: any) => ({ ...run, ...data }) },
        adsAuditItemStage: { findMany: async () => [] },
        dailyAdItemSnapshot: { deleteMany: async () => undefined, findMany: async () => canonical },
      }),
    } as never);
    await assert.rejects(runWith(null).promoteItemAuditRun("missing"), /não encontrado/);
    const completed = { id: "done", status: AdsAuditRunStatus.COMPLETED };
    assert.equal(await runWith(completed).promoteItemAuditRun("done"), completed);
    await assert.rejects(runWith({ id: "run", status: AdsAuditRunStatus.FETCHING }).promoteItemAuditRun("run"), /não está pronto/);
    await assert.rejects(runWith({ id: "run", marketplaceAccountId: "a", dateFrom: date, dateTo: date, status: AdsAuditRunStatus.READY_TO_PROMOTE, expectedChecksum: "wrong" }).promoteItemAuditRun("run"), /Checksum inválido/);
  });
});
