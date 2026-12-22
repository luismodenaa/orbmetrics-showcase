import * as assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, it } from "node:test";

interface CoverageExclusions {
  entrypoints: string[];
  typeOnly: string[];
}

const repositoryRoot = resolve(process.cwd());
const exclusions = JSON.parse(
  readFileSync(
    join(repositoryRoot, "tests/backend/coverage-exclusions.json"),
    "utf8",
  ),
) as CoverageExclusions;
const ignored = new Set([...exclusions.entrypoints, ...exclusions.typeOnly]);

function sourceFiles(directory: string): string[] {
  const absoluteDirectory = join(repositoryRoot, directory);
  return readdirSync(absoluteDirectory).flatMap((entry) => {
    const file = join(absoluteDirectory, entry);
    if (statSync(file).isDirectory()) {
      return sourceFiles(relative(repositoryRoot, file));
    }

    const repositoryPath = relative(repositoryRoot, file).split("\\").join("/");
    return file.endsWith(".ts") && !/\.(spec|test)\.ts$/.test(file)
      ? [repositoryPath]
      : [];
  });
}

describe("módulos executáveis do backend", () => {
  it("carrega todo módulo contabilizado sem depender do bootstrap", () => {
    const files = ["core/src", "apps/api/src", "apps/workers/src"]
      .flatMap(sourceFiles)
      .filter((file) => !ignored.has(file))
      .sort();

    assert.equal(files.length > 400, true);
    for (const file of files) {
      assert.doesNotThrow(
        () => require(join(repositoryRoot, file)),
        `Falha ao carregar ${file}`,
      );
    }
  });
});
