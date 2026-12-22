import "reflect-metadata";
import { INestApplicationContext } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { OperationalMcpModule } from "@orbmetrics/core/operational-mcp/operational-mcp.module";
import { safeOperationalVersion } from "@orbmetrics/core/operational-mcp/helpers/safe-output";
import { createOperationalAuditSink } from "../audit/audit-sink";
import { createOperationalHttpServer } from "../transport/http-server";
import { readCredentialFromEnvironment, readOperationalMcpConfig } from "./operational-mcp.config";
import { createOperationalToolExecutor } from "./operational-tool-executor";

type OperationalAuditSink = ReturnType<typeof createOperationalAuditSink>;
type OperationalHttpServer = ReturnType<typeof createOperationalHttpServer>;

const LOOPBACK_ADDRESS = "127.0.0.1";

function listenOnLoopback(server: OperationalHttpServer, port: number): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, LOOPBACK_ADDRESS, resolve);
  });
}

async function closeResources(context: INestApplicationContext, audit: OperationalAuditSink) {
  try {
    await context.close();
  } finally {
    audit.close();
  }
}

/** Registers one-shot SIGTERM/SIGINT shutdown; closes connections, Nest context and audit journal. */
function createShutdown(
  server: OperationalHttpServer,
  context: INestApplicationContext,
  audit: OperationalAuditSink,
) {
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
    await closeResources(context, audit);
  };

  const onSignal = () => {
    void stop().catch(() => {
      process.stderr.write("Operational MCP shutdown failed\n");
      process.exitCode = 1;
    });
  };

  process.once("SIGTERM", onSignal);
  process.once("SIGINT", onSignal);
  return stop;
}

export async function startOperationalMcp() {
  const config = readOperationalMcpConfig();
  const audit = createOperationalAuditSink(config.auditPath);
  const context = await NestFactory.createApplicationContext(OperationalMcpModule, {
    logger: false,
    abortOnError: false,
  }).catch((error) => {
    audit.close();
    throw error;
  });

  try {
    const server = createOperationalHttpServer({
      version: safeOperationalVersion(process.env.APP_VERSION) ?? "unknown",
      credential: () => readCredentialFromEnvironment(),
      audit: (entry) => audit.record(entry),
      execute: createOperationalToolExecutor(context),
    });
    await listenOnLoopback(server, config.port);
    return { server, stop: createShutdown(server, context, audit) };
  } catch (error) {
    await closeResources(context, audit);
    throw error;
  }
}
