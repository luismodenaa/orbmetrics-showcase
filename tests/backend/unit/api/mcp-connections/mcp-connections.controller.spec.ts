import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validate } from "class-validator";
import { plainToInstance } from "class-transformer";
import type { IMcpConnectionService } from "@orbmetrics/core";
import { CreateMcpConnectionDto } from "@orbmetrics/api/mcp-connections/dto/create-mcp-connection.dto";
import { ListMcpConnectionsDto } from "@orbmetrics/api/mcp-connections/dto/list-mcp-connections.dto";
import { McpConnectionsController } from "@orbmetrics/api/mcp-connections/mcp-connections.controller";
import { UserAccessOnlyGuard } from "@orbmetrics/api/mcp-connections/user-access-only.guard";

function serviceDouble() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const record = (method: string, value: unknown) => async (...args: unknown[]) => {
    calls.push({ method, args });
    return value;
  };
  const service = {
    overview: record("overview", { eligible: true }),
    create: record("create", { token: "t" }),
    list: record("list", { items: [] }),
    revoke: record("revoke", undefined),
  } as unknown as IMcpConnectionService;
  return { service, calls };
}

const memberRequest = {
  user: {
    id: "member-1",
    isMember: true,
    ownerId: "owner-1",
    ownerName: "Dona",
    permissions: { "ads.overview": { access: "read" } },
  },
} as never;

const ownerRequest = {
  user: { id: "owner-1", isMember: false, ownerId: null, ownerName: null, permissions: null },
} as never;

describe("McpConnectionsController", () => {
  it("builds the principal from the verified session, never from client input", async () => {
    const { service, calls } = serviceDouble();
    const controller = new McpConnectionsController(service);
    await controller.overview(memberRequest);
    await controller.overview(ownerRequest);
    assert.deepEqual(calls[0].args[0], {
      userId: "member-1",
      ownerId: "owner-1",
      isMember: true,
      permissions: { "ads.overview": { access: "read" } },
      ownerName: "Dona",
    });
    assert.deepEqual(calls[1].args[0], {
      userId: "owner-1",
      ownerId: "owner-1",
      isMember: false,
      permissions: null,
      ownerName: null,
    });
  });

  it("delegates create, list (default scope mine) and revoke without business rules", async () => {
    const { service, calls } = serviceDouble();
    const controller = new McpConnectionsController(service);
    const dto = { name: "x", expiresInDays: 30, accountIds: ["a"], consent: true } as CreateMcpConnectionDto;
    assert.deepEqual(await controller.create(ownerRequest, dto), { token: "t" });
    await controller.list(ownerRequest, {});
    await controller.list(ownerRequest, { scope: "team" });
    assert.equal(await controller.revoke(ownerRequest, "conn-1"), undefined);
    assert.deepEqual(calls.map((call) => call.method), ["create", "list", "list", "revoke"]);
    assert.equal(calls[1].args[1], "mine");
    assert.equal(calls[2].args[1], "team");
    assert.equal(calls[3].args[1], "conn-1");
  });
});

describe("UserAccessOnlyGuard", () => {
  const contextFor = (authPurpose?: string) =>
    ({ switchToHttp: () => ({ getRequest: () => ({ user: authPurpose ? { authPurpose } : undefined }) }) }) as never;

  /**
   * The workspace holds two copies of @nestjs/common (root and apps/api), so the exception class thrown by the guard
   * is not the one this spec could import. The contract that matters is the HTTP response: status 403 and the MCP body.
   */
  const rejection = (run: () => unknown) => {
    try {
      run();
    } catch (error) {
      const http = error as { getStatus?: () => number; getResponse?: () => unknown };
      assert.equal(typeof http.getStatus, "function", "the guard must throw an HTTP exception");
      return { status: http.getStatus?.(), body: http.getResponse?.() };
    }
    return null;
  };
  const FORBIDDEN = {
    status: 403,
    body: { message: "Ação disponível somente em sessão de usuário", code: "MCP_USER_SESSION_REQUIRED" },
  };

  it("accepts only ordinary user sessions", () => {
    const guard = new UserAccessOnlyGuard();
    assert.equal(guard.canActivate(contextFor("user_access")), true);
    assert.equal(rejection(() => guard.canActivate(contextFor("user_access"))), null, "an ordinary session is not rejected");
    for (const purpose of ["support_access", "admin_access", "other", undefined]) {
      assert.deepEqual(rejection(() => guard.canActivate(contextFor(purpose))), FORBIDDEN, String(purpose));
    }
  });

  it("rejects a request without a user, an empty purpose and a lookalike purpose with the same 403 contract", () => {
    const guard = new UserAccessOnlyGuard();
    const withoutUser = { switchToHttp: () => ({ getRequest: () => ({}) }) } as never;
    assert.deepEqual(rejection(() => guard.canActivate(withoutUser)), FORBIDDEN);
    for (const purpose of ["", "USER_ACCESS", "user_access ", "user-access"]) {
      assert.deepEqual(rejection(() => guard.canActivate(contextFor(purpose))), FORBIDDEN, JSON.stringify(purpose));
    }
  });
});

describe("MCP connection DTOs", () => {
  const valid = { name: "Claude Code", expiresInDays: 30, accountIds: ["acc-1"], consent: true };

  async function errors(payload: object) {
    return (await validate(plainToInstance(CreateMcpConnectionDto, payload))).map((item) => item.property);
  }

  it("accepts a well formed request", async () => {
    assert.deepEqual(await errors(valid), []);
  });

  it("rejects invalid names, expiry, accounts and missing consent", async () => {
    assert.ok((await errors({ ...valid, name: "" })).includes("name"));
    assert.ok((await errors({ ...valid, name: "a\u0007b" })).includes("name"));
    assert.ok((await errors({ ...valid, name: "x".repeat(81) })).includes("name"));
    assert.ok((await errors({ ...valid, expiresInDays: 0 })).includes("expiresInDays"));
    assert.ok((await errors({ ...valid, expiresInDays: 91 })).includes("expiresInDays"));
    assert.ok((await errors({ ...valid, expiresInDays: 1.5 })).includes("expiresInDays"));
    assert.ok((await errors({ ...valid, accountIds: [] })).includes("accountIds"));
    assert.ok((await errors({ ...valid, accountIds: ["bad id!"] })).includes("accountIds"));
    assert.ok((await errors({ ...valid, accountIds: Array.from({ length: 21 }, (_, i) => `a${i}`) })).includes("accountIds"));
    assert.ok((await errors({ ...valid, consent: false })).includes("consent"));
    assert.ok((await errors({ ...valid, consent: undefined })).includes("consent"));
  });

  it("validates the list scope", async () => {
    const check = async (scope: unknown) => validate(plainToInstance(ListMcpConnectionsDto, { scope }));
    assert.equal((await check(undefined)).length, 0);
    assert.equal((await check("mine")).length, 0);
    assert.equal((await check("team")).length, 0);
    assert.equal((await check("all")).length, 1);
  });
});
