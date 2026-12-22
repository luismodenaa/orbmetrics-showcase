import * as assert from "node:assert/strict";
import { it } from "node:test";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { AppModule } from "../../../../../apps/api/src/app.module";
import { AdsModule } from "../../../../../apps/api/src/ads/ads.module";
import { AdsAnalyticsModule } from "@orbmetrics/core/ads-analytics/ads-analytics.module";
import { ApiMcpConnectionsModule } from "../../../../../apps/api/src/mcp-connections/mcp-connections.module";
import { CustomerMcpModule } from "@orbmetrics/core/customer-mcp/customer-mcp.module";
import { CustomerMcpDatabaseModule } from "@orbmetrics/core/customer-mcp/customer-mcp-database.module";
import { CustomerMcpToolsModule } from "@orbmetrics/core/customer-mcp/customer-mcp-tools.module";
import { SyncModule } from "../../../../../apps/workers/src/sync/sync.module";

// Carregar o grafo real de AppModule leva ~50 s sob cobertura (medido: app.module 48,7 s, sync 12,5 s).
// O timeout cobre esse custo de importação; é o tempo de carga, não tolerância a falha de asserção.
const IMPORT_BUDGET_MS = 180_000;

// Metadados REAIS de decorator (Reflect), sem instanciar nenhum módulo: não há NestFactory,
// não há providers criados, nenhuma conexão com Redis, Postgres, BullMQ ou scheduler.
// O objetivo é provar as ligações alteradas dos imports e o isolamento da API e do worker.

/** Lê imports do @Module real; um módulo sem metadado de imports devolve lista vazia. */
function importsOf(target: unknown): unknown[] {
  return (Reflect.getMetadata(MODULE_METADATA.IMPORTS, target as object) as unknown[] | undefined) ?? [];
}

function providersOf(target: unknown): unknown[] {
  return (Reflect.getMetadata(MODULE_METADATA.PROVIDERS, target as object) as unknown[] | undefined) ?? [];
}

/** Resolve o nome de um provider que pode ser uma classe ou um objeto { provide }. */
function providerName(entry: unknown): string {
  if (typeof entry === "function") return entry.name;
  if (entry && typeof entry === "object" && "provide" in entry) {
    const token = (entry as { provide: unknown }).provide;
    return typeof token === "function" ? token.name : String(token);
  }
  return String(entry);
}

it("AppModule importa ApiMcpConnectionsModule e não registra o banco dedicado do MCP", { timeout: IMPORT_BUDGET_MS }, () => {
  const imports = importsOf(AppModule);
  assert.ok(imports.includes(ApiMcpConnectionsModule), "the API root wires the customer MCP connections module");
  assert.ok(
    !imports.includes(CustomerMcpDatabaseModule),
    "the API root never imports the dedicated customer MCP database module (that belongs to the MCP process)",
  );
  assert.ok(
    !imports.includes(CustomerMcpToolsModule),
    "the API root does not compose the MCP tools read path",
  );
});

it("ApiMcpConnectionsModule compõe o grafo de conexões MCP e o controller", { timeout: IMPORT_BUDGET_MS }, () => {
  const imports = importsOf(ApiMcpConnectionsModule);
  assert.ok(imports.includes(CustomerMcpModule), "connections use the MCP core module for the service and authorization");
  const providers = providersOf(ApiMcpConnectionsModule).map(providerName);
  assert.ok(providers.includes("UserAccessOnlyGuard"), "the user_access guard is provided in this module");
});

it("AdsModule importa AdsAnalyticsModule e não duplica os quatro Query Objects movidos", { timeout: IMPORT_BUDGET_MS }, () => {
  const imports = importsOf(AdsModule);
  assert.ok(imports.includes(AdsAnalyticsModule), "the canonical Ads query objects come from AdsAnalyticsModule");
  const providers = providersOf(AdsModule).map(providerName);
  for (const moved of ["AdsOverviewQuery", "AdsCampaignsQuery", "AdsCampaignDetailQuery", "AdsItemsQuery"]) {
    assert.ok(!providers.includes(moved), `${moved} is not redeclared as a local provider of AdsModule`);
  }
  assert.deepEqual(providers.slice().sort(), ["AdsService", "ShopeeAdsReadService"]);
});

it("SyncModule importa CustomerMcpModule para a purga de auditoria do worker", { timeout: IMPORT_BUDGET_MS }, () => {
  const imports = importsOf(SyncModule);
  assert.ok(
    imports.includes(CustomerMcpModule),
    "the maintenance scheduler reaches McpAuditService through CustomerMcpModule",
  );
  assert.ok(
    !imports.includes(CustomerMcpDatabaseModule),
    "workers do not compose the MCP database module: the purge uses the worker's own database",
  );
});
