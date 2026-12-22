import * as assert from "node:assert/strict";
import { test } from "node:test";
import { InAppAnnouncementRepository } from "@orbmetrics/core/in-app-announcements/in-app-announcement.repository";

test("next announcement query scopes audience and receipts to the authenticated user", async () => {
  let args: Record<string, unknown> | undefined;
  const repository = new InAppAnnouncementRepository({
    inAppAnnouncement: {
      findFirst: async (input: Record<string, unknown>) => {
        args = input;
        return null;
      },
    },
  } as never);
  const now = new Date("2026-08-01T12:00:00Z");

  await repository.findNextForUser("user-1", now);

  const where = args?.where as {
    OR: Array<Record<string, unknown>>;
    receipts: { none: Record<string, unknown> };
  };
  assert.deepEqual(where.OR, [
    { audience: "ALL" },
    { recipients: { some: { userId: "user-1" } } },
  ]);
  assert.deepEqual(where.receipts, {
    none: { userId: "user-1", firstDisplayedAt: { not: null } },
  });
});
