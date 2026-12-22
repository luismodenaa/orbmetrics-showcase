import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { SyncModule } from "@orbmetrics/workers/sync/sync.module";
import {
  processorProvidersForWorkerRole,
  processorTypesForWorkerRole,
  resolveWorkerRole,
  schedulerTypesForWorkerRole,
} from "@orbmetrics/workers/sync/worker-role.config";

describe("worker roles", () => {
  it("compõe o SyncModule com os providers do papel padrão", () => {
    const providers = Reflect.getMetadata(
      MODULE_METADATA.PROVIDERS,
      SyncModule,
    ) as unknown[];

    assert.ok(providers.length > processorTypesForWorkerRole("all").length);
    for (const processor of processorTypesForWorkerRole("all")) {
      assert.ok(providers.includes(processor));
    }
  });

  it("particiona processors sem sobreposição e preserva o modo legado all", () => {
    const realtime = processorTypesForWorkerRole("realtime");
    const heavy = processorTypesForWorkerRole("heavy");
    const all = processorTypesForWorkerRole("all");

    assert.equal(
      realtime.filter((processor) => heavy.includes(processor)).length,
      0,
    );
    assert.equal(new Set(all).size, realtime.length + heavy.length);
    assert.deepEqual(new Set(all), new Set([...realtime, ...heavy]));
  });

  it("mantém schedulers apenas no realtime", () => {
    assert.ok(schedulerTypesForWorkerRole("realtime").length > 0);
    assert.equal(schedulerTypesForWorkerRole("heavy").length, 0);
    assert.deepEqual(
      schedulerTypesForWorkerRole("all"),
      schedulerTypesForWorkerRole("realtime"),
    );
  });

  it("substitui processors de outro papel por providers inertes", () => {
    const enabled = new Set(processorTypesForWorkerRole("realtime"));
    const providers = processorProvidersForWorkerRole("realtime");
    const disabled = providers.filter(
      (provider) => typeof provider === "object" && "useValue" in provider,
    );

    assert.equal(providers.length, processorTypesForWorkerRole("all").length);
    assert.equal(disabled.length, processorTypesForWorkerRole("heavy").length);
    assert.ok(
      disabled.every(
        (provider) =>
          typeof provider === "object" &&
          "provide" in provider &&
          !enabled.has(provider.provide as never),
      ),
    );
    for (const provider of disabled) {
      if (typeof provider === "object" && "useValue" in provider) {
        assert.doesNotThrow(() => provider.useValue.updateConcurrency());
      }
    }
  });

  it("usa all por compatibilidade e falha cedo para role inválida", () => {
    assert.equal(resolveWorkerRole(undefined), "all");
    assert.equal(resolveWorkerRole(" REALTIME "), "realtime");
    assert.throws(() => resolveWorkerRole("typo"), /WORKER_ROLE inválido/);
  });
});
