import { ISqlTelemetrySamplerService } from "../interfaces/i-sql-telemetry-sampler.service";
import { Inject, Injectable } from "@nestjs/common";
import { ITopSqlRepository, TOP_SQL_REPOSITORY } from "../interfaces/i-top-sql.repository";

/** Composed separately with a dedicated writer role; never scheduled by MCP calls. */
@Injectable()
export class SqlTelemetrySamplerService implements ISqlTelemetrySamplerService {
  private running = false;
  constructor(@Inject(TOP_SQL_REPOSITORY) private readonly repository: ITopSqlRepository) {}
  async sampleOnce(now = new Date()) {
    if (this.running) {
      return { status: "busy" as const };
    }
    if (!Number.isFinite(now.getTime())) {
      return { status: "unavailable" as const };
    }
    this.running = true;
    try {
      return {
        status: (await this.repository.sample(now))
          ? ("sampled" as const)
          : ("unavailable" as const),
      };
    } catch {
      return { status: "unavailable" as const };
    } finally {
      this.running = false;
    }
  }
}
