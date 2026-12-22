import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyRefreshFailure } from "./auth-refresh-policy.ts";

describe("classifyRefreshFailure", () => {
  it("trata somente refresh malformado ou rejeitado como sessão inválida", () => {
    assert.equal(classifyRefreshFailure(400), "invalid");
    assert.equal(classifyRefreshFailure(401), "invalid");
  });

  it("preserva a sessão em throttle, indisponibilidade e timeout", () => {
    assert.equal(classifyRefreshFailure(429), "transient");
    assert.equal(classifyRefreshFailure(503), "transient");
    assert.equal(classifyRefreshFailure(undefined), "transient");
  });
});
