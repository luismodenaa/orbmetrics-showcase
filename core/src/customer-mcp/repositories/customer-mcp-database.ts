import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

/**
 * Dedicated pool and credential of the customer MCP process. It never falls
 * back to DATABASE_URL: the role is granted SELECT on the analytic tables plus
 * the two technical writes (McpConnection.lastUsedAt and McpAuditEvent) only.
 * `statement_timeout` is below the 8 s tool timeout so the database itself
 * cancels slow statements and the concurrency slot is released by completion.
 */
@Injectable()
export class CustomerMcpDatabase extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const connectionString = process.env.CUSTOMER_MCP_DATABASE_URL;
    if (!connectionString) {
      throw new Error("Dedicated customer MCP database configuration is required");
    }
    super({
      adapter: new PrismaPg({
        connectionString,
        max: 4,
        connectionTimeoutMillis: 1000,
        idleTimeoutMillis: 10_000,
        options: "-c statement_timeout=7500 -c idle_in_transaction_session_timeout=10000",
      }),
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
    } catch {
      await this.$disconnect().catch(() => undefined);
      throw new Error("Customer MCP database initialization failed");
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
