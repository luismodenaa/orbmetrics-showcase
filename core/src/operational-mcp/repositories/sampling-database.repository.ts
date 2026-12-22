import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

/** Writer exists only inside the explicitly enabled application module, never MCP. */
@Injectable()
export class OperationalSamplingDatabase extends PrismaClient implements OnModuleDestroy {
  constructor() {
    const connectionString = process.env.OPERATIONAL_TELEMETRY_DATABASE_URL;
    if (!connectionString) {
      throw new Error("Dedicated telemetry database configuration is required");
    }
    super({
      adapter: new PrismaPg({
        connectionString,
        max: 1,
        connectionTimeoutMillis: 500,
        idleTimeoutMillis: 1000,
        options: "-c statement_timeout=2000 -c idle_in_transaction_session_timeout=3000",
      }),
    });
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
