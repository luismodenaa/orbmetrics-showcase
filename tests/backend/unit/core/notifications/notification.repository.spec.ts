import * as assert from "node:assert/strict";
import { test } from "node:test";
import { NotificationRepository } from "@orbmetrics/core/notifications/notification.repository";

test("push notification and outbox dispatch are created in one transaction", async () => {
  let notificationInput: Record<string, unknown> | undefined;
  let dispatchInput: Record<string, unknown> | undefined;
  const tx = {
    notification: {
      create: async (input: Record<string, unknown>) => {
        notificationInput = input;
        return { id: "notification-1" };
      },
    },
    webPushDispatch: {
      create: async (input: Record<string, unknown>) => {
        dispatchInput = input;
        return { id: "dispatch-1" };
      },
    },
  };
  const repository = new NotificationRepository({
    $transaction: async (callback: (client: typeof tx) => unknown) => callback(tx),
  } as never);
  const expiresAt = new Date("2026-08-02T12:00:00Z");

  const result = await repository.create({
    userId: "user-1",
    type: "SALE_CONFIRMED",
    title: "Nova venda",
    body: "Venda confirmada",
    dedupeKey: "sale-confirmed:account-1:order-1",
    inAppVisible: false,
    expiresAt: new Date("2026-09-01T12:00:00Z"),
    webPushDispatchExpiresAt: expiresAt,
  });

  assert.equal(result.webPushDispatchId, "dispatch-1");
  assert.equal((notificationInput?.data as { inAppVisible: boolean }).inAppVisible, false);
  assert.deepEqual(dispatchInput?.data, {
    notificationId: "notification-1",
    expiresAt,
  });
});

test("notification inbox excludes push-only rows while preserving legacy null rows", async () => {
  let args: Record<string, unknown> | undefined;
  const repository = new NotificationRepository({
    notification: {
      findMany: async (input: Record<string, unknown>) => {
        args = input;
        return [];
      },
    },
  } as never);

  await repository.findByUserId("user-1", 20);

  assert.deepEqual(args?.where, {
    userId: "user-1",
    OR: [{ inAppVisible: true }, { inAppVisible: null }],
  });
});
