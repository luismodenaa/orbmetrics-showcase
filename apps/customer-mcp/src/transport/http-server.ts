import express = require("express");
import { ErrorRequestHandler } from "express";
import { createServer } from "node:http";
import { McpAuthorizationError, type IMcpToolService } from "@orbmetrics/core";
import { ConcurrencyGate } from "./concurrency-gate";
import { createMcpEndpoint } from "./mcp-endpoint";
import { FixedWindowRateLimiter } from "./rate-limiter";
import { bearerToken, isAcceptedOrigin } from "./request-guard";

const DEFAULT_TIMEOUT_MS = 8000;
const PER_CREDENTIAL_CONCURRENCY = 2;
const PROCESS_CONCURRENCY = 16;
/**
 * Credential lookups that may be pending at the same time, before any identity is known: per client address
 * and in the whole process. Same limits as tool execution; the excess is refused, never queued.
 */
const ADMISSION_PER_CLIENT_CONCURRENCY = PER_CREDENTIAL_CONCURRENCY;
const ADMISSION_PROCESS_CONCURRENCY = PROCESS_CONCURRENCY;
/** Aggregate quota per verified user, across every connection and tool. */
const USER_RATE_LIMIT = 120;
/** Failed credential attempts tolerated per client address before admission is refused. */
const PRE_AUTH_FAILURE_LIMIT = 120;
const TOOL_RATE_LIMIT = 30;
const MAX_BODY = "32kb";

export interface CustomerHttpOptions {
  tools: IMcpToolService;
  version: string;
  allowedHosts: readonly string[];
  allowedOrigins?: readonly string[];
  timeoutMs?: number;
  clock?: () => number;
  /** Express "trust proxy" setting; set it when a trusted reverse proxy forwards the client address. */
  trustProxy?: boolean | number | string;
  /** Upper bound of tracked quota keys per limiter; a full table refuses new keys instead of clearing counters. */
  maxTrackedKeys?: number;
}

/**
 * Composes the customer MCP transport. Host/Origin and the bearer shape are checked
 * before the body is parsed; the credential itself is authorized on every call by core.
 */
export function createCustomerHttpServer(options: CustomerHttpOptions) {
  const clock = options.clock ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 10 || timeoutMs > 10_000) {
    throw new Error("Invalid MCP timeout");
  }
  if (options.allowedHosts.length === 0) {
    throw new Error("Allowed hosts are required");
  }
  const guard = {
    allowedHosts: options.allowedHosts.map((host) => host.toLowerCase()),
    allowedOrigins: options.allowedOrigins ?? [],
  };
  // Quotas are keyed by verified ids only. Failed-credential tracking is a separate table, so
  // forged tokens can never consume or reset the quota of a legitimate user.
  const userLimiter = new FixedWindowRateLimiter(USER_RATE_LIMIT, clock, options.maxTrackedKeys);
  const preAuthFailures = new FixedWindowRateLimiter(PRE_AUTH_FAILURE_LIMIT, clock, options.maxTrackedKeys);
  const toolLimiter = new FixedWindowRateLimiter(TOOL_RATE_LIMIT, clock, options.maxTrackedKeys);
  const gate = new ConcurrencyGate(PER_CREDENTIAL_CONCURRENCY, PROCESS_CONCURRENCY);
  // Keyed by the effective client address (never the bearer): bounds pending authentications before the query.
  const admissionGate = new ConcurrencyGate(ADMISSION_PER_CLIENT_CONCURRENCY, ADMISSION_PROCESS_CONCURRENCY);

  const app = express();
  app.disable("x-powered-by");
  if (options.trustProxy !== undefined) {
    app.set("trust proxy", options.trustProxy);
  }
  app.use(async (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (!isAcceptedOrigin(req, guard)) {
      res.status(403).json({ error: "FORBIDDEN" });
      return;
    }
    const token = bearerToken(req);
    if (!token) {
      res.setHeader("WWW-Authenticate", "Bearer");
      res.status(401).json({ error: "UNAUTHENTICATED" });
      return;
    }
    // Admission runs before the body, schema or tool name are looked at.
    const client = req.ip ?? req.socket.remoteAddress ?? "unknown";
    if (preAuthFailures.isLimited(client)) {
      res.setHeader("Retry-After", "60");
      res.status(429).json({ error: "RATE_LIMITED" });
      return;
    }
    // The slot is held until the authentication promise itself ends, whatever the caller does meanwhile.
    const releaseAdmission = admissionGate.acquire(client);
    if (!releaseAdmission) {
      res.setHeader("Retry-After", "60");
      res.status(429).json({ error: "RATE_LIMITED" });
      return;
    }
    try {
      const admission = await Promise.resolve()
        .then(() => options.tools.authenticate(token, new Date(clock())))
        .finally(releaseAdmission);
      if (!userLimiter.allow(admission.userId)) {
        res.setHeader("Retry-After", "60");
        res.status(429).json({ error: "RATE_LIMITED" });
        return;
      }
      res.locals.mcpToken = token;
      res.locals.mcpAdmission = admission;
      next();
    } catch (error) {
      const code = error instanceof McpAuthorizationError ? error.code : "UNAVAILABLE";
      if (code === "UNAUTHENTICATED") {
        preAuthFailures.allow(client);
      }
      res.status(code === "UNAVAILABLE" ? 503 : 401).json({ error: code });
    }
  });
  app.post(
    "/mcp",
    express.json({ limit: MAX_BODY, strict: true }),
    createMcpEndpoint({ tools: options.tools, version: options.version, timeoutMs, clock, toolLimiter, gate }),
  );
  app.all("/mcp", (_req, res) => {
    res.status(405).json({ error: "METHOD_NOT_ALLOWED" });
  });
  const invalidRequest: ErrorRequestHandler = (_error, _req, res, _next) => {
    res.status(400).json({ error: "INVALID_REQUEST" });
  };
  app.use(invalidRequest);

  const http = createServer(app);
  http.requestTimeout = 10_000;
  http.headersTimeout = 6000;
  http.maxHeadersCount = 32;
  http.keepAliveTimeout = 5000;
  return http;
}
