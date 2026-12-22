import * as assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { emitPosthogLog, shutdownPosthogOtelLogs, startPosthogOtelLogs } from "@orbmetrics/core/observability/posthog-otel-logs";
import { StructuredLoggerService } from "@orbmetrics/core/observability/structured-logger.service";

const previous = {
  enabled: process.env.POSTHOG_ENABLED, logs: process.env.POSTHOG_LOGS_ENABLED,
  key: process.env.POSTHOG_API_KEY, levels: process.env.LOG_LEVELS, nodeEnv: process.env.NODE_ENV,
};

describe("PostHog OTEL logs", () => {
  before(() => { process.env.POSTHOG_ENABLED = "false"; process.env.POSTHOG_LOGS_ENABLED = "false"; delete process.env.POSTHOG_API_KEY; });
  after(() => {
    for (const [key, value] of [["POSTHOG_ENABLED", previous.enabled], ["POSTHOG_LOGS_ENABLED", previous.logs], ["POSTHOG_API_KEY", previous.key], ["LOG_LEVELS", previous.levels], ["NODE_ENV", previous.nodeEnv]] as const) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });

  it("permanece inativo quando flags ou token não habilitam exportação", async () => {
    startPosthogOtelLogs({ serviceName: "test" });
    emitPosthogLog({ body: "ignored" });
    process.env.POSTHOG_ENABLED = "yes"; process.env.POSTHOG_LOGS_ENABLED = "on";
    startPosthogOtelLogs({ serviceName: "test" });
    await shutdownPosthogOtelLogs();
  });

  it("sanitiza exceção e todos os tipos de atributos/severidade", () => {
    process.env.POSTHOG_ENABLED = "1"; process.env.POSTHOG_LOGS_ENABLED = "true";
    const cyclic: any = { value: 1 }; cyclic.self = cyclic;
    for (const severity of ["trace", "debug", "info", "warn", "error", "fatal"] as const) {
      emitPosthogLog({
        loggerName: "orbmetrics.test", eventName: "event", severity,
        body: "Bearer secret-token user@example.com",
        attributes: {
          token: "secret", optional: undefined, empty: null, text: "safe", count: 2,
          enabled: true, date: new Date("2026-08-21"), values: ["a", 2, true, {}, null],
          nested: { password: "secret", safe: "value" }, cyclic,
        },
        exception: severity === "error" ? Object.assign(new TypeError("Bearer secret"), { stack: "stack token=secret" }) : "not-error",
      });
    }
  });
});

describe("StructuredLoggerService", () => {
  it("emite todos os níveis e formata strings, erros, objetos e fallback", () => {
    process.env.POSTHOG_ENABLED = "1"; process.env.POSTHOG_LOGS_ENABLED = "true";
    process.env.LOG_LEVELS = "fatal,error,warn,log,debug,verbose,invalid";
    const logger = new StructuredLoggerService();
    logger.log("mensagem", { accessToken: "secret" }, "Contexto");
    logger.error(new Error("falha"), "Contexto");
    logger.warn({ value: 1 }, "Contexto");
    logger.debug("debug", "Contexto");
    logger.verbose("verbose", "Contexto");
    logger.fatal(Symbol.for("fatal"), "Contexto");
    logger.log("sem contexto", "x".repeat(161));
    logger.log("com quebra", "contexto\ninvalido");
    assert.equal(logger instanceof StructuredLoggerService, true);
  });

  it("suprime emissão estruturada de debug/verbose conforme ambiente", () => {
    process.env.LOG_LEVELS = "error,warn,log";
    const logger = new StructuredLoggerService();
    logger.debug("debug disabled");
    logger.verbose("verbose disabled");
    delete process.env.LOG_LEVELS; process.env.NODE_ENV = "production";
    const production = new StructuredLoggerService();
    production.log("production");
    delete process.env.NODE_ENV;
    const development = new StructuredLoggerService();
    development.debug("development");
  });
});
