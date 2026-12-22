import { RequestHandler } from "express";
import { DeniedAuditLimiter } from "../audit/denied-audit-limiter";
import { FailClosedAudit } from "../audit/fail-closed-audit";
import { AdmissionGate } from "./admission-gate";
import { OperationalHttpOptions } from "./operational-http-options";
import { RequestAuditContexts } from "./request-audit-context";
import { isAuthorizedRequest } from "./request-authentication";

interface AdmissionDependencies {
  credential: OperationalHttpOptions["credential"];
  audit: FailClosedAudit;
  contexts: RequestAuditContexts;
  denied: DeniedAuditLimiter;
  gate: AdmissionGate;
  clock: () => number;
}

/**
 * Authentication, audit start and admission, in that order and before any body
 * is parsed. Every refusal is final: no tool code runs behind it.
 */
export function createAdmissionMiddleware(deps: AdmissionDependencies): RequestHandler {
  const { credential, audit, contexts, denied, gate, clock } = deps;

  return (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    const current = credential();

    if (!isAuthorizedRequest(req, current)) {
      denied.record();
      res.status(401).json({ error: "UNAUTHORIZED" });
      return;
    }

    // Snapshot authenticated identity once; never re-read the credential after parsing.
    contexts.begin(req, current.id);
    try {
      audit.record({
        observedAt: new Date(clock()).toISOString(),
        credentialId: current.id,
        tool: null,
        durationMs: 0,
        outcome: "STARTED",
      });
    } catch {
      res.status(503).json({ error: "AUDIT_UNAVAILABLE" });
      return;
    }

    if (!gate.consumeRateBudget()) {
      res.setHeader("Retry-After", "60");
      contexts.finish(req, "RATE_LIMITED");
      res.status(429).json({ error: "RATE_LIMITED" });
      return;
    }

    // Admit before body parsing, including requests whose bodies have not arrived yet.
    if (!gate.hasCapacity()) {
      contexts.finish(req, "BUSY");
      res.status(503).json({ error: "BUSY" });
      return;
    }

    const release = gate.acquireRequestSlot(() => {
      contexts.finish(req, "FAILED");
    });
    res.once("finish", release);
    res.once("close", release);
    next();
  };
}
