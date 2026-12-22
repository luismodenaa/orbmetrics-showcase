import * as assert from "node:assert/strict";
import { test } from "node:test";
import { SaleNotificationQueueService } from "@orbmetrics/workers/sync/services/sale-notification-queue.service";

test("sale queue accepts only recent revenue orders and uses an opaque stable job id", async () => {
  const previous = process.env.WEB_PUSH_ENABLED;
  process.env.WEB_PUSH_ENABLED = "true";
  const calls: unknown[][] = [];
  const service = new SaleNotificationQueueService({
    add: async (...args: unknown[]) => {
      calls.push(args);
      return {};
    },
  } as never);
  const recent = new Date(Date.now() - 15 * 60_000);
  const old = new Date(Date.now() - 3 * 60 * 60_000);

  try {
    await service.enqueueRecentConfirmedSales("user-1", "account-1", [
      { externalId: "order:recent/1", status: "paid", dateCreated: recent },
      { externalId: "order-pending", status: "pending", dateCreated: recent },
      { externalId: "order-old", status: "paid", dateCreated: old },
    ] as never);
  } finally {
    if (previous === undefined) delete process.env.WEB_PUSH_ENABLED;
    else process.env.WEB_PUSH_ENABLED = previous;
  }

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]?.[1], {
    userId: "user-1",
    marketplaceAccountId: "account-1",
    externalOrderId: "order:recent/1",
  });
  const options = calls[0]?.[2] as { jobId: string; attempts: number };
  assert.match(options.jobId, /^sale-push-[a-f0-9]{64}$/);
  assert.equal(options.jobId.includes(":"), false);
  assert.equal(options.attempts, 6);
});
