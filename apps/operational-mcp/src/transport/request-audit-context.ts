import { Request } from "express";
import { OperationalMcpTool } from "@orbmetrics/core/operational-mcp/helpers/request-policy";
import { FailClosedAudit } from "../audit/fail-closed-audit";
import { OperationalAuditOutcome, OperationalAuditErrorCode } from "../audit/operational-audit";

export interface RequestAuditContext {
  credentialId: string;
  started: number;
  done: boolean;
  tool: OperationalMcpTool | null;
  filterDigest?: string;
  resultCount?: number;
  errorCode?: OperationalAuditErrorCode;
}

/**
 * Per-request audit state. The authenticated identity is snapshotted once and
 * the final outcome is written at most once per request.
 */
export class RequestAuditContexts {
  private readonly contexts = new WeakMap<Request, RequestAuditContext>();

  constructor(
    private readonly audit: FailClosedAudit,
    private readonly clock: () => number,
  ) {}

  begin(req: Request, credentialId: string): RequestAuditContext {
    const context: RequestAuditContext = {
      credentialId,
      started: this.clock(),
      done: false,
      tool: null,
      resultCount: 0,
    };
    this.contexts.set(req, context);
    return context;
  }

  get(req: Request): RequestAuditContext | undefined {
    return this.contexts.get(req);
  }

  /** Writes the final record once; returns false when the audit sink refused it. */
  finish(req: Request, outcome: OperationalAuditOutcome): boolean {
    const context = this.contexts.get(req);
    if (!context || context.done) {
      return !this.audit.hasFailed;
    }
    context.done = true;
    try {
      this.audit.record({
        observedAt: new Date(this.clock()).toISOString(),
        credentialId: context.credentialId,
        tool: context.tool,
        durationMs: Math.max(0, this.clock() - context.started),
        outcome,
        filterDigest: context.filterDigest,
        resultCount: context.resultCount,
        errorCode: context.errorCode,
      });
      return true;
    } catch {
      return false;
    }
  }
}
