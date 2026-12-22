import * as assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { MetaConversionsRepository } from "@orbmetrics/core/meta-conversions/meta-conversions.repository";

const env = { ...process.env };
beforeEach(() => { process.env.META_CONVERSIONS_ENABLED = "true"; process.env.META_PIXEL_ID = "1142458787308695"; });
afterEach(() => { process.env = { ...env }; });

describe("MetaConversionsRepository", () => {
  function setup() {
    const calls: { operation: string; input: Record<string, unknown> }[] = [];
    let claimed = true;
    let rows: Record<string, unknown>[] = [{ id: "reg_u1", eventName: "CompleteRegistration", payload: { custom_data: { content_name: "cadastro" } } }];
    const model = {
      findMany: async (input: Record<string, unknown>) => { calls.push({ operation: "find", input }); return rows; },
      findUniqueOrThrow: async (input: Record<string, unknown>) => { calls.push({ operation: "load", input }); return { id: "reg_u1" }; },
      updateMany: async (input: Record<string, unknown>) => { calls.push({ operation: "update", input }); return { count: claimed ? 1 : 0 }; },
      deleteMany: async (input: Record<string, unknown>) => { calls.push({ operation: "delete", input }); return { count: rows.length }; },
    };
    const repository = new MetaConversionsRepository({ metaConversionEvent: model, metaAttribution: model } as never);
    return { calls, repository, noClaim: () => { claimed = false; }, empty: () => { rows = []; } };
  }
  it("restringe eventos/ack ao usuário, consentimento e janela curta", async () => {
    const f = setup();
    assert.deepEqual(await f.repository.pendingBrowser("u1"), [{ eventId: "reg_u1", eventName: "CompleteRegistration", customData: { content_name: "cadastro" } }]);
    const query = f.calls[0].input as { where: { userId: string; consent: { marketing: boolean } }; take: number };
    assert.equal(query.where.userId, "u1"); assert.equal(query.where.consent.marketing, true); assert.equal(query.take, 10);
    await f.repository.acknowledgeBrowser("u1", ["reg_u1"]);
    assert.deepEqual((f.calls[1].input as { where: unknown }).where, { userId: "u1", id: { in: ["reg_u1"] }, browserDeliveredAt: null });
    process.env.META_CONVERSIONS_ENABLED = "false"; assert.deepEqual(await f.repository.pendingBrowser("u1"), []);
  });
  it("recovery é limitado e claim/finalização usam lease e ownership", async () => {
    const f = setup();
    assert.deepEqual(await f.repository.recoverable(), ["reg_u1"]);
    assert.equal(f.calls[0].input.take, 50);
    const claim = await f.repository.claim("reg_u1"); assert.ok(claim?.owner);
    const query = f.calls[1].input as { where: { id: string; status: unknown; OR: unknown[] }; data: { lockOwner: string } };
    assert.equal(query.where.id, "reg_u1"); assert.equal(query.where.OR.length, 2);
    await f.repository.finish("reg_u1", claim.owner, "sent");
    assert.deepEqual((f.calls[f.calls.length - 1]?.input as { where: unknown }).where, { id: "reg_u1", lockOwner: claim.owner });
    await f.repository.finish("reg_u1", claim.owner, "failed", "http_400");
    await f.repository.resolveAmount("reg_u1", claim.owner, { value: 82 });
    assert.deepEqual((f.calls[f.calls.length - 1]?.input as { data: unknown }).data, { payload: { value: 82 }, recoverOrderId: null });
    f.noClaim(); assert.equal(await f.repository.claim("reg_u1"), null);
  });
  it("expurgo só apaga IDs selecionados em lotes e não remove dedupe permanente", async () => {
    const f = setup(); await f.repository.purge();
    assert.equal(f.calls.filter(c => c.operation === "delete").length, 2);
    for (const c of f.calls.filter(c => c.operation === "find")) assert.equal(c.input.take, 500);
    f.empty(); f.calls.length = 0; await f.repository.purge();
    assert.equal(f.calls.some(c => c.operation === "delete"), false);
  });
});
