import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PositioningAnalysisProcessor } from "@orbmetrics/workers/sync/processors/positioning-analysis.processor";

describe("PositioningAnalysisProcessor da edição pública", () => {
  it("marca um pedido de análise existente como indisponível", async () => {
    const states: Array<{ status: string; error: string }> = [];
    const processor = new PositioningAnalysisProcessor({
      getState: async () => ({ status: "queued" }),
      setState: async (state: (typeof states)[number]) => { states.push(state); },
    } as never, {} as never);

    await processor.process({ data: { userId: "test", requestId: "request" } } as never);
    assert.equal(states[0]?.status, "failed");
    assert.match(states[0]?.error ?? "", /indisponível/);
  });

  it("não cria estado para pedidos desconhecidos", async () => {
    const processor = new PositioningAnalysisProcessor({
      getState: async () => null,
      setState: async () => { assert.fail("estado inesperado"); },
    } as never, {} as never);

    await processor.process({ data: { userId: "test", requestId: "unknown" } } as never);
  });
});
