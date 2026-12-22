import { ConsoleLogger, Injectable, LogLevel } from "@nestjs/common";
import { emitPosthogLog } from "./posthog-otel-logs";
import {
  sanitizeObservabilityText,
  toSanitizedJson,
} from "./observability-sanitizer";

type StructuredSeverity = "debug" | "info" | "warn" | "error" | "fatal";

@Injectable()
export class StructuredLoggerService extends ConsoleLogger {
  constructor() {
    super("OrbMetrics", {
      timestamp: true,
      logLevels: configuredLogLevels(),
    });
  }

  override log(message: unknown, ...optionalParams: unknown[]): void {
    super.log(message, ...optionalParams);
    this.emit("info", message, optionalParams);
  }

  override error(message: unknown, ...optionalParams: unknown[]): void {
    super.error(message, ...optionalParams);
    this.emit("error", message, optionalParams);
  }

  override warn(message: unknown, ...optionalParams: unknown[]): void {
    super.warn(message, ...optionalParams);
    this.emit("warn", message, optionalParams);
  }

  override debug(message: unknown, ...optionalParams: unknown[]): void {
    super.debug(message, ...optionalParams);
    if (configuredLogLevels().includes("debug")) {
      this.emit("debug", message, optionalParams);
    }
  }

  override verbose(message: unknown, ...optionalParams: unknown[]): void {
    super.verbose(message, ...optionalParams);
    if (configuredLogLevels().includes("verbose")) {
      this.emit("debug", message, optionalParams);
    }
  }

  override fatal(message: unknown, ...optionalParams: unknown[]): void {
    super.fatal(message, ...optionalParams);
    this.emit("fatal", message, optionalParams);
  }

  private emit(
    severity: StructuredSeverity,
    message: unknown,
    optionalParams: unknown[],
  ): void {
    const context = findLoggerContext(optionalParams);
    const exception =
      message instanceof Error
        ? message
        : optionalParams.find((value) => value instanceof Error);

    emitPosthogLog({
      loggerName: context ? `orbmetrics.${context}` : "orbmetrics.application",
      eventName: "application_log",
      severity,
      body: formatLogBody(message),
      attributes: {
        event: "application_log",
        context,
        parameters: optionalParams.length
          ? toSanitizedJson(optionalParams)
          : undefined,
      },
      exception,
    });
  }
}

function configuredLogLevels(): LogLevel[] {
  const configured = process.env.LOG_LEVELS?.split(",")
    .map((value) => value.trim().toLowerCase())
    .filter((value): value is LogLevel =>
      ["fatal", "error", "warn", "log", "debug", "verbose"].includes(value),
    );
  if (configured?.length) return configured;
  return process.env.NODE_ENV === "production"
    ? ["fatal", "error", "warn", "log"]
    : ["fatal", "error", "warn", "log", "debug", "verbose"];
}

function findLoggerContext(optionalParams: unknown[]): string | null {
  const candidate = optionalParams[optionalParams.length - 1];
  return typeof candidate === "string" &&
    candidate.length > 0 &&
    candidate.length <= 160 &&
    !candidate.includes("\n")
    ? sanitizeObservabilityText(candidate, 160)
    : null;
}

function formatLogBody(message: unknown): string {
  if (typeof message === "string") {
    return sanitizeObservabilityText(message);
  }
  if (message instanceof Error) {
    return sanitizeObservabilityText(message.message);
  }

  const json = toSanitizedJson(message, 4_000);
  if (json !== undefined) {
    return sanitizeObservabilityText(JSON.stringify(json));
  }
  return sanitizeObservabilityText(String(message));
}
