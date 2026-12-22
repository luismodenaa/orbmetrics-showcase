import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  generateMcpToken,
  hashMcpToken,
  isWellFormedMcpToken,
  mcpTokenHint,
} from "@orbmetrics/core/customer-mcp/helpers/mcp-token";

describe("MCP opaque token", () => {
  it("generates a well formed token whose hash is the only derived value", () => {
    const generated = generateMcpToken();
    assert.ok(isWellFormedMcpToken(generated.token));
    assert.equal(generated.tokenHash, hashMcpToken(generated.token));
    assert.match(generated.tokenHash, /^[0-9a-f]{64}$/);
    assert.equal(generated.token.includes(generated.tokenHash), false);
  });

  it("uses a public identifier independent from the secret", () => {
    const generated = generateMcpToken();
    const secret = generated.token.split(".")[1];
    assert.equal(secret.includes(generated.publicId), false);
    assert.equal(generated.publicId.length, 12);
    assert.equal(mcpTokenHint(generated.publicId), `omcp_${generated.publicId}…`);
    assert.equal(mcpTokenHint(generated.publicId).includes(secret.slice(0, 4)), false);
  });

  it("does not repeat across generations", () => {
    const first = generateMcpToken();
    const second = generateMcpToken();
    assert.notEqual(first.token, second.token);
    assert.notEqual(first.publicId, second.publicId);
    assert.notEqual(first.tokenHash, second.tokenHash);
  });

  it("rejects values that are not exactly the issued shape", () => {
    const { token } = generateMcpToken();
    for (const value of [undefined, null, 42, "", "Bearer x", `${token}x`, token.slice(1), `${token} `]) {
      assert.equal(isWellFormedMcpToken(value), false);
    }
    assert.equal(isWellFormedMcpToken("eyJhbGciOiJIUzI1NiJ9.e30.signature"), false);
  });
});
