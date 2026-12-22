import { OperationalAuditRecord, OperationalAuditWriter } from "./operational-audit";

/**
 * Wraps the real audit sink. After the first sink failure every later write is
 * refused until the process restarts, so no investigation proceeds unaudited.
 */
export class FailClosedAudit {
  private failed = false;

  constructor(private readonly writer: OperationalAuditWriter) {}

  get hasFailed(): boolean {
    return this.failed;
  }

  record(entry: OperationalAuditRecord): void {
    if (this.failed) {
      throw new Error("Audit unavailable");
    }
    try {
      this.writer(entry);
    } catch {
      this.failed = true;
      throw new Error("Audit unavailable");
    }
  }
}
