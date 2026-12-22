import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { SnapshotService } from "@orbmetrics/core/snapshots/snapshot.service";
import type {
  UpsertDailyRevenueData,
  UpsertItemPerformanceData,
  DailySalesByStateData,
} from "@orbmetrics/core/snapshots/interfaces/i-snapshot.repository";
import type { ActiveMarketplaceReturnRow } from "@orbmetrics/core/post-purchase/post-purchase.repository";

interface SnapshotOrder {
  id: string;
  externalId: string;
  status: string;
  dateCreated: Date;
  dateClosed: Date | null;
  totalAmount: number;
  shippingCost?: number;
  shippingCostSyncedAt?: Date | null;
  financialSyncedAt?: Date | null;
  marketplaceFeeAmount?: number | null;
  marketplaceAccountId?: string;
  marketplace?: Marketplace;
  orderItems: Array<{
    itemId?: string;
    unitPrice?: number;
    quantity?: number;
    saleFee?: number;
  }>;
  destinationStateCode?: string | null;
}

class SnapshotBuildCacheFake {
  readonly values = new Map<string, unknown>();
  readonly acquired: Array<{ key: string; token: string; ttlSeconds: number }> =
    [];
  readonly released: Array<{ key: string; token: string }> = [];
  private readonly locks = new Map<string, string>();

  async incr(key: string): Promise<number> {
    const next = Number(this.values.get(key) ?? 0) + 1;
    this.values.set(key, next);
    return next;
  }

  async get<T>(key: string): Promise<T | null> {
    return (this.values.get(key) as T | undefined) ?? null;
  }

  async setPersistent(key: string, value: unknown): Promise<void> {
    this.values.set(key, value);
  }

  async setIfAbsentRaw(
    key: string,
    token: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    if (this.locks.has(key)) return false;
    this.locks.set(key, token);
    this.acquired.push({ key, token, ttlSeconds });
    return true;
  }

  async expireIfMatchesRaw(key: string, token: string): Promise<boolean> {
    return this.locks.get(key) === token;
  }

  async deleteIfMatchesRaw(key: string, token: string): Promise<boolean> {
    if (this.locks.get(key) !== token) return false;
    this.locks.delete(key);
    this.released.push({ key, token });
    return true;
  }
}

function buildOrder(input: Partial<SnapshotOrder> = {}): SnapshotOrder {
  return {
    id: input.externalId ?? "order-1",
    externalId: "order-1",
    status: "paid",
    dateCreated: new Date("2026-01-02T12:00:00.000Z"),
    dateClosed: new Date("2026-01-02T12:05:00.000Z"),
    totalAmount: 100,
    orderItems: [{ itemId: "MLB-1", unitPrice: 100, quantity: 1 }],
    ...input,
  };
}

function activeReturn(
  input: Partial<ActiveMarketplaceReturnRow> & { orderExternalId: string },
): ActiveMarketplaceReturnRow {
  return {
    orderExternalId: input.orderExternalId,
    itemId: input.itemId ?? null,
    variationId: input.variationId ?? null,
    contextType: input.contextType ?? null,
    totalQuantity: input.totalQuantity ?? null,
    returnQuantity: input.returnQuantity ?? null,
  };
}

function createSnapshotHarness(
  orders: SnapshotOrder[],
  returns: ActiveMarketplaceReturnRow[] = [],
) {
  const revenueBatches: UpsertDailyRevenueData[][] = [];
  const itemReplacements: Array<{
    marketplaceAccountId: string;
    data: UpsertItemPerformanceData[];
  }> = [];
  const stateReplacements: Array<{
    marketplaceAccountId: string;
    data: DailySalesByStateData[];
  }> = [];
  const staleScopes: unknown[][] = [];
  const cache = new SnapshotBuildCacheFake();

  const service = new SnapshotService(
    {
      upsertDailyRevenue: async (data: UpsertDailyRevenueData[]) => {
        revenueBatches.push(data);
      },
      replaceItemPerformanceSales: async (
        marketplaceAccountId: string,
        data: UpsertItemPerformanceData[],
      ) => {
        itemReplacements.push({ marketplaceAccountId, data });
      },
      findItemRegisteredCosts: async () => new Map(),
      replaceItemSalesCosts: async () => undefined,
      replaceDailySalesByState: async (
        marketplaceAccountId: string,
        data: DailySalesByStateData[],
      ) => {
        stateReplacements.push({ marketplaceAccountId, data });
      },
    } as never,
    {} as never,
    {
      findByMarketplaceAccountId: async () => orders,
    } as never,
    {
      findById: async () => ({
        id: "account-1",
        userId: "user-1",
        marketplace: Marketplace.MERCADO_LIVRE,
        externalId: "seller-1",
        advertiserId: null,
        advertiserSiteId: null,
      }),
    } as never,
    {
      findById: async () => ({
        id: "user-1",
        timezone: "America/Sao_Paulo",
      }),
    } as never,
    {
      findActiveReturnsForAccount: async () => returns,
    } as never,
    {
      markStaleForMonths: async (scopes: unknown[]) => {
        staleScopes.push(scopes);
      },
    } as never,
    cache as never,
    { createTaxAmountResolver: async () => () => 0 } as never,
  );

  return {
    service,
    cache,
    revenueBatches,
    itemReplacements,
    staleScopes,
    stateReplacements,
  };
}

function revenueByDate(rows: UpsertDailyRevenueData[]) {
  return new Map(rows.map((row) => [row.date.toISOString().slice(0, 10), row]));
}

describe("SNAP-001/003 | agregação diária de snapshots", () => {
  it("usa dateClosed no dia local e dateCreated somente como fallback", async () => {
    const harness = createSnapshotHarness([
      buildOrder({
        externalId: "before-midnight",
        dateCreated: new Date("2026-01-09T12:00:00.000Z"),
        dateClosed: new Date("2026-01-02T02:59:59.000Z"),
        totalAmount: 999,
        orderItems: [
          { itemId: "MLB-A", unitPrice: 100, quantity: 2 },
          { itemId: "MLB-B", unitPrice: 50, quantity: 1 },
        ],
      }),
      buildOrder({
        externalId: "after-midnight",
        dateClosed: new Date("2026-01-02T03:00:00.000Z"),
        totalAmount: 400,
        orderItems: [{ itemId: "MLB-C", unitPrice: 20, quantity: 2 }],
      }),
      buildOrder({
        externalId: "fallback-created",
        dateClosed: null,
        dateCreated: new Date("2026-01-03T02:30:00.000Z"),
        totalAmount: 70,
        orderItems: [],
      }),
    ]);

    await harness.service.buildSnapshotsForAccount("account-1");

    const rows = revenueByDate(harness.revenueBatches[0]!);
    assert.deepEqual(
      {
        revenue: rows.get("2026-01-01")?.revenue,
        orders: rows.get("2026-01-01")?.orders,
        units: rows.get("2026-01-01")?.totalUnits,
        avgTicket: rows.get("2026-01-01")?.avgTicket,
      },
      { revenue: 250, orders: 1, units: 3, avgTicket: 250 },
    );
    assert.deepEqual(
      {
        revenue: rows.get("2026-01-02")?.revenue,
        orders: rows.get("2026-01-02")?.orders,
        units: rows.get("2026-01-02")?.totalUnits,
        avgTicket: rows.get("2026-01-02")?.avgTicket,
      },
      { revenue: 110, orders: 2, units: 3, avgTicket: 55 },
    );

    const itemRows = harness.itemReplacements[0]!.data;
    assert.equal(
      itemRows.find((row) => row.externalId === "MLB-A")?.revenue,
      200,
    );
    assert.equal(
      itemRows.find((row) => row.externalId === "MLB-C")?.date.toISOString(),
      "2026-01-02T00:00:00.000Z",
    );
    assert.equal(itemRows.find((row) => row.externalId === "MLB-A")?.ordersCount, 1);
  });

  it("conta pedidos distintos por anúncio e dia sem confundir linhas e unidades", async () => {
    const harness = createSnapshotHarness([
      buildOrder({ externalId: "order-a", orderItems: [
        { itemId: "MLB-1", unitPrice: 10, quantity: 2 },
        { itemId: "MLB-1", unitPrice: 10, quantity: 1 },
      ] }),
      buildOrder({ externalId: "order-b", orderItems: [{ itemId: "MLB-1", unitPrice: 10, quantity: 1 }] }),
    ]);
    await harness.service.buildSnapshotsForAccount("account-1");
    const row = harness.itemReplacements[0]!.data.find((item) => item.externalId === "MLB-1");
    assert.equal(row?.ordersCount, 2);
    assert.equal(row?.soldQty, 4);
  });

  it("agrega somente vendas confirmadas com UF válida", async () => {
    const harness = createSnapshotHarness([
      buildOrder({
        externalId: "sp-1",
        destinationStateCode: "SP",
        orderItems: [{ itemId: "MLB-1", unitPrice: 50, quantity: 2 }],
      }),
      buildOrder({
        externalId: "sp-2",
        destinationStateCode: "São Paulo",
        orderItems: [{ itemId: "MLB-2", unitPrice: 25, quantity: 1 }],
      }),
      buildOrder({
        externalId: "cancelled",
        status: "cancelled",
        destinationStateCode: "RJ",
      }),
      buildOrder({ externalId: "unknown", destinationStateCode: null }),
    ]);

    await harness.service.buildSnapshotsForAccount("account-1");

    assert.deepEqual(harness.stateReplacements, [
      {
        marketplaceAccountId: "account-1",
        data: [
          {
            marketplaceAccountId: "account-1",
            userId: "user-1",
            marketplace: Marketplace.MERCADO_LIVRE,
            date: new Date("2026-01-02T00:00:00.000Z"),
            stateCode: "SP",
            revenue: 125,
            orders: 2,
            totalUnits: 3,
          },
        ],
      },
    ]);
  });
});

describe("SNAP-002/004/006 | status, devoluções e substituição", () => {
  it("separa receita, cancelamento e devolução sem dupla contagem", async () => {
    const day = new Date("2026-02-10T15:00:00.000Z");
    const harness = createSnapshotHarness(
      [
        buildOrder({ externalId: "paid", status: "paid", dateClosed: day }),
        buildOrder({
          externalId: "partial-refund",
          status: "partially_refunded",
          dateClosed: day,
          totalAmount: 50,
          orderItems: [{ itemId: "MLB-2", unitPrice: 50, quantity: 1 }],
        }),
        buildOrder({
          externalId: "cancelled",
          status: "cancelled",
          dateClosed: day,
        }),
        buildOrder({
          externalId: "processing",
          status: "payment_in_process",
          dateClosed: day,
        }),
        buildOrder({
          externalId: "cancelled-returned",
          status: "cancelled",
          dateClosed: day,
          totalAmount: 20,
          orderItems: [{ itemId: "MLB-3", unitPrice: 20, quantity: 1 }],
        }),
      ],
      [
        activeReturn({
          orderExternalId: "cancelled-returned",
          itemId: "MLB-3",
          totalQuantity: 1,
          returnQuantity: 1,
        }),
      ],
    );

    await harness.service.buildSnapshotsForAccount("account-1");

    const row = harness.revenueBatches[0]![0]!;
    assert.deepEqual(
      {
        revenue: row.revenue,
        orders: row.orders,
        units: row.totalUnits,
        cancelled: row.cancelledOrders,
        returned: row.returnedOrders,
        returnedRevenue: row.returnedRevenue,
      },
      {
        revenue: 150,
        orders: 2,
        units: 2,
        cancelled: 1,
        returned: 1,
        returnedRevenue: 20,
      },
    );
  });

  it("calcula retorno exato, fallback proporcional e limita ao GMV", async () => {
    const day = new Date("2026-03-05T15:00:00.000Z");
    const harness = createSnapshotHarness(
      [
        buildOrder({
          externalId: "exact-item",
          dateClosed: day,
          totalAmount: 999,
          orderItems: [{ itemId: "MLB-A", unitPrice: 100, quantity: 2 }],
        }),
        buildOrder({
          externalId: "proportional",
          dateClosed: day,
          orderItems: [{ itemId: "MLB-B", unitPrice: 100, quantity: 1 }],
        }),
        buildOrder({
          externalId: "capped",
          dateClosed: day,
          orderItems: [{ itemId: "MLB-C", unitPrice: 80, quantity: 1 }],
        }),
      ],
      [
        activeReturn({
          orderExternalId: "exact-item",
          itemId: "MLB-A",
          totalQuantity: 2,
          returnQuantity: 1,
        }),
        activeReturn({
          orderExternalId: "proportional",
          itemId: "unknown",
          totalQuantity: 2,
          returnQuantity: 1,
        }),
        activeReturn({
          orderExternalId: "capped",
          itemId: "MLB-C",
          totalQuantity: 1,
          returnQuantity: 99,
        }),
        activeReturn({
          orderExternalId: "capped",
          itemId: "unknown",
          totalQuantity: 1,
          returnQuantity: 1,
        }),
      ],
    );

    await harness.service.buildSnapshotsForAccount("account-1");

    const row = harness.revenueBatches[0]![0]!;
    assert.equal(row.returnedOrders, 3);
    assert.equal(row.returnedRevenue, 230);
    assert.ok(row.returnedRevenue <= row.revenue);
  });

  it("substitui vendas por item com lista vazia e libera somente o próprio lease", async () => {
    const harness = createSnapshotHarness([]);

    await harness.service.buildSnapshotsForAccount("account-1");

    assert.equal(harness.revenueBatches.length, 0);
    assert.deepEqual(harness.itemReplacements, [
      { marketplaceAccountId: "account-1", data: [] },
    ]);
    assert.deepEqual(harness.stateReplacements, [
      { marketplaceAccountId: "account-1", data: [] },
    ]);
    assert.equal(harness.staleScopes.length, 0);
    assert.equal(harness.cache.acquired.length, 1);
    assert.deepEqual(harness.cache.released, [
      {
        key: harness.cache.acquired[0]!.key,
        token: harness.cache.acquired[0]!.token,
      },
    ]);
    assert.equal(
      harness.cache.values.get("snapshot-build:v2:completed:account-1"),
      1,
    );
  });
});

describe("SnapshotService | contratos auxiliares", () => {
  it("coalesce 50 solicitações concorrentes em um único dono e alcança a revisão mais recente", async () => {
    const harness = createSnapshotHarness([]);
    let releaseFirstBuild!: () => void;
    const firstBuildGate = new Promise<void>((resolve) => {
      releaseFirstBuild = resolve;
    });
    let builds = 0;
    (harness.service as any).buildSnapshotsForAccountUnlocked = async () => {
      builds += 1;
      if (builds === 1) await firstBuildGate;
    };

    const owner = harness.service.buildSnapshotsForAccount("account-1");
    await new Promise<void>((resolve) => setImmediate(resolve));
    const contenders = Array.from({ length: 49 }, () =>
      harness.service.buildSnapshotsForAccount("account-1"),
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    releaseFirstBuild();

    await Promise.all([owner, ...contenders]);

    assert.equal(harness.cache.acquired.length, 1);
    assert.equal(builds, 2);
    assert.equal(
      harness.cache.values.get("snapshot-build:v2:requested:account-1"),
      50,
    );
    assert.equal(
      harness.cache.values.get("snapshot-build:v2:completed:account-1"),
      50,
    );
  });

  it("mantém builds de contas distintas em paralelo", async () => {
    const harness = createSnapshotHarness([]);
    let activeBuilds = 0;
    let maxActiveBuilds = 0;
    let releaseBuilds!: () => void;
    const buildsGate = new Promise<void>((resolve) => {
      releaseBuilds = resolve;
    });
    (harness.service as any).buildSnapshotsForAccountUnlocked = async () => {
      activeBuilds += 1;
      maxActiveBuilds = Math.max(maxActiveBuilds, activeBuilds);
      if (activeBuilds === 2) releaseBuilds();
      await buildsGate;
      activeBuilds -= 1;
    };

    await Promise.all([
      harness.service.buildSnapshotsForAccount("account-1"),
      harness.service.buildSnapshotsForAccount("account-2"),
    ]);

    assert.equal(maxActiveBuilds, 2);
    assert.equal(harness.cache.acquired.length, 2);
  });

  it("não avança a revisão após falha e converge no retry seguinte", async () => {
    const harness = createSnapshotHarness([]);
    const originalBuild = (harness.service as any)
      .buildSnapshotsForAccountUnlocked.bind(harness.service);
    let attempts = 0;
    (harness.service as any).buildSnapshotsForAccountUnlocked = async (
      accountId: string,
    ) => {
      attempts += 1;
      if (attempts === 1) throw new Error("snapshot build failed");
      await originalBuild(accountId);
    };

    await assert.rejects(
      harness.service.buildSnapshotsForAccount("account-1"),
      /snapshot build failed/,
    );
    assert.equal(
      harness.cache.values.has("snapshot-build:v2:completed:account-1"),
      false,
    );

    await harness.service.buildSnapshotsForAccount("account-1");

    assert.equal(harness.cache.acquired.length, 2);
    assert.equal(harness.cache.released.length, 2);
    assert.equal(
      harness.cache.values.get("snapshot-build:v2:completed:account-1"),
      2,
    );
  });

  it("entrega a revisão criada durante a liberação para um caller aguardando", async () => {
    const harness = createSnapshotHarness([]);
    let builds = 0;
    (harness.service as any).buildSnapshotsForAccountUnlocked = async () => {
      builds += 1;
    };
    const originalRelease = harness.cache.deleteIfMatchesRaw.bind(harness.cache);
    let injected = false;
    let followUp: Promise<void> | undefined;
    harness.cache.deleteIfMatchesRaw = async (key: string, token: string) => {
      if (!injected) {
        injected = true;
        followUp = harness.service.buildSnapshotsForAccount("account-1");
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      return originalRelease(key, token);
    };

    await harness.service.buildSnapshotsForAccount("account-1");
    await followUp;

    assert.equal(builds, 2);
    assert.equal(harness.cache.acquired.length, 2);
    assert.equal(
      harness.cache.values.get("snapshot-build:v2:completed:account-1"),
      2,
    );
  });

  it("mantém a revisão local quando leituras de coordenação retornam null", async () => {
    const harness = createSnapshotHarness([]);
    harness.cache.get = async () => null;

    await harness.service.buildSnapshotsForAccount("account-1");

    assert.equal(harness.cache.released.length, 1);
  });

  it("encerra sem liberar lease pertencente a outro owner", async () => {
    const harness = createSnapshotHarness([]);
    harness.cache.deleteIfMatchesRaw = async () => false;

    await harness.service.buildSnapshotsForAccount("account-1");

    assert.equal(
      harness.cache.values.get("snapshot-build:v2:completed:account-1"),
      1,
    );
    assert.equal(harness.cache.released.length, 0);
  });

  it("recupera revisão após o TTL lógico de um lease órfão", async () => {
    const harness = createSnapshotHarness([]);
    const leaseKey = "snapshot-build:lease:account-1";
    await harness.cache.setIfAbsentRaw(leaseKey, "orphan", 600);
    (harness.service as any).waitForBuildLeasePoll = async () => {
      await harness.cache.deleteIfMatchesRaw(leaseKey, "orphan");
    };

    await harness.service.buildSnapshotsForAccount("account-1");

    assert.equal(harness.cache.acquired.length, 2);
    assert.equal(
      harness.cache.values.get("snapshot-build:v2:completed:account-1"),
      1,
    );
  });

  it("mantém timeout para owner vivo ou travado além da janela", async () => {
    const harness = createSnapshotHarness([]);
    const leaseKey = "snapshot-build:lease:account-1";
    await harness.cache.setIfAbsentRaw(leaseKey, "busy-owner", 600);
    (harness.service as any).waitForBuildLeasePoll = async () => undefined;
    const originalNow = Date.now;
    let nowCalls = 0;
    Date.now = () => (nowCalls++ === 0 ? 0 : 700_000);

    try {
      await assert.rejects(
        (harness.service as any).acquireBuildLeaseForRevision(
          leaseKey,
          "contender",
          "snapshot-build:v2:completed:account-1",
          1,
          "account-1",
        ),
        /Timeout aguardando serialização dos snapshots/,
      );
    } finally {
      Date.now = originalNow;
    }
  });

  it("limita cada owner a dois passes e transfere tráfego contínuo", async () => {
    const harness = createSnapshotHarness([]);
    const buildGates: Array<() => void> = [];
    let builds = 0;
    (harness.service as any).buildSnapshotsForAccountUnlocked = async () => {
      builds += 1;
      if (builds <= 2) {
        await new Promise<void>((resolve) => buildGates.push(resolve));
      }
    };

    const owner = harness.service.buildSnapshotsForAccount("account-1");
    await new Promise<void>((resolve) => setImmediate(resolve));
    const firstContender = harness.service.buildSnapshotsForAccount("account-1");
    buildGates.shift()?.();
    await new Promise<void>((resolve) => setImmediate(resolve));
    const secondContender = harness.service.buildSnapshotsForAccount("account-1");
    buildGates.shift()?.();

    await Promise.all([owner, firstContender, secondContender]);

    assert.equal(builds, 3);
    assert.equal(harness.cache.acquired.length, 2);
    assert.equal(
      harness.cache.values.get("snapshot-build:v2:completed:account-1"),
      3,
    );
  });

  it("falha para conta ausente e encerra cedo para revisão já concluída", async () => {
    const missing = createSnapshotHarness([]);
    (missing.service as any).marketplaceAccountService.findById = async () => null;
    await assert.rejects(missing.service.buildSnapshotsForAccount("missing"), /não encontrada/);
    assert.equal(missing.cache.released.length, 1);

    const completed = createSnapshotHarness([]);
    completed.cache.values.set("snapshot-build:v2:completed:account-1", 2);
    await completed.service.buildSnapshotsForAccount("account-1");
    assert.equal(completed.itemReplacements.length, 0);
    assert.equal(completed.cache.acquired.length, 0);
    assert.equal(completed.cache.released.length, 0);
  });

  it("agrega variações, defaults de item e timezone padrão", async () => {
    const harness = createSnapshotHarness([
      buildOrder({
        dateClosed: null,
        orderItems: [
          { itemId: "MLB", unitPrice: undefined, quantity: undefined },
          { itemId: "MLB", variationId: " ", unitPrice: 10, quantity: 2 } as never,
          { itemId: "", unitPrice: 10, quantity: 1 },
        ],
      }),
      buildOrder({ status: "payment_required", orderItems: "invalid" as never }),
    ]);
    (harness.service as any).usersService.findById = async () => null;
    const costRows: unknown[][] = [];
    (harness.service as any).snapshotRepository.replaceItemSalesCosts = async (_id: string, rows: unknown[]) => costRows.push(rows);
    await harness.service.buildSnapshotsForAccount("account-1");
    assert.equal(harness.revenueBatches[0]![0]!.totalUnits, 4);
    assert.equal(costRows[0]!.length, 1);
    assert.equal((costRows[0]![0] as { variationKey: string }).variationKey, "__NO_VARIATION__");
  });

  it("persiste comissão, frete e imposto alocados no snapshot por item", async () => {
    const harness = createSnapshotHarness([
      buildOrder({
        marketplaceAccountId: "account-1",
        marketplace: Marketplace.MERCADO_LIVRE,
        shippingCost: 12,
        shippingCostSyncedAt: new Date("2026-01-02T13:00:00.000Z"),
        orderItems: [
          { itemId: "MLB-1", unitPrice: 60, quantity: 1, saleFee: 6 },
          { itemId: "MLB-2", unitPrice: 40, quantity: 1, saleFee: 4 },
        ],
      }),
    ]);
    (harness.service as any).marketplaceAccountTaxService = {
      createTaxAmountResolver: async () => () => 10,
    };
    const rows: Array<Record<string, unknown>> = [];
    (harness.service as any).snapshotRepository.replaceItemSalesCosts = async (
      _id: string,
      data: Array<Record<string, unknown>>,
    ) => rows.push(...data);

    await harness.service.buildSnapshotsForAccount("account-1");

    assert.deepEqual(
      rows.map((row) => ({
        externalId: row.externalId,
        marketplaceFees: row.marketplaceFees,
        shippingCost: row.shippingCost,
        accountTax: row.accountTax,
      })),
      [
        { externalId: "MLB-1", marketplaceFees: 6, shippingCost: 7.2, accountTax: 6 },
        { externalId: "MLB-2", marketplaceFees: 4, shippingCost: 4.8, accountTax: 4 },
      ],
    );
  });

  it("mantém financeiros ausentes como null e usa comissão canônica do pedido", async () => {
    const harness = createSnapshotHarness([
      buildOrder({
        marketplaceFeeAmount: 10,
        shippingCost: 12,
        shippingCostSyncedAt: null,
        orderItems: [
          { itemId: "MLB-1", unitPrice: 75, quantity: 1 },
          { itemId: "MLB-2", unitPrice: 25, quantity: 1 },
        ],
      }),
    ]);
    const rows: Array<Record<string, unknown>> = [];
    (harness.service as any).snapshotRepository.replaceItemSalesCosts = async (
      _id: string,
      data: Array<Record<string, unknown>>,
    ) => rows.push(...data);

    await harness.service.buildSnapshotsForAccount("account-1");

    assert.deepEqual(
      rows.map((row) => ({
        externalId: row.externalId,
        marketplaceFees: row.marketplaceFees,
        shippingCost: row.shippingCost,
      })),
      [
        { externalId: "MLB-1", marketplaceFees: 7.5, shippingCost: null },
        { externalId: "MLB-2", marketplaceFees: 2.5, shippingCost: null },
      ],
    );
  });

  it("considera o frete Shopee conhecido quando o financeiro foi sincronizado", async () => {
    const harness = createSnapshotHarness([
      buildOrder({
        marketplaceAccountId: "account-1",
        marketplace: Marketplace.SHOPEE,
        shippingCost: 0,
        shippingCostSyncedAt: null,
        financialSyncedAt: new Date("2026-01-02T13:00:00.000Z"),
        orderItems: [
          { itemId: "SP-1", unitPrice: 75, quantity: 1 },
          { itemId: "SP-2", unitPrice: 25, quantity: 1 },
        ],
      }),
    ]);
    (harness.service as any).marketplaceAccountService.findById = async () => ({
      id: "account-1",
      userId: "user-1",
      marketplace: Marketplace.SHOPEE,
      externalId: "seller-1",
      advertiserId: null,
      advertiserSiteId: null,
    });
    const rows: Array<Record<string, unknown>> = [];
    (harness.service as any).snapshotRepository.replaceItemSalesCosts = async (
      _id: string,
      data: Array<Record<string, unknown>>,
    ) => rows.push(...data);

    await harness.service.buildSnapshotsForAccount("account-1");

    assert.deepEqual(
      rows.map((row) => ({
        externalId: row.externalId,
        shippingCost: row.shippingCost,
      })),
      [
        { externalId: "SP-1", shippingCost: 0 },
        { externalId: "SP-2", shippingCost: 0 },
      ],
    );
  });

  it("cobre lease perdido, falhas de cache e agrupamento de retornos", async () => {
    const harness = createSnapshotHarness([]);
    const internal = harness.service as any;
    await harness.cache.setIfAbsentRaw("key", "token", 600);
    await internal.renewBuildLease("key", "token", "account");
    harness.cache.expireIfMatchesRaw = async () => false;
    await internal.renewBuildLease("key", "token", "account");
    harness.cache.expireIfMatchesRaw = async () => { throw "redis down"; };
    await internal.renewBuildLease("key", "token", "account");
    harness.cache.deleteIfMatchesRaw = async () => { throw new Error("redis down"); };
    await internal.releaseBuildLease("key", "token", "account");

    const grouped = internal.groupReturnsByOrder([
      activeReturn({ orderExternalId: "a" }),
      activeReturn({ orderExternalId: "a", itemId: "MLB" }),
      activeReturn({ orderExternalId: "b" }),
    ]);
    assert.equal(grouped.get("a").length, 2);
    assert.equal(grouped.get("b").length, 1);
  });

  it("calcula retornos sem item, sem quantidade e em bordas inválidas", () => {
    const internal = createSnapshotHarness([]).service as any;
    const row = activeReturn({ orderExternalId: "o", totalQuantity: 4, returnQuantity: 2 });
    assert.equal(internal.calculateReturnedRevenue([], 100, []), 0);
    assert.equal(internal.calculateReturnedRevenue([], 0, [row]), 0);
    assert.equal(internal.calculateReturnedRevenue([], 100, [row]), 50);
    assert.equal(internal.calculateReturnedRevenue([{ itemId: "MLB", unitPrice: 10, quantity: 2 }], 20, [activeReturn({ orderExternalId: "o", itemId: "MLB" })]), 0);
    assert.equal(internal.calculateReturnedRevenue([{ itemId: "MLB", unitPrice: 10, quantity: 2 }], 20, [activeReturn({ orderExternalId: "o", totalQuantity: 2, returnQuantity: 1 })]), 10);
    assert.equal(internal.calculateReturnedRevenueByQuantity(100, activeReturn({ orderExternalId: "o", totalQuantity: 2, returnQuantity: 5 })), 100);
    assert.equal(internal.calculateReturnedRevenueByQuantity(100, activeReturn({ orderExternalId: "o", totalQuantity: 0, returnQuantity: 1 })), 0);
  });

  it("marca meses válidos, enriquece Ads e monta analytics", async () => {
    const stale: unknown[][] = [];
    const adsUpdates: unknown[][] = [];
    const revenueRows = [
      { periodLabel: "2026-08-01", revenue: 100, orders: 2, cancelledOrders: 1, returnedOrders: 1, returnedRevenue: 10, marketplace: Marketplace.MERCADO_LIVRE },
      { periodLabel: "2026-08-02", revenue: 0, orders: 0, cancelledOrders: 0, returnedOrders: 0, returnedRevenue: 0, marketplace: Marketplace.MERCADO_LIVRE },
    ];
    const service = new SnapshotService(
      {
        getRevenueForDay: async (_id: string, date: Date) => date.getUTCDate() === 1 ? { revenue: 100, fees: null, taxes: undefined } : date.getUTCDate() === 2 ? { revenue: 0, fees: 2, taxes: 3 } : null,
        updateDailyRevenueAds: async (...args: unknown[]) => { adsUpdates.push(args); },
        getRevenue: async () => revenueRows,
        getTopItems: async () => [{ id: "top" }],
      } as never,
      { getDailyAccountRollupsByAccountId: async () => [
        { date: new Date("2026-08-01T00:00:00Z"), adSpend: 10 },
        { date: new Date("2026-08-02T00:00:00Z"), adSpend: 5 },
        { date: new Date("2026-08-03T00:00:00Z"), adSpend: 1 },
      ] } as never,
      {} as never, {} as never, {} as never, {} as never,
      { markStaleForMonths: async (scopes: unknown[]) => stale.push(scopes) } as never,
      {} as never,
      {} as never,
    );
    const internal = service as any;
    await internal.markStatementSnapshotsStaleForMonths("u", "a", new Set());
    await internal.markStatementSnapshotsStaleForMonths("u", "a", new Set(["invalid", "2026-08"]));
    assert.equal(stale[0]!.length, 2);
    assert.equal(internal.monthKeyFromUtcDateKey(new Date("2026-08-01T00:00:00Z")), "2026-08");

    await service.refreshAdsDerivedSnapshots({ marketplaceAccountId: "a", userId: "u", dateFrom: new Date("2026-08-01T00:00:00Z"), dateTo: new Date("2026-08-03T00:00:00Z") });
    assert.equal(adsUpdates.length, 2);
    assert.deepEqual((adsUpdates[0]![2] as Record<string, number>), { adSpend: 10, grossProfit: 90, profitMargin: 90 });
    assert.deepEqual((adsUpdates[1]![2] as Record<string, number>), { adSpend: 5, grossProfit: -10, profitMargin: 0 });

    const analytics = await service.getAnalytics("u", {} as never);
    assert.deepEqual(analytics.summary, { totalRevenue: 100, totalOrders: 2, avgTicket: 50, cancelledOrders: 1, returnedOrders: 1, returnedRevenue: 10 });
    assert.equal(analytics.chartData.length, 2);
    assert.deepEqual(analytics.topItems, [{ id: "top" }]);
    assert.deepEqual(await service.getRevenueRows("u", {} as never), revenueRows);
  });

  it("mantém ticket médio zero sem pedidos", async () => {
    const service = new SnapshotService(
      { getRevenue: async () => [], getTopItems: async () => [] } as never,
      {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never,
      {} as never,
    );
    assert.equal((await service.getAnalytics("u", {} as never)).summary.avgTicket, 0);
  });
});
