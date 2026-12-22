import "reflect-metadata";
import * as assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { ExecutionContext, Logger } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService, JwtSignOptions } from "@nestjs/jwt";
import { ThrottlerException, ThrottlerStorageService } from "@nestjs/throttler";
import { AppThrottlerGuard } from "@orbmetrics/api/common/throttler.guard";

const jwt = new JwtService({ secret: "throttler-regression-test-secret" });
const storages: ThrottlerStorageService[] = [];
class BillingRoute { getMe() {} }

function token(sub: string, payload: Record<string, unknown> = {}, options: JwtSignOptions = {}) {
  return jwt.sign({ sub, purpose: "user_access", sid: "session-1", ...payload }, {
    issuer: "orbmetrics-api", audience: "orbmetrics-web", expiresIn: "15m", ...options,
  });
}

function context(authorization?: unknown, ip: string | undefined = "172.18.0.5") {
  const headers = new Map<string, unknown>();
  const req = { ip, headers: { authorization }, method: "GET", url: "/billing/me" };
  return {
    headers,
    req,
    execution: {
      getHandler: () => BillingRoute.prototype.getMe,
      getClass: () => BillingRoute,
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ header: (name: string, value: unknown) => headers.set(name, value) }) }),
    } as unknown as ExecutionContext,
  };
}

async function guard(limitedWindow = "short") {
  const storage = new ThrottlerStorageService();
  storages.push(storage);
  const instance = new AppThrottlerGuard([
    { name: "short", ttl: 60_000, limit: limitedWindow === "short" ? 2 : 20 },
    { name: "medium", ttl: 900_000, limit: limitedWindow === "medium" ? 2 : 20 },
    { name: "long", ttl: 3_600_000, limit: limitedWindow === "long" ? 2 : 20 },
  ], storage, new Reflector(), jwt);
  await instance.onModuleInit();
  return instance;
}

async function exhaust(instance: AppThrottlerGuard, authorization?: unknown) {
  for (let i = 0; i < 2; i++) assert.equal(await instance.canActivate(context(authorization).execution), true);
  await assert.rejects(instance.canActivate(context(authorization).execution), ThrottlerException);
}

afterEach(() => { for (const storage of storages.splice(0)) storage.onApplicationShutdown(); });
Logger.overrideLogger(false);

describe("AppThrottlerGuard", () => {
  for (const window of ["short", "medium", "long"]) {
    it(`isola usuarios do mesmo BFF e preserva o bloqueio ${window}`, async () => {
      const instance = await guard(window);
      await exhaust(instance, `Bearer ${token("user-a")}`);
      const fresh = context(`Bearer ${token("user-b")}`);
      assert.equal(await instance.canActivate(fresh.execution), true);
      assert.equal(fresh.headers.get(`X-RateLimit-Remaining-${window}`), 1);
      const blocked = context(`Bearer ${token("user-a")}`);
      await assert.rejects(instance.canActivate(blocked.execution), ThrottlerException);
      assert.ok(Number(blocked.headers.get(`Retry-After-${window}`)) > 0);
    });
  }

  it("renovar token, sessao ou IP nao reinicia a cota do usuario", async () => {
    const instance = await guard();
    await exhaust(instance, `Bearer ${token("user-a")}`);
    await assert.rejects(instance.canActivate(context(`Bearer ${token("user-a", { sid: "session-2" })}`, "203.0.113.10").execution), ThrottlerException);
  });

  it("separa administradores e acesso de suporte do IP compartilhado", async () => {
    const instance = await guard();
    await exhaust(instance);
    for (const [purpose, audience] of [["admin_access", "orbmetrics-admin"], ["support_access", "orbmetrics-web"]]) {
      assert.equal(await instance.canActivate(context(`Bearer ${token(purpose, { purpose, act: { sub: "admin-1" } }, { audience })}`).execution), true);
    }
  });

  const invalid = [
    ["sem header", undefined],
    ["header nao string", ["Bearer fake"]],
    ["scheme incorreto", "Basic fake"],
    ["JWT malformado", "Bearer fake"],
    ["assinatura invalida", `Bearer ${token("fake", {}, { secret: "wrong-secret" })}`],
    ["expirado", `Bearer ${token("fake", {}, { expiresIn: -10 })}`],
    ["issuer incorreto", `Bearer ${token("fake", {}, { issuer: "external" })}`],
    ["audience incorreta", `Bearer ${token("fake", {}, { audience: "external" })}`],
    ["algoritmo incorreto", `Bearer ${token("fake", {}, { algorithm: "HS384" })}`],
    ["purpose incorreto", `Bearer ${token("fake", { purpose: "marketplace_oauth" })}`],
    ["sem sub", `Bearer ${token("fake", { sub: undefined })}`],
    ["sub vazio", `Bearer ${token("")}`],
  ] as const;
  for (const [name, authorization] of invalid) {
    it(`mantem cota por IP para ${name}`, async () => {
      const instance = await guard();
      await exhaust(instance);
      await assert.rejects(instance.canActivate(context(authorization).execution), ThrottlerException);
    });
  }

  it("nao confia em forwarded headers nem em req.user antes do auth guard", async () => {
    const instance = await guard();
    await exhaust(instance);
    const forged = context();
    Object.assign(forged.req, { user: { id: "forged-user" }, headers: { "x-forwarded-for": "203.0.113.123" } });
    await assert.rejects(instance.canActivate(forged.execution), ThrottlerException);
    assert.equal(await instance.canActivate(context(undefined, "203.0.113.11").execution), true);
  });

  it("preserva fallback sem IP e allowlist existente do ML", async () => {
    const instance = await guard();
    const unknown = context();
    delete (unknown.req as { ip?: string }).ip;
    assert.equal(await instance.canActivate(unknown.execution), true);
    await exhaust(instance);
    assert.equal(await instance.canActivate(context(undefined, "54.88.218.97").execution), true);
  });

  it("preserva a identidade de falhas do storage", async () => {
    const failure = new Error("storage unavailable");
    const instance = new AppThrottlerGuard([{ name: "short", ttl: 60_000, limit: 2 }], {
      increment: async () => { throw failure; },
    }, new Reflector(), jwt);
    await instance.onModuleInit();
    await assert.rejects(instance.canActivate(context().execution), (error) => error === failure);
  });
});
