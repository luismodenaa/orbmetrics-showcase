import * as assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

describe("TOOLING | integração local isolada", () => {
  it("usa um project name próprio e não remove containers de desenvolvimento", () => {
    const source = readFileSync(
      resolve(process.cwd(), "tests/run-integration-local.cjs"),
      "utf8",
    );

    assert.match(source, /'--project-name',\s*'orbmetrics-test'/);
    assert.match(source, /'docker-compose\.test\.yml'/);
  });
});
