import "reflect-metadata";
import { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { MCP_TOOL_SERVICE, type IMcpToolService } from "@orbmetrics/core";
import { createCustomerHttpServer } from "../transport/http-server";
import { CustomerMcpAppModule } from "./customer-mcp-app.module";
import { readCustomerMcpConfig } from "./customer-mcp.config";

type CustomerHttpServer = ReturnType<typeof createCustomerHttpServer>;

function listen(server: CustomerHttpServer, port: number, address: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, address, resolve);
  });
}

function createShutdown(server: CustomerHttpServer, context: INestApplicationContext) {
  let stopping = false;
  const stop = async () => {
    if (stopping) {
      return;
    }
    stopping = true;
    process.removeListener("SIGTERM", onSignal);
    process.removeListener("SIGINT", onSignal);
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await context.close();
  };
  const onSignal = () => {
    void stop().catch(() => {
      process.stderr.write("Customer MCP shutdown failed\n");
      process.exitCode = 1;
    });
  };
  process.once("SIGTERM", onSignal);
  process.once("SIGINT", onSignal);
  return stop;
}

export async function startCustomerMcp() {
  const config = readCustomerMcpConfig();
  const context = await NestFactory.createApplicationContext(CustomerMcpAppModule, {
    logger: false,
    abortOnError: false,
  });
  try {
    const server = createCustomerHttpServer({
      tools: context.get<IMcpToolService>(MCP_TOOL_SERVICE),
      version: process.env.APP_VERSION?.trim() || "unknown",
      allowedHosts: config.allowedHosts,
      allowedOrigins: config.allowedOrigins,
      trustProxy: config.trustedProxyCidrs.length > 0 ? config.trustedProxyCidrs.join(",") : undefined,
    });
    await listen(server, config.port, config.bindAddress);
    return { server, stop: createShutdown(server, context) };
  } catch (error) {
    await context.close();
    throw error;
  }
}
