import * as assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const { COVERAGE_SCOPES } = require("../../../check-coverage.cjs") as {
  COVERAGE_SCOPES: Record<string, string[]>;
};

const repositoryRoot = resolve(process.cwd());

describe("coverage | escopos do ratchet e coleta", () => {
  it("mantém operational-mcp e customer-mcp no escopo API e no global", () => {
    assert.ok(COVERAGE_SCOPES.api.includes("apps/api/src/"));
    assert.ok(COVERAGE_SCOPES.api.includes("apps/operational-mcp/src/"));
    assert.ok(COVERAGE_SCOPES.api.includes("apps/customer-mcp/src/"));
    assert.ok(COVERAGE_SCOPES.global.includes("apps/customer-mcp/src/"));
    assert.ok(COVERAGE_SCOPES.global.includes("core/src/"));
    assert.ok(COVERAGE_SCOPES.global.includes("apps/workers/src/"));
  });

  it("coleta cobertura do customer-mcp no NYC, sem ampliar exclusões", () => {
    const source = readFileSync(join(repositoryRoot, "tests/run-coverage.cjs"), "utf8");
    assert.ok(source.includes("'--include=apps/customer-mcp/src/**/*.ts'"));
    assert.ok(source.includes("'--include=apps/operational-mcp/src/**/*.ts'"));
  });
});
