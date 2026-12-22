import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

type Artifact = { id: number; name: string; expired: boolean; size_in_bytes: number; created_at: string };
type Result = { name: string; keptId: number; deleted: number; bytes: number; dryRun: boolean };
const { pruneCoverageArtifacts } = require("../../../prune-coverage-artifacts.cjs") as {
  pruneCoverageArtifacts: (input: { github: unknown; repo: { owner: string; repo: string }; dryRun?: boolean }) => Promise<Result[]>;
};
const repo = { owner: "owner", repo: "repo" };
function artifact(id: number, overrides: Partial<Artifact> = {}): Artifact {
  return { id, name: "backend-coverage", expired: false, size_in_bytes: 100, created_at: `2026-09-${String(id).padStart(2, "0")}T00:00:00Z`, ...overrides };
}
function fixture(artifacts: Artifact[]) {
  const removed: number[] = [];
  const fetched: number[] = [];
  const github = {
    paginate: async (_method: unknown, params: { name: string; per_page: number }) => {
      assert.equal(params.per_page, 100);
      return artifacts; // Include unrelated names to verify the local allowlist too.
    },
    rest: { actions: {
      listArtifactsForRepo: () => {},
      getArtifact: async ({ artifact_id }: { artifact_id: number }) => {
        fetched.push(artifact_id);
        return { data: artifacts.find((a) => a.id === artifact_id)! };
      },
      deleteArtifact: async ({ artifact_id }: { artifact_id: number }) => { removed.push(artifact_id); },
    } },
  };
  return { github, removed, fetched, run: (dryRun = false) => pruneCoverageArtifacts({ github, repo, dryRun }) };
}

describe("coverage artifact retention", () => {
  it("keeps one report per scope and never touches other artifacts", async () => {
    const f = fixture([artifact(2), artifact(1), artifact(3, { name: "web-coverage" }), artifact(4, { name: "web-coverage" }), artifact(5, { name: "release" })]);
    assert.deepEqual((await f.run()).map((r) => r.keptId), [2, 4]);
    assert.deepEqual(f.removed, [1, 3]);
  });
  it("does nothing without a nonempty live replacement", async () => {
    for (const artifacts of [[], [artifact(1, { expired: true })], [artifact(1, { size_in_bytes: 0 })]]) {
      const f = fixture(artifacts);
      assert.deepEqual(await f.run(), []);
      assert.deepEqual(f.removed, []);
    }
  });
  it("preserves a newer incomplete upload and the last complete report", async () => {
    const f = fixture([artifact(1), artifact(2), artifact(3, { size_in_bytes: 0 }), artifact(4, { expired: true })]);
    await f.run();
    assert.deepEqual(f.removed, [1]);
    assert.deepEqual(f.fetched, [2]);
  });
  it("handles multiple pages and same-time uploads deterministically", async () => {
    const items = Array.from({ length: 201 }, (_, i) => artifact(i + 1, { created_at: "2026-09-08T00:00:00Z" }));
    const f = fixture(items);
    assert.equal((await f.run())[0].keptId, 201);
    assert.equal(f.removed.length, 200);
  });
  it("retains all old reports if replacement expired or became empty", async () => {
    for (const override of [{ expired: true }, { size_in_bytes: 0 }]) {
      const f = fixture([artifact(1), artifact(2)]);
      f.github.rest.actions.getArtifact = async () => ({ data: artifact(2, override) });
      assert.deepEqual(await f.run(), []);
      assert.deepEqual(f.removed, []);
    }
  });
  it("fails closed when replacement lookup or listing fails", async () => {
    const error = new Error("unavailable");
    const f = fixture([artifact(1), artifact(2)]);
    f.github.rest.actions.getArtifact = async () => { throw error; };
    await assert.rejects(f.run(), (err) => err === error);
    assert.deepEqual(f.removed, []);
    f.github.paginate = async () => { throw error; };
    await assert.rejects(f.run(), (err) => err === error);
  });
  it("tolerates concurrent removal but propagates permission and rate errors", async () => {
    for (const status of [404, 403, 429]) {
      const f = fixture([artifact(1), artifact(2)]);
      const error = Object.assign(new Error("request failed"), { status });
      f.github.rest.actions.deleteArtifact = async () => { throw error; };
      if (status === 404) assert.equal((await f.run())[0].deleted, 0);
      else await assert.rejects(f.run(), (err) => err === error);
    }
  });
  it("dry run reports exact reclaimable bytes without deleting", async () => {
    const f = fixture([artifact(1), artifact(2)]);
    assert.deepEqual(await f.run(true), [{ name: "backend-coverage", keptId: 2, deleted: 1, bytes: 100, dryRun: true }]);
    assert.deepEqual(f.removed, []);
  });
  it("is idempotent on repeated cleanup", async () => {
    const f = fixture([artifact(1)]);
    await f.run(); await f.run();
    assert.deepEqual(f.removed, []);
  });
});
