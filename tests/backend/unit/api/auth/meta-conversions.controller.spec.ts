import "reflect-metadata";
import { UpsertCookieConsentDto } from "@orbmetrics/api/privacy/cookies/dto/upsert-cookie-consent.dto";
import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validate } from "class-validator";
import { AcknowledgeMetaConversionsDto, MetaConversionsController } from "@orbmetrics/api/auth/meta-conversions.controller";
import { MetaAttributionDto } from "@orbmetrics/api/auth/dto/meta-attribution.dto";

describe("Meta conversions HTTP boundary", () => {
  it("restringe leitura e ack à sessão user_access e usa userId autenticado", async () => {
    const calls: unknown[][] = [];
    const controller = new MetaConversionsController({
      pendingBrowser: async (id: string) => { calls.push([id]); return []; },
      acknowledgeBrowser: async (...args: unknown[]) => { calls.push(args); },
    } as never);
    const request = { user: { id: "u1", authPurpose: "user_access" } };
    await controller.pending(request); await controller.acknowledge(request, { eventIds: ["reg_u1"] });
    assert.deepEqual(calls, [["u1"], ["u1", ["reg_u1"]]]);
    for (const authPurpose of ["support_access", "admin_access"]) {
      assert.throws(() => controller.pending({ user: { id: "u1", authPurpose } }));
      assert.throws(() => controller.acknowledge({ user: { id: "u1", authPurpose } }, { eventIds: [] }));
    }
  });
  it("valida atribuição e limites do ack em runtime", async () => {
    const dto = Object.assign(new MetaAttributionDto(), { metaSubjectId: "subject-1234567890", metaFbp: "fb.1.1793400000000.123", metaFbc: "fb.1.1793400000000.click" });
    assert.equal((await validate(dto)).length, 0);
    assert.equal((await validate(new MetaAttributionDto())).length, 0);
    assert.ok((await validate(Object.assign(dto, { metaFbp: "bad", metaSubjectId: "x" }))).length >= 2);
    assert.equal((await validate(Object.assign(new AcknowledgeMetaConversionsDto(), { eventIds: ["reg_u1"] }))).length, 0);
    for (const eventIds of [Array(11).fill("x"), [123], ["x".repeat(256)], "invalid"]) {
      assert.ok((await validate(Object.assign(new AcknowledgeMetaConversionsDto(), { eventIds }))).length > 0);
    }
  });
});


it("registro automático é exclusivo do servidor e não pode ser forjado pelo cliente", async () => {
  const automatic = Object.assign(new UpsertCookieConsentDto(), { subjectId: "subject-1234567890", action: "AUTO_DEFAULT" });
  assert.ok((await validate(automatic)).some(error => error.property === "action"));
  automatic.action = "ACCEPT_ALL";
  assert.equal((await validate(automatic)).length, 0);
  assert.ok((await validate(Object.assign(new MetaAttributionDto(), { metaMarketingDisabled: "false" }))).length > 0);
  assert.equal((await validate(Object.assign(new MetaAttributionDto(), { metaMarketingDisabled: true }))).length, 0);
});
