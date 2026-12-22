import * as assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const root = resolve(__dirname, "../../../..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8");

describe("Node runtime security baseline", () => {
  it("uses the patched Node 24 release for local development", () => {
    assert.equal(read(".nvmrc").trim(), "24.22.1");
  });

  for (const app of ["api", "workers", "web"]) {
    it(`uses the patched runtime in every ${app} image stage`, () => {
      const stages = [...read(`Dockerfile.${app}`).matchAll(/^FROM\s+(\S+)/gm)];
      assert.equal(stages.length, 2);
      for (const stage of stages) {
        assert.equal(stage[1], "node:24.22.1-alpine");
      }
    });
  }
});
