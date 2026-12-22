import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { RequestQueryMonitorService } from "./request-query-monitor.service";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(
    private readonly requestQueryMonitor: RequestQueryMonitorService,
  ) {
    const connectionString = process.env.DATABASE_URL!;
    const adapter = new PrismaPg({ connectionString });
    super({
      adapter,
      log: [{ emit: "event", level: "query" }],
    });

    this.$on("query", () => {
      this.requestQueryMonitor.incrementQueryCount();
    });
  }

  async onModuleInit() {
    try {
      await this.$connect();
    } catch (err: unknown) {
      const isConnRefused =
        err instanceof Error &&
        (err.message.includes("ECONNREFUSED") || (err as NodeJS.ErrnoException).code === "ECONNREFUSED");

      if (isConnRefused) {
        this.logger.error("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
        this.logger.error("  Não foi possível conectar ao banco de dados.");
        this.logger.error("  Verifique se o PostgreSQL está rodando:");
        this.logger.error("    docker compose up -d");
        this.logger.error("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
      }

      throw err;
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
