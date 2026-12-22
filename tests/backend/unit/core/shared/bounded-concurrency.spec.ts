import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { forEachWithConcurrencyLimit } from "@orbmetrics/core/shared/utils/bounded-concurrency";

describe("forEachWithConcurrencyLimit", () => {
  it("limita operações simultâneas e processa todos os itens", async () => {
    let active = 0;
    let maxActive = 0;
    const completed: number[] = [];

    await forEachWithConcurrencyLimit(
      Array.from({ length: 8 }, (_, index) => index),
      2,
      async (item) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise<void>((resolve) => setImmediate(resolve));
        completed.push(item);
        active -= 1;
      },
    );

    assert.equal(maxActive, 2);
    assert.deepEqual(completed.sort((left, right) => left - right), [0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("para novos itens, aguarda os ativos e relança o primeiro erro", async () => {
    const originalError = { code: "ORIGINAL_ERROR" };
    const started: number[] = [];
    let releaseActive!: () => void;
    const activeGate = new Promise<void>((resolve) => {
      releaseActive = resolve;
    });
    let activeFinished = false;

    const execution = forEachWithConcurrencyLimit([0, 1, 2, 3], 2, async (item) => {
      started.push(item);
      if (item === 0) {
        await activeGate;
        activeFinished = true;
        return;
      }
      throw originalError;
    });
    await new Promise<void>((resolve) => setImmediate(resolve));

    assert.deepEqual(started, [0, 1]);
    releaseActive();
    await assert.rejects(execution, (error: unknown) => error === originalError);
    assert.equal(activeFinished, true);
    assert.deepEqual(started, [0, 1]);
  });

  it("valida o limite e encerra cedo para lista vazia", async () => {
    await forEachWithConcurrencyLimit([], 1, async () => undefined);
    await assert.rejects(
      forEachWithConcurrencyLimit([1], 0, async () => undefined),
      RangeError,
    );
  });

  it("preserva até erros lançados como undefined", async () => {
    let caught = false;
    try {
      await forEachWithConcurrencyLimit([1], 1, async () => {
        throw undefined;
      });
    } catch (error) {
      caught = true;
      assert.equal(error, undefined);
    }
    assert.equal(caught, true);
  });
});
