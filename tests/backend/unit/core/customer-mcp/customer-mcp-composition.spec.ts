import * as assert from "node:assert/strict";
import { it } from "node:test";
import { NestFactory } from "@nestjs/core";
import { CustomerMcpAppModule } from "../../../../../apps/customer-mcp/src/bootstrap/customer-mcp-app.module";
import { CustomerMcpDatabase } from "@orbmetrics/core/customer-mcp/repositories/customer-mcp-database";
import { PrismaService } from "@orbmetrics/core/prisma/prisma.service";
import { MCP_TOOL_SERVICE } from "@orbmetrics/core/customer-mcp/interfaces/mcp-tool.types";
import { McpAdsReadService } from "@orbmetrics/core/customer-mcp/services/mcp-ads-read.service";
import { AdsCampaignsQuery } from "@orbmetrics/core/ads-analytics/queries/ads-campaigns.query";
import { AdsCampaignDetailQuery } from "@orbmetrics/core/ads-analytics/queries/ads-campaign-detail.query";
import { AdsItemsQuery } from "@orbmetrics/core/ads-analytics/queries/ads-items.query";
import { AdsOverviewQuery } from "@orbmetrics/core/ads-analytics/queries/ads-overview.query";
import { SnapshotRepository } from "@orbmetrics/core/snapshots/snapshot.repository";
import { McpSnapshotRepository } from "@orbmetrics/core/customer-mcp/repositories/mcp-snapshot.repository";

// Composição real do root da aplicação (CustomerMcpAppModule). O banco dedicado é o único
// recurso externo e não abre conexão: o teste só exige que o provider exista e resolva.
// Nenhum bootstrap, fila, scheduler ou listener é iniciado.

const SYNTHETIC_ENV = { CUSTOMER_MCP_DATABASE_URL: "postgresql://qa-synthetic:qa-synthetic@127.0.0.1:1/qa" };

async function withSyntheticEnv<T>(run: () => Promise<T>): Promise<T> {
  const previous = { ...process.env };
  Object.assign(process.env, SYNTHETIC_ENV);
  try {
    return await run();
  } finally {
    for (const key of Object.keys(SYNTHETIC_ENV)) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}

it("compõe o root real: banco dedicado e PrismaService exportado apontam para o mesmo provider", async () => {
  await withSyntheticEnv(async () => {
    const context = await NestFactory.createApplicationContext(CustomerMcpAppModule, {
      logger: false,
      abortOnError: false,
    });
    try {
      assert.ok(context.get(CustomerMcpDatabase), "dedicated database provider resolves");
      assert.equal(context.get(PrismaService), context.get(CustomerMcpDatabase));
    } finally {
      await context.close();
    }
  });
});

it("resolve o serviço de ferramentas e as quatro queries de Ads com o token de snapshot MCP", async () => {
  await withSyntheticEnv(async () => {
    const context = await NestFactory.createApplicationContext(CustomerMcpAppModule, {
      logger: false,
      abortOnError: false,
    });
    try {
      assert.ok(context.get(MCP_TOOL_SERVICE), "tool service resolves");
      assert.ok(context.get(McpAdsReadService), "Ads read service resolves");
      assert.ok(context.get(AdsOverviewQuery));
      assert.ok(context.get(AdsCampaignsQuery));
      assert.ok(context.get(AdsCampaignDetailQuery));
      assert.ok(context.get(AdsItemsQuery));
      // As queries canônicas de Ads injetam SnapshotRepository; o token deve ser o MCP de custos persistidos.
      assert.equal(context.get(SnapshotRepository), context.get(McpSnapshotRepository));
      assert.ok(context.get(McpSnapshotRepository) instanceof McpSnapshotRepository);
    } finally {
      await context.close();
    }
  });
});

it("compõe ApiMcpConnectionsModule: controller resolve o serviço de conexões com AuthModule substituído", async () => {
  // AuthModule importa a API inteira (Meta, Team, Integrations…); só o grafo MCP é composto aqui.
  const { Module } = await import("@nestjs/common");
  const { ApiMcpConnectionsModule } = await import("../../../../../apps/api/src/mcp-connections/mcp-connections.module");
  const { McpConnectionsController } = await import("../../../../../apps/api/src/mcp-connections/mcp-connections.controller");
  const { MCP_CONNECTION_SERVICE } = await import("@orbmetrics/core/customer-mcp/interfaces/i-mcp-connection.service");
  const { AuthModule } = await import("../../../../../apps/api/src/auth/auth.module");
  @Module({})
  class StubAuthModule {}
  // Substitui apenas o import do AuthModule, por clone de metadados, sem alterar o módulo real.
  const metadata = Reflect.getMetadata("imports", ApiMcpConnectionsModule) as unknown[];
  const replaced = metadata.map((entry) => (entry === AuthModule ? StubAuthModule : entry));
  // PrismaModule é global na API; aqui o PrismaService real é substituído por um provider sem conexão.
  const { PrismaService: ApiPrismaService } = await import("@orbmetrics/core/prisma/prisma.service");
  const { Global } = await import("@nestjs/common");
  @Global()
  @Module({ providers: [{ provide: ApiPrismaService, useValue: {} }], exports: [ApiPrismaService] })
  class SyntheticPrismaModule {}
  // JwtAuthGuard declara BillingService; o provider é substituto sem regra de negócio, apenas para resolver o guard.
  const { BillingService: ApiBillingService } = await import("@orbmetrics/core/billing/billing.service");
  @Module({ providers: [{ provide: ApiBillingService, useValue: {} }], exports: [ApiBillingService] })
  class SyntheticBillingModule {}
  @Module({ imports: [SyntheticPrismaModule, SyntheticBillingModule, ...(replaced as never[])], controllers: [McpConnectionsController], providers: [] })
  class ComposedApiMcpConnections {}
  await withSyntheticEnv(async () => {
    const context = await NestFactory.createApplicationContext(ComposedApiMcpConnections, {
      logger: false,
      abortOnError: false,
    });
    try {
      assert.ok(context.get(MCP_CONNECTION_SERVICE), "connection service resolves for the controller");
      assert.ok(context.get(McpConnectionsController), "controller is composed");
    } finally {
      await context.close();
    }
  });
});
