import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { JwtService } from "@nestjs/jwt";
import { SystemRole } from "@prisma/client";
import {
  AdminSupportAccessService,
  SUPPORT_ACCESS_TTL_SECONDS,
} from "@orbmetrics/api/admin/admin-support-access.service";

const JWT_SECRET = "admin-support-access-test-secret";

function user(id: string, role: SystemRole) {
  return {
    id,
    name: id,
    email: `${id}@example.com`,
    timezone: "America/Sao_Paulo",
    role,
  };
}

describe("AdminSupportAccessService", () => {
  it("emite token temporário identificando usuário e administrador", async () => {
    const users = new Map([
      ["admin-1", user("admin-1", SystemRole.ADMIN)],
      ["user-1", user("user-1", SystemRole.USER)],
    ]);
    const jwtService = new JwtService({ secret: JWT_SECRET });
    const service = new AdminSupportAccessService(
      { findById: async (id: string) => users.get(id) ?? null } as never,
      jwtService,
    );

    const result = await service.create("admin-1", "user-1");
    const payload = jwtService.verify(result.accessToken, {
      secret: JWT_SECRET,
      issuer: "orbmetrics-api",
      audience: "orbmetrics-web",
    });

    assert.equal(result.accessTokenMaxAgeSeconds, SUPPORT_ACCESS_TTL_SECONDS);
    assert.equal(payload.sub, "user-1");
    assert.equal(payload.purpose, "support_access");
    assert.equal(payload.act.sub, "admin-1");
    assert.equal(payload.aud, "orbmetrics-web");
    assert.equal(payload.iss, "orbmetrics-api");
    assert.equal(typeof payload.jti, "string");
    assert.equal(payload.exp - payload.iat, SUPPORT_ACCESS_TTL_SECONDS);
  });

  it("não permite acessar outra conta administrativa", async () => {
    const users = new Map([
      ["admin-1", user("admin-1", SystemRole.ADMIN)],
      ["admin-2", user("admin-2", SystemRole.ADMIN)],
    ]);
    const service = new AdminSupportAccessService(
      { findById: async (id: string) => users.get(id) ?? null } as never,
      new JwtService({ secret: JWT_SECRET }),
    );

    await assert.rejects(
      service.create("admin-1", "admin-2"),
      (error: { getStatus?: () => number; name?: string }) =>
        error.name === "ForbiddenException" && error.getStatus?.() === 403,
    );
  });
});
