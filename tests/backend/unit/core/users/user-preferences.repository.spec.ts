import * as assert from "node:assert/strict";
import { test } from "node:test";
import { UserPreferencesRepository } from "@orbmetrics/core/users/user-preferences.repository";

test("legacy users without preferences receive the default digest channels", async () => {
  const repository = new UserPreferencesRepository({
    user: {
      findMany: async () => [
        {
          id: "legacy-user",
          email: "legacy@example.com",
          name: "Legacy",
          timezone: "America/Sao_Paulo",
          preferences: null,
        },
        {
          id: "disabled-user",
          email: "disabled@example.com",
          name: "Disabled",
          timezone: "America/Sao_Paulo",
          preferences: {
            salesDigestMorningEnabled: false,
            salesDigestEveningEnabled: false,
          },
        },
      ],
    },
  } as never);

  const users = await repository.findEligibleSalesDigestUsers();

  assert.equal(users.length, 1);
  assert.deepEqual(users[0], {
    id: "legacy-user",
    email: "legacy@example.com",
    name: "Legacy",
    timezone: "America/Sao_Paulo",
    salesDigestMorningEnabled: true,
    salesDigestEveningEnabled: true,
    salesDigestMorningLocalTime: "08:00",
    salesDigestEveningLocalTime: "20:00",
    salesDigestLastMorningSentFor: null,
    salesDigestLastEveningSentFor: null,
    salesDigestMorningEmailEnabled: true,
    salesDigestMorningPushEnabled: true,
    salesDigestEveningEmailEnabled: true,
    salesDigestEveningPushEnabled: true,
    notificationTone: "SERIOUS",
  });
});

test("notification preference repository selects and persists sale value", async () => {
  const calls: unknown[] = [];
  const repository = new UserPreferencesRepository({
    userPreferences: {
      findUnique: async (args: unknown) => {
        calls.push(args);
        return { saleNotificationValue: "GROSS_AMOUNT" };
      },
      upsert: async (args: unknown) => {
        calls.push(args);
        return { saleNotificationValue: "CONTRIBUTION_MARGIN" };
      },
    },
  } as never);
  const current = await repository.findNotificationPreferencesByUserId("user-1");
  assert.equal(current?.saleNotificationValue, "GROSS_AMOUNT");
  const saved = await repository.upsertNotificationPreferences("user-1", {
    saleNotificationValue: "CONTRIBUTION_MARGIN",
  });
  assert.equal(saved.saleNotificationValue, "CONTRIBUTION_MARGIN");
  assert.deepEqual(calls, [
    { where: { userId: "user-1" }, select: {
      promotionInviteNotificationsEnabled: true,
      salePushNotificationsEnabled: true,
      saleNotificationValue: true,
      notificationTone: true,
    } },
    { where: { userId: "user-1" },
      create: { userId: "user-1", saleNotificationValue: "CONTRIBUTION_MARGIN" },
      update: { saleNotificationValue: "CONTRIBUTION_MARGIN" },
      select: {
        promotionInviteNotificationsEnabled: true,
        salePushNotificationsEnabled: true,
        saleNotificationValue: true,
        notificationTone: true,
      } },
  ]);
});
