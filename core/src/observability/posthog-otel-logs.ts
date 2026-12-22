import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";
import { logs, SeverityNumber, type LogAttributes } from "@opentelemetry/api-logs";
import { OTLPLogExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { NodeSDK } from "@opentelemetry/sdk-node";
import {
  sanitizeObservabilityText,
  toSanitizedJson,
} from "./observability-sanitizer";

type PosthogLogSeverity = "trace" | "debug" | "info" | "warn" | "error" | "fatal";

interface StartPosthogOtelLogsOptions {
  serviceName: string;
}

interface EmitPosthogLogInput {
  loggerName?: string;
  eventName?: string;
  severity?: PosthogLogSeverity;
  body: string;
  attributes?: Record<string, unknown>;
  exception?: unknown;
}

let envLoaded = false;
let sdk: NodeSDK | null = null;
let shutdownHooksRegistered = false;

const SENSITIVE_KEY_PATTERN =
  /(password|passphrase|secret|token|authorization|cookie|access[_-]?token|refresh[_-]?token|client[_-]?secret|api[_-]?key|email|phone|requestip|ipaddress|xforwardedfor|xrealip|cpf|cnpj|tax[_-]?id|document|address|buyer(?:name|nickname|email)|first[_-]?name|last[_-]?name|full[_-]?name)/i;

export function startPosthogOtelLogs({
  serviceName,
}: StartPosthogOtelLogsOptions): void {
  loadEnvOnce();

  if (sdk || !envBoolean("POSTHOG_ENABLED") || !envBoolean("POSTHOG_LOGS_ENABLED")) {
    return;
  }

  const projectToken = process.env.POSTHOG_API_KEY?.trim();
  if (!projectToken) {
    return;
  }

  const host = normalizePosthogHost(process.env.POSTHOG_HOST);
  const deploymentEnvironment = process.env.NODE_ENV?.trim() || "development";
  const serviceVersion =
    process.env.APP_VERSION?.trim() || process.env.npm_package_version?.trim();

  sdk = new NodeSDK({
    resource: resourceFromAttributes({
      "service.name": serviceName,
      "deployment.environment": deploymentEnvironment,
      ...(serviceVersion ? { "service.version": serviceVersion } : {}),
    }),
    logRecordProcessors: [
      new BatchLogRecordProcessor(
        new OTLPLogExporter({
          url: `${host}/i/v1/logs`,
          headers: {
            Authorization: `Bearer ${projectToken}`,
          },
        }),
      ),
    ],
  });

  sdk.start();
  registerShutdownHooks();
}

export async function shutdownPosthogOtelLogs(): Promise<void> {
  if (!sdk) {
    return;
  }

  const activeSdk = sdk;
  sdk = null;
  await activeSdk.shutdown();
}

export function emitPosthogLog(input: EmitPosthogLogInput): void {
  loadEnvOnce();

  if (!envBoolean("POSTHOG_ENABLED") || !envBoolean("POSTHOG_LOGS_ENABLED")) {
    return;
  }

  logs.getLogger(input.loggerName ?? "orbmetrics").emit({
    eventName: input.eventName,
    timestamp: Date.now(),
    observedTimestamp: Date.now(),
    severityText: input.severity ?? "info",
    severityNumber: severityNumber(input.severity ?? "info"),
    body: sanitizeObservabilityText(input.body),
    attributes: sanitizeLogAttributes(input.attributes ?? {}),
    exception: sanitizeException(input.exception),
  });
}

function sanitizeException(value: unknown): Error | undefined {
  if (!(value instanceof Error)) return undefined;
  const sanitized = new Error(sanitizeObservabilityText(value.message, 2_000));
  sanitized.name = value.name;
  sanitized.stack = value.stack
    ? sanitizeObservabilityText(value.stack, 12_000)
    : undefined;
  return sanitized;
}

function loadEnvOnce(): void {
  if (envLoaded) {
    return;
  }
  envLoaded = true;

  const candidates = [
    resolve(process.cwd(), ".env"),
    resolve(process.cwd(), "../../.env"),
    resolve(__dirname, "../../..", ".env"),
  ];

  for (const path of candidates) {
    if (existsSync(path)) {
      loadDotenv({ path, override: false });
    }
  }
}

function envBoolean(name: string): boolean {
  const value = process.env[name]?.trim().toLowerCase();
  return value === "true" || value === "1" || value === "yes" || value === "on";
}

function normalizePosthogHost(value: string | undefined): string {
  const host = value?.trim() || "https://us.i.posthog.com";
  return host.replace(/\/+$/, "");
}

function severityNumber(severity: PosthogLogSeverity): SeverityNumber {
  switch (severity) {
    case "trace":
      return SeverityNumber.TRACE;
    case "debug":
      return SeverityNumber.DEBUG;
    case "warn":
      return SeverityNumber.WARN;
    case "error":
      return SeverityNumber.ERROR;
    case "fatal":
      return SeverityNumber.FATAL;
    case "info":
    default:
      return SeverityNumber.INFO;
  }
}

function sanitizeLogAttributes(attributes: Record<string, unknown>): LogAttributes {
  const sanitized: LogAttributes = {};

  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null) {
      continue;
    }

    if (SENSITIVE_KEY_PATTERN.test(key)) {
      sanitized[key] = "[REDACTED]";
      continue;
    }

    sanitized[key] = sanitizeLogValue(value);
  }

  return sanitized;
}

function sanitizeLogValue(value: unknown): string | number | boolean | string[] {
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return typeof value === "string" ? sanitizeObservabilityText(value) : value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value
      .filter((item): item is string | number | boolean =>
        ["string", "number", "boolean"].includes(typeof item),
      )
      .map(String)
      .slice(0, 50);
  }

  const sanitized = toSanitizedJson(value, 4_000);
  return sanitized === undefined
    ? sanitizeObservabilityText(String(value))
    : JSON.stringify(sanitized);
}

function registerShutdownHooks(): void {
  if (shutdownHooksRegistered) {
    return;
  }
  shutdownHooksRegistered = true;

  const shutdown = () => {
    void shutdownPosthogOtelLogs().catch(() => undefined);
  };

  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
