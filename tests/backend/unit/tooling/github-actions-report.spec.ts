import * as assert from "node:assert/strict";
import { describe, it } from "node:test";

interface ParsedReport {
  totals: Record<string, number>;
  failures: Array<{
    name: string;
    message: string;
    file?: string;
    line?: number;
    column?: number;
  }>;
}

const { aggregateCoverage, parseJunitReport, testSummary } = require(
  "../../../github-actions-report.cjs"
) as {
  aggregateCoverage: (
    summary: Record<string, unknown>,
    repositoryRoot: string,
    prefixes: string[],
  ) => Record<string, number> | undefined;
  parseJunitReport: (xml: string, repositoryRoot?: string) => ParsedReport;
  testSummary: (title: string, report: ParsedReport) => string;
};

describe("TEST-REPORT | relatório nativo do GitHub Actions", () => {
  it("extrai totais, falha e localização do JUnit do Node", () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
      <testsuites>
        <testsuite tests="2" failures="1">
          <testcase name="passa" file="/home/runner/work/orbmetrics/orbmetrics/tests/pass.spec.ts"/>
          <testcase name="limite inclusivo" file="/home/runner/work/orbmetrics/orbmetrics/tests/date.spec.ts" failure="Missing expected exception.">
            <failure message="Missing expected exception.">
              AssertionError at TestContext.&lt;anonymous> (/home/runner/work/orbmetrics/orbmetrics/tests/date.spec.ts:42:7)
            </failure>
          </testcase>
        </testsuite>
        <!-- tests 2 -->
        <!-- suites 1 -->
        <!-- pass 1 -->
        <!-- fail 1 -->
        <!-- skipped 0 -->
        <!-- duration_ms 1250 -->
      </testsuites>`;

    const report = parseJunitReport(
      xml,
      "/home/runner/work/orbmetrics/orbmetrics",
    );

    assert.deepEqual(report.totals, {
      tests: 2,
      suites: 1,
      pass: 1,
      fail: 1,
      skipped: 0,
      duration_ms: 1250,
    });
    assert.deepEqual(report.failures, [
      {
        name: "limite inclusivo",
        message: "Missing expected exception.",
        details:
          "AssertionError at TestContext.<anonymous> (/home/runner/work/orbmetrics/orbmetrics/tests/date.spec.ts:42:7)",
        file: "tests/date.spec.ts",
        line: 42,
        column: 7,
      },
    ]);
    assert.match(testSummary("Testes rápidos", report), /❌ Testes rápidos/);
    assert.match(testSummary("Testes rápidos", report), /2 \| 1 \| 1/);
  });

  it("agrega coverage somente dentro do escopo informado", () => {
    const metric = (covered: number, total: number) => ({ covered, total });
    const summary = {
      "/repo/core/src/a.ts": {
        statements: metric(8, 10),
        branches: metric(4, 5),
        functions: metric(3, 4),
        lines: metric(8, 10),
      },
      "/repo/apps/api/src/a.ts": {
        statements: metric(1, 10),
        branches: metric(1, 10),
        functions: metric(1, 10),
        lines: metric(1, 10),
      },
    };

    assert.deepEqual(aggregateCoverage(summary, "/repo", ["core/src/"]), {
      statements: 80,
      branches: 80,
      functions: 75,
      lines: 80,
    });
  });
});
