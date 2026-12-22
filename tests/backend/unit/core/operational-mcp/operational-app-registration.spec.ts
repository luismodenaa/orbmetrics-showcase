import * as assert from "node:assert/strict";
import { it, mock } from "node:test";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { OperationalTelemetryModule } from "@orbmetrics/core/operational-mcp/operational-telemetry.module";

function withEnv<T>(values: Record<string, string | undefined>, run: () => T): T {
  const previous = { ...process.env };
  try {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    return run();
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
  }
}

function loadApp(path: string) {
  const resolved = require.resolve(path);
  delete require.cache[resolved];
  return require(resolved).AppModule as Function;
}

function telemetryImport(app: Function) {
  const imports = Reflect.getMetadata(MODULE_METADATA.IMPORTS, app) as unknown[];
  const telemetry = imports.find(value => value === OperationalTelemetryModule ||
    (typeof value === "object" && value !== null && "module" in value && value.module === OperationalTelemetryModule));
  assert.ok(telemetry, "app must import OperationalTelemetryModule");
  return telemetry;
}

it("loads API and worker module registrations while telemetry is disabled and worker role is all", { timeout: 120_000 }, () => {
  withEnv({
    OPERATIONAL_TELEMETRY_ENABLED: "false",
    OPERATIONAL_TELEMETRY_DATABASE_URL: undefined,
    OPERATIONAL_SQL_SAMPLING_ENABLED: "false",
    WORKER_ROLE: "all",
  }, () => {
    const serviceCalls: string[] = [];
    const workerCalls: number[] = [];
    const originalService = OperationalTelemetryModule.forService;
    const originalWorker = OperationalTelemetryModule.forWorker;
    const serviceSpy = mock.method(OperationalTelemetryModule, "forService", (service: "orbmetrics-api" | "orbmetrics-workers-heavy" | "orbmetrics-workers-realtime") => {
      serviceCalls.push(service); return originalService.call(OperationalTelemetryModule, service);
    });
    const workerSpy = mock.method(OperationalTelemetryModule, "forWorker", () => {
      workerCalls.push(1); return originalWorker.call(OperationalTelemetryModule);
    });
    try {
      const api = loadApp("../../../../../apps/api/src/app.module");
      const workers = loadApp("../../../../../apps/workers/src/app.module");
      const apiRegistration = telemetryImport(api) as { module: Function; providers?: unknown[] };
      const workerRegistration = telemetryImport(workers) as { module: Function; providers?: unknown[] };
      assert.deepEqual(serviceCalls, ["orbmetrics-api"], "API registers only its fixed collector role");
      assert.equal(workerCalls.length, 1, "worker registration is evaluated using WORKER_ROLE=all");
      for (const registration of [apiRegistration, workerRegistration]) {
        assert.equal(registration.module, OperationalTelemetryModule);
        assert.equal(registration.providers, undefined, "disabled registration creates no DB pool or timer providers");
      }
    } finally { serviceSpy.mock.restore(); workerSpy.mock.restore(); }
  });
});
