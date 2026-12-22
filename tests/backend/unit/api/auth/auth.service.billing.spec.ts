import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BadRequestException } from "@nestjs/common";
import { BillingInterval, BillingPlan, SystemRole } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { validate } from "class-validator";
import { AuthService } from "@orbmetrics/api/auth/auth.service";
import { StartOAuthDto } from "@orbmetrics/api/auth/dto/oauth.dto";
import { UsersRepository } from "@orbmetrics/api/users/users.repository";
import type { PrismaService } from "@orbmetrics/core";

const NOW = new Date("2026-07-18T15:00:00.000Z");

function createAuthService(input: {
  users: Record<string, unknown>;
  billing: Record<string, unknown>;
  authRepository?: Record<string, unknown>;
  jwt?: Record<string, unknown>;
  challenge?: Record<string, unknown>;
  notification?: Record<string, unknown>;
  cache?: Record<string, unknown>;
  operational?: Record<string, unknown>;
  posthog?: Record<string, unknown>;
}) {
  return new AuthService(
    input.users as never,
    (input.authRepository ?? {}) as never,
    {} as never,
    (input.jwt ?? {}) as never,
    {} as never,
    {} as never,
    (input.notification ?? {}) as never,
    (input.operational ?? {}) as never,
    (input.challenge ?? {}) as never,
    (input.cache ?? {}) as never,
    (input.posthog ?? {}) as never,
    input.billing as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

describe("registro com assinatura", () => {
  it("valida o afiliado antes de persistir o usuário", async () => {
    let created = false;
    const service = createAuthService({
      users: {
        findByEmail: async () => null,
        createWithTrial: async () => {
          created = true;
        },
      },
      billing: {
        prepareTrial: async () => {
          throw new BadRequestException(
            "Código de afiliado inválido ou inativo",
          );
        },
      },
    });

    await assert.rejects(
      service.register({
        name: "Seller",
        email: "seller@example.com",
        affiliateCode: "INVALIDO",
      }),
      /afiliado inválido ou inativo/,
    );
    assert.equal(created, false);
  });

  it("cria usuário, preferências e trial na mesma escrita Prisma", async () => {
    let createData: Record<string, unknown> | undefined;
    const prisma = {
      user: {
        create: async (input: { data: Record<string, unknown> }) => {
          createData = input.data;
          return {
            id: "user-1",
            email: "seller@example.com",
            name: "Seller",
            password: "hashed",
            phoneNumber: null,
            timezone: "America/Sao_Paulo",
            role: SystemRole.USER,
            emailVerifiedAt: null,
            pendingEmail: null,
            createdAt: NOW,
            updatedAt: NOW,
          };
        },
      },
      $transaction: async (operation: (tx: unknown) => Promise<unknown>) => operation(prisma),
    } as unknown as PrismaService;
    const repository = new UsersRepository(prisma);

    await repository.createWithTrial(
      {
        name: "Seller",
        email: "seller@example.com",
        password: "hashed",
      },
      {
        plan: BillingPlan.PRO,
        billingInterval: BillingInterval.MONTHLY,
        trialStartedAt: NOW,
        trialEndsAt: new Date("2026-08-02T15:00:00.000Z"),
      },
    );

    assert.deepEqual(createData?.preferences, { create: {} });
    assert.deepEqual(createData?.subscription, {
      create: {
        plan: BillingPlan.PRO,
        billingInterval: BillingInterval.MONTHLY,
        trialStartedAt: NOW,
        trialEndsAt: new Date("2026-08-02T15:00:00.000Z"),
      },
    });
  });

  it("não persiste User antes do código e cria o agregado no verify", async () => {
    let cachedRaw = "";
    let createdBeforeVerify = false;
    let createWithTrialCalls = 0;
    let verifiedSubjectHash = "";
    const verifiedUser = {
      id: "user-verified",
      email: "seller@example.com",
      normalizedEmail: "seller@example.com",
      name: "Seller",
      password: null,
      phoneNumber: null,
      timezone: "America/Sao_Paulo",
      role: SystemRole.USER,
      emailVerifiedAt: NOW,
      pendingEmail: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const trial = {
      plan: BillingPlan.PRO,
      billingInterval: BillingInterval.MONTHLY,
      trialStartedAt: NOW,
      trialEndsAt: new Date("2026-08-02T15:00:00.000Z"),
    };
    const service = createAuthService({
      users: {
        findByEmail: async () => null,
        create: async () => {
          createdBeforeVerify = true;
        },
        createWithTrial: async (data: { emailVerifiedAt?: Date }) => {
          createWithTrialCalls += 1;
          assert.ok(data.emailVerifiedAt instanceof Date);
          return verifiedUser;
        },
      },
      authRepository: { createSession: async () => "session-1" },
      jwt: { sign: () => "access-token" },
      billing: { prepareTrial: async () => trial },
      challenge: {
        createSubjectChallenge: async (subjectHash: string) => {
          verifiedSubjectHash = subjectHash;
          return "123456";
        },
        verifySubjectChallenge: async (subjectHash: string) => {
          assert.equal(subjectHash, verifiedSubjectHash);
          return { id: "challenge-1" };
        },
      },
      notification: { sendSensitiveEmailStrict: async () => undefined },
      cache: {
        setIfAbsentRaw: async (_key: string, raw: string) => {
          cachedRaw = raw;
          return true;
        },
        get: async () => cachedRaw,
        deleteIfMatchesRaw: async () => true,
      },
      operational: { userRegistered: async () => undefined },
      posthog: { identify: () => undefined, capture: () => undefined },
    });

    const started = await service.register({
      name: "Seller",
      email: "seller@example.com",
    });
    assert.equal(createdBeforeVerify, false);
    assert.equal(createWithTrialCalls, 0);

    const verified = await service.verifyEmail(
      {
        attemptToken: started.attemptToken,
        code: "123456",
        sessionBinding: "b".repeat(32),
      },
      { ip: "127.0.0.1", userAgent: "test" },
    );

    assert.equal(createWithTrialCalls, 1);
    assert.equal(verified.registrationCompleted, true);
    assert.equal(verified.accessToken, "access-token");
  });

  it("atualiza cadastro não verificado e cria o trial na mesma transação", async () => {
    const calls: string[] = [];
    const transaction = {
      user: {
        update: async () => {
          calls.push("user");
        },
      },
      userSubscription: {
        upsert: async () => {
          calls.push("subscription");
        },
      },
    };
    const prisma = {
      $transaction: async (
        operation: (tx: typeof transaction) => Promise<void>,
      ) => {
        calls.push("transaction:start");
        await operation(transaction);
        calls.push("transaction:commit");
      },
    } as unknown as PrismaService;
    const repository = new UsersRepository(prisma);

    await repository.overwriteUnverifiedWithTrial(
      "user-1",
      { name: "Seller" },
      {
        plan: BillingPlan.PRO,
        billingInterval: BillingInterval.MONTHLY,
        trialStartedAt: NOW,
        trialEndsAt: new Date("2026-08-02T15:00:00.000Z"),
      },
    );

    assert.deepEqual(calls, [
      "transaction:start",
      "user",
      "subscription",
      "transaction:commit",
    ]);
  });

  it("não revela no cadastro se o e-mail já pertence a uma conta", async () => {
    const service = createAuthService({
      users: {
        findByEmail: async () => ({
          id: "user-1",
          email: "seller@example.com",
          name: "Seller",
          role: SystemRole.USER,
          emailVerifiedAt: NOW,
        }),
      },
      billing: {
        prepareTrial: async () => ({
          plan: BillingPlan.PRO,
          billingInterval: BillingInterval.MONTHLY,
          trialStartedAt: NOW,
          trialEndsAt: NOW,
        }),
      },
      challenge: { createChallenge: async () => "123456" },
      notification: { sendSensitiveEmailStrict: async () => undefined },
      cache: { setIfAbsentRaw: async () => true },
    });

    const result = await service.register({
      name: "Seller",
      email: "seller@example.com",
    });

    assert.equal(result.flow, "registration");
  });

  it("não revela no login se a conta ainda está sem verificação", async () => {
    const service = createAuthService({
      users: {
        findByEmail: async () => ({
          id: "user-1",
          email: "seller@example.com",
          name: "Seller",
          role: SystemRole.USER,
          emailVerifiedAt: null,
        }),
      },
      billing: {},
      challenge: { createChallenge: async () => "123456" },
      notification: { sendSensitiveEmailStrict: async () => undefined },
      cache: { setIfAbsentRaw: async () => true },
    });

    const result = await service.startEmailLogin({
      email: "seller@example.com",
    });

    assert.equal(result.flow, "login");
  });
});

describe("login administrativo", () => {
  it("bloqueia tentativas distribuídas pela conta sem persistir o e-mail no Redis", async () => {
    let attemptKey = "";
    const service = createAuthService({
      users: { findByEmail: async () => null },
      billing: {},
      cache: {
        incr: async (key: string) => {
          attemptKey = key;
          return 11;
        },
      },
    });

    await assert.rejects(
      service.startAdminLogin({
        email: "Admin@Example.com",
        password: "incorreta",
      }),
      (error: unknown) =>
        error instanceof Error &&
        "getStatus" in error &&
        typeof error.getStatus === "function" &&
        error.getStatus() === 429,
    );
    assert.equal(attemptKey.includes("admin@example.com"), false);
  });

  it("limpa o contador após comprovar a senha administrativa", async () => {
    const password = "senha-administrativa-forte";
    const passwordHash = await bcrypt.hash(password, 4);
    let cleared = false;
    const service = createAuthService({
      users: {
        findByEmail: async () => ({
          id: "admin-1",
          email: "admin@example.com",
          name: "Admin",
          password: passwordHash,
          role: SystemRole.ADMIN,
        }),
      },
      billing: {},
      challenge: { createChallenge: async () => "123456" },
      notification: { sendSensitiveEmailStrict: async () => undefined },
      cache: {
        incr: async () => 1,
        del: async () => {
          cleared = true;
        },
        setIfAbsentRaw: async () => true,
      },
    });

    const result = await service.startAdminLogin({
      email: "admin@example.com",
      password,
    });

    assert.equal(result.status, "challenge_required");
    assert.equal(cleared, true);
  });
});

describe("entrada social", () => {
  it("aceita código de afiliado comum e valida o timezone no campo correto", async () => {
    const dto = Object.assign(new StartOAuthDto(), {
      browserBinding: "b".repeat(32),
      affiliateCode: "PARCEIRO-01",
      timezone: "America/Sao_Paulo",
    });

    assert.deepEqual(await validate(dto), []);

    dto.timezone = "timezone-inexistente";
    const errors = await validate(dto);
    assert.equal(
      errors.some((error) => error.property === "timezone"),
      true,
    );
    assert.equal(
      errors.some((error) => error.property === "affiliateCode"),
      false,
    );
  });
});
