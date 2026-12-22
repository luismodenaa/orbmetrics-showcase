import * as assert from "node:assert/strict";
import { test } from "node:test";
import { SalesDigestReportRepository } from "@orbmetrics/core/sales-digest/sales-digest-report.repository";

test("digest report upsert is immutable after the identity is created", async () => {
  let args: Record<string, unknown> | undefined;
  const repository = new SalesDigestReportRepository({
    salesDigestReport: {
      upsert: async (input: Record<string, unknown>) => {
        args = input;
        return { id: "report-1" };
      },
    },
  } as never);

  await repository.upsertReport({
    userId: "user-1",
    slot: "MORNING",
    runKey: "morning:2026-08-01",
    scheduledDayKey: "2026-08-01",
    reportDayKey: "2026-07-31",
    timezone: "America/Sao_Paulo",
    tone: "SERIOUS",
    payload: {} as never,
    expiresAt: new Date("2026-11-01T00:00:00Z"),
  });

  assert.deepEqual(args?.update, {});
  assert.deepEqual(args?.where, {
    userId_runKey: {
      userId: "user-1",
      runKey: "morning:2026-08-01",
    },
  });
});

test("digest delivery claim accepts failed work and stale processing only", async () => {
  let args: Record<string, unknown> | undefined;
  const repository = new SalesDigestReportRepository({
    salesDigestDelivery: {
      updateMany: async (input: Record<string, unknown>) => {
        args = input;
        return { count: 1 };
      },
    },
  } as never);

  assert.equal(await repository.markDeliveryProcessing("delivery-1"), true);
  const where = args?.where as { OR: Array<Record<string, unknown>> };
  assert.deepEqual(
    (where.OR[0]?.status as { in: string[] }).in,
    ["PENDING", "FAILED"],
  );
  assert.equal(where.OR[1]?.status, "PROCESSING");
  assert.deepEqual(args?.data, {
    status: "PROCESSING",
    attemptCount: { increment: 1 },
    lastErrorCode: null,
  });
});
