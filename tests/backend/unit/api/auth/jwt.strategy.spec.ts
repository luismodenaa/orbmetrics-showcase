import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SystemRole } from "@prisma/client";
import { JwtStrategy } from "@orbmetrics/api/auth/jwt.strategy";

describe("JwtStrategy session revocation", () => {
  it("rejeita access JWT cujo sid já foi revogado", async () => {
    process.env.JWT_SECRET ??= "jwt-strategy-test-secret";
    const strategy = new JwtStrategy(
      {
        findById: async () => ({
          id: "user-1",
          email: "user@example.com",
          timezone: "America/Sao_Paulo",
          role: SystemRole.USER,
        }),
      } as never,
      { findByUserId: async () => null } as never,
      {} as never,
      { isSessionActive: async () => false } as never,
    );

    await assert.rejects(
      strategy.validate({
        sub: "user-1",
        sid: "session-1",
        purpose: "user_access",
        email: "user@example.com",
        timezone: "America/Sao_Paulo",
        role: SystemRole.USER,
      }),
      /Sessão revogada ou expirada/,
    );
  });
});

describe("JwtStrategy support access", () => {
  it("aceita token temporário quando o actor continua sendo administrador", async () => {
    process.env.JWT_SECRET ??= "jwt-strategy-test-secret";
    const users = new Map([
      [
        "user-1",
        {
          id: "user-1",
          email: "user@example.com",
          timezone: "America/Sao_Paulo",
          role: SystemRole.USER,
        },
      ],
      [
        "admin-1",
        {
          id: "admin-1",
          email: "admin@example.com",
          timezone: "America/Sao_Paulo",
          role: SystemRole.ADMIN,
        },
      ],
    ]);
    const strategy = new JwtStrategy(
      { findById: async (id: string) => users.get(id) ?? null } as never,
      { findByUserId: async () => null } as never,
      {} as never,
      {
        isSessionActive: async () => {
          throw new Error("support_access não deve consultar AuthSession");
        },
      } as never,
    );

    const result = await strategy.validate({
      sub: "user-1",
      purpose: "support_access",
      email: "user@example.com",
      timezone: "America/Sao_Paulo",
      role: SystemRole.USER,
      act: { sub: "admin-1", email: "admin@example.com" },
    });

    assert.equal(result.id, "user-1");
    assert.equal(result.authPurpose, "support_access");
    assert.equal(result.actorUserId, "admin-1");
  });

  it("rejeita token cujo actor não é mais administrador", async () => {
    process.env.JWT_SECRET ??= "jwt-strategy-test-secret";
    const strategy = new JwtStrategy(
      {
        findById: async (id: string) => ({
          id,
          email: `${id}@example.com`,
          timezone: "America/Sao_Paulo",
          role: SystemRole.USER,
        }),
      } as never,
      { findByUserId: async () => null } as never,
      {} as never,
      {} as never,
    );

    await assert.rejects(
      strategy.validate({
        sub: "user-1",
        purpose: "support_access",
        email: "user@example.com",
        timezone: "America/Sao_Paulo",
        role: SystemRole.USER,
        act: { sub: "former-admin" },
      }),
      /Acesso de suporte inválido/,
    );
  });
});
