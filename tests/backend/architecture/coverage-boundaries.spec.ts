import * as assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import ts = require("typescript");

interface CoverageExclusions {
  entrypoints: string[];
  typeOnly: string[];
}

type CoverageMetric = "statements" | "branches" | "functions" | "lines";
type CoverageThresholds = Record<
  "core" | "api" | "workers" | "global",
  Record<CoverageMetric, number>
>;

const repositoryRoot = resolve(process.cwd());
const sourceRoots = [
  "core/src",
  "apps/api/src",
  "apps/operational-mcp/src",
  "apps/customer-mcp/src",
  "apps/workers/src",
];
// Only the customer MCP root may be absent (workspace still being implemented);
// every other root must exist, so a moved or renamed root still fails loudly.
const optionalSourceRoots = new Set(["apps/customer-mcp/src"]);
const exclusions = JSON.parse(
  readFileSync(
    join(repositoryRoot, "tests/backend/coverage-exclusions.json"),
    "utf8",
  ),
) as CoverageExclusions;
const thresholds = JSON.parse(
  readFileSync(
    join(repositoryRoot, "tests/backend/coverage-thresholds.json"),
    "utf8",
  ),
) as CoverageThresholds;

function filesUnder(directory: string): string[] {
  const absoluteDirectory = join(repositoryRoot, directory);
  return readdirSync(absoluteDirectory).flatMap((entry) => {
    const file = join(absoluteDirectory, entry);
    return statSync(file).isDirectory()
      ? filesUnder(relative(repositoryRoot, file))
      : [relative(repositoryRoot, file)];
  });
}

function emitsRuntimeCode(file: string): boolean {
  const source = readFileSync(join(repositoryRoot, file), "utf8");
  const javascript = ts
    .transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2021,
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
      },
    })
    .outputText.replace(/^"use strict";\s*/, "")
    .replace(
      /^Object\.defineProperty\(exports, "__esModule", \{ value: true \}\);\s*/,
      "",
    )
    .trim();

  return javascript.length > 0;
}

describe("coverage | denominador executável", () => {
  it("mantém a lista type-only exata e sem código executável", () => {
    const detected = sourceRoots
      .flatMap((root) =>
        optionalSourceRoots.has(root) && !existsSync(join(repositoryRoot, root))
          ? []
          : filesUnder(root),
      )
      .filter((file) => file.endsWith(".ts"))
      .filter((file) => !/\.(spec|test)\.ts$/.test(file))
      .filter((file) => !emitsRuntimeCode(file))
      .sort();

    assert.deepEqual(exclusions.typeOnly, detected);
  });

  it("limita entrypoints excluídos aos bootstraps e ao barrel público", () => {
    assert.deepEqual(exclusions.entrypoints, [
      "apps/api/src/main.ts",
      "apps/workers/src/main.ts",
      "core/src/index.ts",
    ]);

    for (const file of exclusions.entrypoints) {
      assert.equal(statSync(join(repositoryRoot, file)).isFile(), true);
    }
  });

  it("mantém ratchet nas quatro métricas de todos os pacotes", () => {
    const scopes = ["core", "api", "workers", "global"] as const;
    const metrics: CoverageMetric[] = [
      "statements",
      "branches",
      "functions",
      "lines",
    ];

    assert.deepEqual(Object.keys(thresholds), scopes);
    for (const scope of scopes) {
      assert.deepEqual(Object.keys(thresholds[scope]), metrics);
      for (const metric of metrics) {
        assert.equal(Number.isFinite(thresholds[scope][metric]), true);
        assert.equal(thresholds[scope][metric] > 0, true);
        assert.equal(thresholds[scope][metric] <= 90, true);
      }
    }
  });
});
