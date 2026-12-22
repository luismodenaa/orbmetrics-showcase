import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { of } from "rxjs";
import { SupportAccessReadonlyInterceptor } from "@orbmetrics/api/auth/support-access-readonly.interceptor";

function context(method: string, authPurpose: string) {
  return {
    getType: () => "http",
    switchToHttp: () => ({
      getRequest: () => ({ method, user: { authPurpose } }),
    }),
  } as never;
}

describe("SupportAccessReadonlyInterceptor", () => {
  it("permite leituras durante o modo suporte", () => {
    const interceptor = new SupportAccessReadonlyInterceptor();
    const result = interceptor.intercept(context("GET", "support_access"), {
      handle: () => of("ok"),
    });

    assert.ok(result);
  });

  it("bloqueia mutações durante o modo suporte", () => {
    const interceptor = new SupportAccessReadonlyInterceptor();

    assert.throws(
      () =>
        interceptor.intercept(context("PATCH", "support_access"), {
          handle: () => of("unexpected"),
        }),
      (error: { getStatus?: () => number; name?: string }) =>
        error.name === "ForbiddenException" && error.getStatus?.() === 403,
    );
  });

  it("não interfere em sessões comuns ou administrativas", () => {
    const interceptor = new SupportAccessReadonlyInterceptor();
    const result = interceptor.intercept(context("POST", "user_access"), {
      handle: () => of("ok"),
    });

    assert.ok(result);
  });
});
