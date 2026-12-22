import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createHash } from "node:crypto";
import { TeamService } from "@orbmetrics/core/team/team.service";

function createService(options: Record<string, unknown> = {}) {
  const calls: Array<{ target: string; method: string; args: unknown[] }> = [];
  const member = new Proxy({}, {
    get: (_target, method: string) => async (...args: unknown[]) => {
      calls.push({ target: "member", method, args });
      if (method === "findById") return options.member === undefined ? { id: args[0], ownerId: "owner-1" } : options.member;
      if (method === "setActive") return { id: args[0], ownerId: "owner-1", isActive: args[1] };
      if (method === "findAllByOwnerId") return [];
      return undefined;
    },
  });
  const invite = new Proxy({}, {
    get: (_target, method: string) => async (...args: unknown[]) => {
      calls.push({ target: "invite", method, args });
      if (method === "upsert") return options.upsert ?? { status: "ok" };
      if (method === "findByTokenHash") return options.invite === undefined
        ? { id: "invite-1", ownerId: "owner-1", expiresAt: new Date(Date.now() + 60_000) }
        : options.invite;
      if (method === "accept") return options.accept ?? {
        status: "ok", user: { id: "user-1" }, ownerId: "owner-1", isNewUser: true,
      };
      if (method === "findById") return options.invite === undefined
        ? { id: "invite-1", ownerId: "owner-1" } : options.invite;
      if (method === "findAllByOwnerId") return [];
      return undefined;
    },
  });
  const notification = {
    sendSensitiveEmailStrict: async (...args: unknown[]) => {
      calls.push({ target: "notification", method: "sendSensitiveEmailStrict", args });
    },
  };
  return { calls, service: new TeamService(member as never, invite as never, notification as never) };
}

const statusOf = (error: unknown) => (error as any).getStatus?.();

describe("TeamService", () => {
  it("cria convite com hash, expiração e link no fragment", async () => {
    const previous = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = "https://app.example.com";
    try {
      const { calls, service } = createService();
      await service.invite("owner-1", { email: "member@example.com", roleId: "role-1" });
      const input = calls.find((call) => call.method === "upsert")!.args[0] as any;
      assert.equal(input.tokenHash.length, 64);
      assert.equal(input.expiresAt.getTime() > Date.now(), true);
      const email = calls.find((call) => call.method === "sendSensitiveEmailStrict")!;
      assert.equal(String(email.args[2]).includes("https://app.example.com/convite#token="), true);
      assert.equal(String(email.args[2]).includes(input.tokenHash), false);
    } finally {
      if (previous === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previous;
    }
  });

  it("traduz falhas de role e conta existente ao convidar", async () => {
    await assert.rejects(createService({ upsert: { status: "role_not_owned" } }).service.invite("owner", { email: "x@y.com", roleId: "role" }),
      (error) => statusOf(error) === 404);
    await assert.rejects(createService({ upsert: { status: "account_exists" } }).service.invite("owner", { email: "x@y.com", roleId: "role" }),
      (error) => statusOf(error) === 409);
  });

  it("valida token por hash e expiração", async () => {
    const { calls, service } = createService();
    assert.equal((await service.validateInvite("raw-token")).id, "invite-1");
    assert.equal(calls[0].args[0], createHash("sha256").update("raw-token").digest("hex"));
    for (const token of ["", "x".repeat(129)]) {
      await assert.rejects(service.validateInvite(token), (error) => statusOf(error) === 404);
    }
    await assert.rejects(createService({ invite: null }).service.validateInvite("token"), (error) => statusOf(error) === 404);
    await assert.rejects(createService({ invite: { expiresAt: new Date(0) } }).service.validateInvite("token"),
      (error) => statusOf(error) === 404);
  });

  it("aceita convite normalizando telefone", async () => {
    const { calls, service } = createService();
    assert.deepEqual(await service.acceptInvite("token", { name: "Maria", phoneNumber: "+55 (11) 99999-0000" }), {
      user: { id: "user-1" }, ownerId: "owner-1", isNewUser: true,
    });
    assert.equal((calls.find((call) => call.method === "accept")!.args[0] as any).phoneNumber, "+5511999990000");
    await createService().service.acceptInvite("token", { name: "Maria", phoneNumber: " --- " });
    await createService().service.acceptInvite("token", { name: "Maria" });
  });

  it("traduz todos os conflitos de aceite", async () => {
    await assert.rejects(createService().service.acceptInvite("", { name: "x" }), (error) => statusOf(error) === 404);
    await assert.rejects(createService({ accept: { status: "invalid" } }).service.acceptInvite("token", { name: "x" }),
      (error) => statusOf(error) === 404);
    await assert.rejects(createService({ accept: { status: "role_not_owned" } }).service.acceptInvite("token", { name: "x" }),
      (error) => statusOf(error) === 404);
    await assert.rejects(createService({ accept: { status: "account_exists" } }).service.acceptInvite("token", { name: "x" }),
      (error) => statusOf(error) === 409);
  });

  it("protege cancelamento por existência e owner", async () => {
    await createService().service.cancelInvite("invite-1", "owner-1");
    await assert.rejects(createService({ invite: null }).service.cancelInvite("missing", "owner-1"), (error) => statusOf(error) === 404);
    await assert.rejects(createService({ invite: { ownerId: "other" } }).service.cancelInvite("invite", "owner-1"),
      (error) => statusOf(error) === 403);
  });

  it("ativa, remove e lista somente membros do owner", async () => {
    const { calls, service } = createService();
    assert.equal((await service.setMemberActive("member-1", "owner-1", false)).isActive, false);
    await service.removeMember("member-1", "owner-1");
    assert.deepEqual(await service.findAllMembers("owner-1"), []);
    assert.deepEqual(await service.findAllInvites("owner-1"), []);
    assert.equal(calls.some((call) => call.method === "softDelete"), true);
    await assert.rejects(createService({ member: null }).service.setMemberActive("missing", "owner", true), (error) => statusOf(error) === 404);
    await assert.rejects(createService({ member: { ownerId: "other" } }).service.setMemberActive("member", "owner", true),
      (error) => statusOf(error) === 403);
    await assert.rejects(createService({ member: null }).service.removeMember("missing", "owner"), (error) => statusOf(error) === 404);
    await assert.rejects(createService({ member: { ownerId: "other" } }).service.removeMember("member", "owner"),
      (error) => statusOf(error) === 403);
  });
});
