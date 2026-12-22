import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OrderRepository } from "@orbmetrics/core/orders/order.repository";

const dateCreated = new Date("2026-11-10T12:00:00.000Z");
const CANCELLED = ["cancelled", "pending_cancel", "invalid"];

function input(status: string, userId = "owner-1") {
  return {
    externalId: "ext-1",
    marketplace: "MERCADO_LIVRE",
    marketplaceAccountId: "acc-1",
    userId,
    status,
    totalAmount: 100,
    currencyId: "BRL",
    orderItems: [],
    dateCreated,
    dateLastUpdated: dateCreated,
  } as never;
}

type Gate = { reached: Promise<void>; release: () => void };

function gate(): Gate & { arrive: () => Promise<void> } {
  let release!: () => void;
  let reach!: () => void;
  const open = new Promise<void>((resolve) => (release = resolve));
  const reached = new Promise<void>((resolve) => (reach = resolve));
  return { reached, release, arrive: async () => { reach(); await open; } };
}

/**
 * Mundo determinístico: um pedido, um ledger e um lock por owner com semântica de transação (o lock só é liberado no
 * fim da transação e uma falha restaura o estado anterior). Barreiras explícitas controlam a intercalação, sem sleeps.
 */
function world(options: { gates?: Record<string, Gate & { arrive: () => Promise<void> }>; ledgerFailure?: () => boolean } = {}) {
  const state = {
    order: null as null | { status: string; userId: string; dateCreated: Date },
    ledgerCounted: null as boolean | null,
    log: [] as string[],
  };
  const owners = new Map<string, Promise<void>>();

  const acquire = async (owner: string) => {
    const previous = owners.get(owner) ?? Promise.resolve();
    let release!: () => void;
    owners.set(owner, new Promise<void>((resolve) => (release = resolve)));
    await previous;
    return release;
  };

  const prisma = {
    $transaction: async (work: (tx: any) => Promise<unknown>) => {
      const snapshot = JSON.stringify({ order: state.order, ledgerCounted: state.ledgerCounted });
      const tx: any = {
        release: null as null | (() => void),
        order: {
          upsert: async (args: any) => {
            const status = args.update.status as string;
            state.order = { status, userId: args.create.userId, dateCreated };
            state.log.push(`upsert:${status}`);
            await options.gates?.[status]?.arrive();
            return { id: "order-1", externalId: "ext-1", ...state.order };
          },
        },
      };
      try {
        return await work(tx);
      } catch (error) {
        const restored = JSON.parse(snapshot);
        state.order = restored.order && { ...restored.order, dateCreated };
        state.ledgerCounted = restored.ledgerCounted;
        state.log.push("rollback");
        throw error;
      } finally {
        tx.release?.();
      }
    },
  };

  const quota = {
    lockOwner: async (tx: any, owner: string) => {
      state.log.push(`lock-wait:${owner}`);
      tx.release = await acquire(owner);
      state.log.push(`lock:${owner}`);
    },
    recordOrderInTransaction: async (_tx: any, entry: { status: string }) => {
      if (options.ledgerFailure?.()) throw new Error("ledger indisponível");
      state.ledgerCounted = !CANCELLED.includes(entry.status);
      state.log.push(`ledger:${entry.status}`);
    },
  };

  return { state, repository: new OrderRepository(prisma as never, {} as never, quota as never) };
}

const flush = async () => {
  for (let index = 0; index < 50; index += 1) await Promise.resolve();
};

describe("OrderRepository | pedido e ledger sob o mesmo lock e a mesma transação", () => {
  it("ativo atrasado e depois cancelado: o cancelamento espera o lock e o ledger termina igual ao pedido final", async () => {
    const paid = gate();
    const { repository, state } = world({ gates: { paid } });

    const first = repository.upsert(input("paid"));
    await paid.reached;
    const second = repository.upsert(input("cancelled"));
    await flush();
    // O segundo upsert não pode nem começar a gravar enquanto o primeiro mantém o lock do owner.
    assert.equal(state.log.includes("upsert:cancelled"), false);

    paid.release();
    await Promise.all([first, second]);

    assert.equal(state.order?.status, "cancelled");
    assert.equal(state.ledgerCounted, false);
    assert.deepEqual(state.log.filter((entry) => !entry.startsWith("lock")), [
      "upsert:paid",
      "ledger:paid",
      "upsert:cancelled",
      "ledger:cancelled",
    ]);
  });

  it("cancelado atrasado e depois reaberto: o ledger termina contado e igual ao pedido final", async () => {
    const cancelled = gate();
    const { repository, state } = world({ gates: { cancelled } });

    const first = repository.upsert(input("cancelled"));
    await cancelled.reached;
    const second = repository.upsert(input("paid"));
    await flush();
    assert.equal(state.log.includes("upsert:paid"), false);

    cancelled.release();
    await Promise.all([first, second]);

    assert.equal(state.order?.status, "paid");
    assert.equal(state.ledgerCounted, true);
  });

  it("o lock é tomado antes do upsert do pedido, na mesma transação", async () => {
    const { repository, state } = world();
    await repository.upsert(input("paid"));
    assert.deepEqual(state.log, ["lock-wait:owner-1", "lock:owner-1", "upsert:paid", "ledger:paid"]);
  });

  it("owners diferentes não se bloqueiam (isolamento entre tenants)", async () => {
    const paid = gate();
    const { repository, state } = world({ gates: { paid } });
    const blocked = repository.upsert(input("paid", "owner-1"));
    await paid.reached;
    await repository.upsert(input("confirmed", "owner-2"));
    assert.equal(state.log.includes("ledger:confirmed"), true);
    paid.release();
    await blocked;
  });

  it("falha do ledger desfaz também o pedido e libera o lock; a repetição é idempotente", async () => {
    let fail = true;
    const { repository, state } = world({ ledgerFailure: () => fail });

    await assert.rejects(repository.upsert(input("paid")), /ledger indisponível/);
    assert.equal(state.order, null);
    assert.equal(state.ledgerCounted, null);
    assert.equal(state.log.includes("rollback"), true);

    fail = false;
    await repository.upsert(input("paid"));
    await repository.upsert(input("paid"));
    assert.equal(state.order?.status, "paid");
    assert.equal(state.ledgerCounted, true);
  });

  it("falha do ledger de um pedido não deixa o lock preso para o seguinte do mesmo owner", async () => {
    let calls = 0;
    const { repository, state } = world({ ledgerFailure: () => ++calls === 1 });
    await assert.rejects(repository.upsert(input("paid")), /ledger indisponível/);
    await repository.upsert(input("cancelled"));
    assert.equal(state.order?.status, "cancelled");
    assert.equal(state.ledgerCounted, false);
  });

  it("upsertMany passa por cada pedido, então todo caminho de ingestão alimenta o ledger", async () => {
    const { repository, state } = world();
    await repository.upsertMany([input("paid"), input("paid"), input("cancelled")]);
    assert.equal(state.log.filter((entry) => entry.startsWith("ledger:")).length, 3);
    assert.equal(state.ledgerCounted, false);
  });
});
