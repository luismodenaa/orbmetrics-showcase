import * as assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  CI_FAILURE_MESSAGE,
  LOCAL_LIMITATION_MESSAGE,
  resolveLockContentionVerdict,
} from "../../integration/core/order-quota/lock-contention-requirement";

const root = join(__dirname, "../../../..");

describe("exigência de prova de contenção de lock no CI", () => {
  it("probe incapaz no GitHub Actions falha em vez de passar vazio", () => {
    assert.equal(resolveLockContentionVerdict(false, { GITHUB_ACTIONS: "true" }), "ci-failure");
    assert.equal(resolveLockContentionVerdict(false, { GITHUB_ACTIONS: "true", CI: "true" }), "ci-failure");
    assert.match(CI_FAILURE_MESSAGE, /PostgreSQL real/);
  });

  it("probe capaz executa as asserções reais, inclusive no Actions", () => {
    assert.equal(resolveLockContentionVerdict(true, { GITHUB_ACTIONS: "true" }), "run");
    assert.equal(resolveLockContentionVerdict(true, {}), "run");
  });

  it("fora do Actions a limitação é declarada sem alegar prova", () => {
    assert.equal(resolveLockContentionVerdict(false, {}), "local-limitation");
    assert.equal(resolveLockContentionVerdict(false, { CI: "true" }), "local-limitation");
    assert.match(LOCAL_LIMITATION_MESSAGE, /NÃO foi provada/);
  });
});
