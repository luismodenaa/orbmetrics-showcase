import * as assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, it } from "node:test";

const repositoryRoot = resolve(process.cwd());

function filesUnder(directory: string): string[] {
  const absoluteDirectory = join(repositoryRoot, directory);
  return readdirSync(absoluteDirectory).flatMap((entry) => {
    const path = join(absoluteDirectory, entry);
    return statSync(path).isDirectory()
      ? filesUnder(relative(repositoryRoot, path))
      : [relative(repositoryRoot, path)];
  });
}

describe("ARCH-003 | limites da bateria crítica", () => {
  it("mantém specs fora do código de produção", () => {
    const misplacedSpecs = [
      ...filesUnder("apps/api"),
      ...filesUnder("apps/workers"),
      ...filesUnder("core"),
    ]
      .filter((path) => /\.(spec|test)\.ts$/.test(path))
      .sort();

    assert.deepEqual(misplacedSpecs, [], `Specs devem ficar em tests/: ${misplacedSpecs.join(", ")}`);
  });

  it("não amplia as exceções legadas que leem dados transacionais em analytics", () => {
    const analyticsFiles = [
      ...filesUnder("apps/api/src/dashboard"),
      ...filesUnder("apps/api/src/ads"),
    ].filter((path) => path.endsWith(".ts"));
    const transactionalReaders = analyticsFiles
      .filter((path) =>
        /\b(OrderRepository|ItemRepository|OrderCostsQuery)\b/.test(
          readFileSync(join(repositoryRoot, path), "utf8"),
        ),
      )
      .sort();

    // Intentional change (refactor 888609be): these legacy readers moved to core
    // (dashboard-analytics / ads-analytics) and no longer live under apps/api.
    // Removed from the allowlist: ads-campaign-detail, ads-items, revenue-chart,
    // revenue-overview, top-items. Do not add entries back; new readers must not appear.
    assert.deepEqual(transactionalReaders, [
      "apps/api/src/dashboard/queries/sales-heatmap.query.ts",
    ]);
  });

  it("não permite PrismaService dentro dos módulos analíticos da API", () => {
    const directPrismaReaders = [
      ...filesUnder("apps/api/src/dashboard"),
      ...filesUnder("apps/api/src/ads"),
    ]
      .filter((path) => path.endsWith(".ts"))
      .filter((path) =>
        /\bPrismaService\b/.test(
          readFileSync(join(repositoryRoot, path), "utf8"),
        ),
      );

    assert.deepEqual(directPrismaReaders, []);
  });
});
