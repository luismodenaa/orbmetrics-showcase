import express = require("express");
import { ErrorRequestHandler } from "express";
import { createServer } from "node:http";
import { authenticateOperationalMcp } from "@orbmetrics/core/operational-mcp/helpers/request-policy";
import { DeniedAuditLimiter } from "../audit/denied-audit-limiter";
import { FailClosedAudit } from "../audit/fail-closed-audit";
import { AdmissionGate } from "./admission-gate";
import { createAdmissionMiddleware } from "./admission-middleware";
import { createMcpEndpoint } from "./mcp-endpoint";
import { OperationalHttpOptions } from "./operational-http-options";
import { RequestAuditContexts } from "./request-audit-context";
import { isValidCredentialId } from "./request-authentication";

const DEFAULT_TIMEOUT_MS = 4500;
const MIN_TIMEOUT_MS = 10;
const MAX_TIMEOUT_MS = 5000;
const MAX_BODY = "16kb";

function resolveTimeout(timeoutMs = DEFAULT_TIMEOUT_MS): number {
  if (!Number.isInteger(timeoutMs) || timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
    throw new Error("Invalid MCP timeout");
  }
  return timeoutMs;
}

function assertStartupCredential(options: OperationalHttpOptions): void {
  const initial = options.credential();
  if (
    !isValidCredentialId(initial.id) ||
    !authenticateOperationalMcp(initial.secret, initial.secret)
  ) {
    throw new Error("Operational credential is required");
  }
}

/**
 * Composes the private MCP transport: admission middleware, the stateless
 * `POST /mcp` endpoint and hardened HTTP server limits. It does not bind a port.
 */
export function createOperationalHttpServer(options: OperationalHttpOptions) {
  const clock = options.clock ?? Date.now;
  const timeoutMs = resolveTimeout(options.timeoutMs);
  assertStartupCredential(options);

  const audit = new FailClosedAudit(options.audit);
  const contexts = new RequestAuditContexts(audit, clock);
  const gate = new AdmissionGate(clock);
  const denied = new DeniedAuditLimiter(audit, clock);

  const app = express();
  app.disable("x-powered-by");
  app.use(
    createAdmissionMiddleware({
      credential: options.credential,
      audit,
      contexts,
      denied,
      gate,
      clock,
    }),
  );
  app.post(
    "/mcp",
    express.json({ limit: MAX_BODY, strict: true }),
    createMcpEndpoint({ options, timeoutMs, clock, audit, contexts, gate }),
  );
  app.all("/mcp", (req, res) => {
    contexts.finish(req, "INVALID");
    res.status(405).json({ error: "METHOD_NOT_ALLOWED" });
  });
  const invalidRequest: ErrorRequestHandler = (_error, req, res, _next) => {
    contexts.finish(req, "INVALID");
    res.status(400).json({ error: "INVALID_REQUEST" });
  };
  app.use(invalidRequest);

  const http = createServer(app);
  http.requestTimeout = 6000;
  http.headersTimeout = 6000;
  http.maxHeadersCount = 32;
  http.keepAliveTimeout = 1000;
  return http;
}
