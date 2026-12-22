import * as assert from "node:assert/strict";
import { it } from "node:test";
import { AuthController } from "@orbmetrics/api/auth/auth.controller";
import { signMetaRegistrationContext } from "@orbmetrics/core/meta-conversions/meta-registration-context";
import type { RequestContext } from "@orbmetrics/api/auth/auth.types";
import { ValidationPipe } from "@nestjs/common";
import { VerifyLoginDto } from "@orbmetrics/api/auth/dto/verify-login.dto";

it("valida prova de cadastro nas duas rotas sem alterar contexto de sessão", async () => {
  process.env.META_ATTRIBUTION_CONTEXT_SECRET = "synthetic-test-key-12345678901234567890";
  const calls: RequestContext[] = [];
  const controller = new AuthController({ verifyEmail: async (_dto: unknown, ctx: RequestContext) => calls.push(ctx), completeOAuthRegistration: async (_dto: unknown, ctx: RequestContext) => calls.push(ctx) } as never);
  const body = { code: "synthetic", sessionBinding: "binding" };
  const value = { clientIpAddress: "8.8.8.8", clientUserAgent: "synthetic" };
  const req = (proof?: string, data: Record<string, unknown> = body) => ({ body:data, ip:"127.0.0.1", socket:{remoteAddress:"127.0.0.1"}, get:(name:string) => name === "user-agent" ? "bff" : proof }) as never;
  await controller.verifyEmail(body as never, req(signMetaRegistrationContext("email-verify",body,value)));
  await controller.completeOAuthRegistration(body as never, req(signMetaRegistrationContext("oauth-registration",body,value)));
  assert.deepEqual(calls[0], {ip:"127.0.0.1",userAgent:"bff",metaRegistrationRequest:value});
  assert.deepEqual(calls[1], calls[0]);
  await controller.verifyEmail(body as never, req(undefined,{...body,clientIpAddress:"8.8.8.8"}));
  await controller.verifyEmail(body as never, req(signMetaRegistrationContext("email-verify",body,value),{...body,sessionBinding:"changed"}));
  assert.equal(calls[2].metaRegistrationRequest,undefined); assert.equal(calls[3].metaRegistrationRequest,undefined);
  assert.equal(calls[3].ip,"127.0.0.1");
  delete process.env.META_ATTRIBUTION_CONTEXT_SECRET;
});

it("o DTO público recusa contexto de requisição inventado no corpo", async () => {
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const body = { attemptToken: "a".repeat(32), code: "123456", sessionBinding: "b".repeat(32) };
  assert.ok(await pipe.transform(body, { type: "body", metatype: VerifyLoginDto }));
  for (const field of ["clientIpAddress", "clientUserAgent", "registrationRequest", "metaRegistrationRequest"]) {
    await assert.rejects(pipe.transform({ ...body, [field]: "forged" }, { type: "body", metatype: VerifyLoginDto }));
  }
});
