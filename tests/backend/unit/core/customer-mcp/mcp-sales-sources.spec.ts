import * as assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const root = join(__dirname, "../../../../../core/src/customer-mcp");
const read = (relative: string) => readFileSync(join(root, relative), "utf8");

/** Raw/transactional or reconstructed-cost sources that must never feed analytical sales reads. */
const FORBIDDEN_SOURCES =
  /OrderCostsQuery|OrderRepository|findConfirmedOrdersForMetrics|\.order\.|\.orders\.|getItemCostAggregates|getDashboardCostsForRanges|RevenueOverviewQuery|RevenueChartQuery|TopItemsQuery|ItemRepository|0\.14/;

describe("customer MCP sales sources", () => {
  it("reads sales only from snapshots: no order, current item cost/price or fallback assumptions", () => {
    for (const file of ["services/mcp-sales-read.service.ts", "repositories/mcp-sales-snapshot.repository.ts", "interfaces/i-mcp-sales-snapshot.repository.ts"]) {
      assert.doesNotMatch(read(file).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""), FORBIDDEN_SOURCES, file);
    }
  });

  it("reads costs only from the persisted estimates: no current Item cost, no variation lookup, no Ads columns", () => {
    // Previously the repository had no cost access at all; now ItemSalesCostSnapshot (estimates persisted at
    // materialization) is the only cost source, and nothing recomputes from the live Item cost.
    const source = read("repositories/mcp-sales-snapshot.repository.ts").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.match(source, /itemSalesCostSnapshot/);
    for (const forbidden of ["adSpend", "grossProfit", "profitMargin", "variations", "externalVariationId", "cost:", "unitCost", "resolveRegisteredUnitCost"]) {
      assert.ok(!source.includes(forbidden), forbidden);
    }
    const service = read("services/mcp-sales-read.service.ts");
    assert.ok(!service.includes("resolveRegisteredUnitCost"), "the unit cost is resolved only when the snapshot is materialized");
    assert.match(service, /profit\.formulas/, "profit comes from the shared canonical formula");
  });

  it("only uses the Item table to enrich identification, selecting title and sku and no metric column", () => {
    const source = read("repositories/mcp-sales-snapshot.repository.ts");
    const itemSelect = /item\.findMany\([\s\S]*?select: \{([^}]*)\}/.exec(source)?.[1] ?? "";
    assert.deepEqual(itemSelect.split(",").map((part) => part.split(":")[0].trim()).filter(Boolean).sort(), ["externalId", "marketplaceAccountId", "sku", "title"]);
  });

  it("no longer wires order-based dashboard queries into the customer MCP sales path", () => {
    const module = read("customer-mcp-tools.module.ts");
    for (const query of ["RevenueOverviewQuery", "RevenueChartQuery", "TopItemsQuery"]) {
      assert.ok(!module.includes(query), query);
    }
    assert.match(module, /McpSalesSnapshotRepository/);
    assert.match(module, /MCP_SALES_SNAPSHOT_REPOSITORY/);
  });
});
