import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validate } from "class-validator";
import { BillingPlan } from "@prisma/client";
import { firstValueFrom, of, throwError } from "rxjs";
import { AdminBillingOverviewController } from "../../../../../apps/api/src/admin/admin-billing-overview.controller";
import { AdminAuditInterceptor } from "../../../../../apps/api/src/admin/admin-audit.interceptor";
import { AdminBillingQueryDto, AdminCaktoWebhookQueryDto } from "../../../../../apps/api/src/admin/dto/admin-billing-query.dto";
import {
  AdminBillingManualAccessDto,
  AdminBillingManualAccessRevokeDto,
} from "../../../../../apps/api/src/admin/dto/admin-billing-manual-access.dto";

describe("Admin Billing | cortesia", () => {
  it("encaminha a consulta Cakto, valida seus filtros e aceita Free como origem", async () => {
    const queries: AdminCaktoWebhookQueryDto[] = [];
    const controller = new AdminBillingOverviewController({
      listAdminCaktoWebhooks: (query: AdminCaktoWebhookQueryDto) => { queries.push(query); },
    } as never);
    const defaults = new AdminCaktoWebhookQueryDto();
    assert.equal(defaults.status, "incidents");
    assert.equal(defaults.page, 1);
    assert.equal((await validate(defaults)).length, 0);
    const query = Object.assign(new AdminCaktoWebhookQueryDto(), { page: 2, status: "all", reference: "order-1" });
    assert.equal((await validate(query)).length, 0);
    await controller.listCaktoWebhooks(query);
    assert.deepEqual(queries, [query]);
    const invalid = Object.assign(new AdminCaktoWebhookQueryDto(), { page: 0, status: "invalid", reference: "a@b.com" });
    assert.equal((await validate(invalid)).length, 3);
    assert.equal((await validate(Object.assign(new AdminBillingQueryDto(), { accessSource: "FREE" }))).length, 0);
  });
  it("encaminha concessão, edição e revogação com a identidade do admin", async () => {
    const calls: unknown[][] = [];
    const service = {
      getAdminBilling: (...args: unknown[]) => { calls.push(["overview", ...args]); return { subscriptions: [] }; },
      grantManualAccess: (...args: unknown[]) => { calls.push(["grant", ...args]); return { active: true }; },
      updateManualAccess: (...args: unknown[]) => { calls.push(["update", ...args]); return { active: true }; },
      revokeManualAccess: (...args: unknown[]) => { calls.push(["revoke", ...args]); return { revoked: true }; },
    };
    const controller = new AdminBillingOverviewController(service as never);
    const request = { user: { id: "admin-1" } };
    const dto = {
      plan: BillingPlan.SCALE,
      mode: "FIXED" as const,
      endsAt: "2030-01-01T00:00:00.000Z",
      reason: "Parceria institucional",
    };

    await controller.getOverview({ page: 1, pageSize: 25, accessSource: "MANUAL" });
    await controller.grantManualAccess(request, "user-1", dto);
    await controller.updateManualAccess(request, "user-1", dto);
    await controller.revokeManualAccess(request, "user-1", { reason: "Fim da parceria" });

    assert.equal((calls[0]?.[1] as any).accessSource, "MANUAL");
    assert.deepEqual(calls[1], ["grant", {
      userId: "user-1", adminUserId: "admin-1", plan: BillingPlan.SCALE,
      mode: "FIXED", endsAt: new Date(dto.endsAt), reason: dto.reason,
    }]);
    assert.equal((calls[2]?.[1] as any).adminUserId, "admin-1");
    assert.deepEqual(calls[3], ["revoke", {
      userId: "user-1", adminUserId: "admin-1", reason: "Fim da parceria",
    }]);

    const permanent = {
      plan: BillingPlan.PRO,
      mode: "PERMANENT" as const,
      reason: "Uso interno autorizado",
    };
    await controller.grantManualAccess(request, "user-2", permanent);
    await controller.updateManualAccess(request, "user-2", permanent);
    assert.equal((calls[4]?.[1] as any).endsAt, null);
    assert.equal((calls[5]?.[1] as any).endsAt, null);
  });

  it("valida combinações de modo, data, plano e motivo", async () => {
    const valid = Object.assign(new AdminBillingManualAccessDto(), {
      plan: BillingPlan.PRO,
      mode: "FIXED",
      endsAt: "2030-01-01T00:00:00.000Z",
      reason: "Acesso autorizado",
    });
    assert.deepEqual(await validate(valid), []);

    const missingDate = Object.assign(new AdminBillingManualAccessDto(), {
      plan: BillingPlan.PRO,
      mode: "FIXED",
      reason: "Acesso autorizado",
    });
    assert.equal((await validate(missingDate)).some((error) => error.property === "endsAt"), true);

    const invalid = Object.assign(new AdminBillingManualAccessDto(), {
      plan: "INVALID",
      mode: "OTHER",
      reason: "x",
    });
    const properties = (await validate(invalid)).map((error) => error.property);
    assert.equal(properties.includes("plan"), true);
    assert.equal(properties.includes("mode"), true);
    assert.equal(properties.includes("reason"), true);

    const revoke = Object.assign(new AdminBillingManualAccessRevokeDto(), { reason: "x" });
    assert.equal((await validate(revoke))[0]?.property, "reason");
  });

  it("audita tentativa, sucesso e falha apenas com campos sanitizáveis", async () => {
    const events: any[] = [];
    const interceptor = new AdminAuditInterceptor({
      dispatchSafe: async (event: unknown) => { events.push(event); },
    } as never);
    const request = {
      method: "POST",
      originalUrl: "/admin/billing/users/user-1/manual-access",
      path: "/billing/users/user-1/manual-access",
      baseUrl: "/admin",
      route: { path: "/billing/users/:userId/manual-access" },
      params: { userId: "user-1" },
      body: {
        plan: "PRO", mode: "FIXED", endsAt: "2030-01-01T00:00:00.000Z",
        reason: "Parceria", accessToken: "secret",
      },
      headers: {},
      user: { id: "admin-1", systemRole: "ADMIN" },
    };
    const context = {
      getType: () => "http",
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ statusCode: 201 }),
      }),
    };

    await firstValueFrom(interceptor.intercept(context as never, { handle: () => of({ active: true }) }));
    assert.equal(events[0].outcome, "attempted");
    assert.deepEqual(events[0].requestedChange, {
      plan: "PRO", mode: "FIXED", endsAt: "2030-01-01T00:00:00.000Z", reason: "Parceria",
    });
    assert.equal(events[1].outcome, "succeeded");

    await assert.rejects(
      firstValueFrom(interceptor.intercept(context as never, {
        handle: () => throwError(() => new Error("negado")),
      })),
      /negado/,
    );
    assert.equal(events[events.length - 1].outcome, "failed");
  });
});
