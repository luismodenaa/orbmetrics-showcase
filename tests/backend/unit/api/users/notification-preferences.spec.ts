import * as assert from "node:assert/strict";
import { test } from "node:test";
import { validate } from "class-validator";
import { UsersService } from "@orbmetrics/api/users/users.service";
import { UpdateNotificationPreferencesDto } from "@orbmetrics/api/users/dto/update-notification-preferences.dto";

test("users without stored preferences default to gross amount", async () => {
  const service = new UsersService(
    { findById: async () => ({ id: "user-1" }) } as never,
    { findNotificationPreferencesByUserId: async () => null } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const response = await service.getNotificationPreferences("user-1");
  assert.equal(response.saleNotificationValue, "GROSS_AMOUNT");
  assert.equal(response.salePushNotificationsEnabled, true);
});

test("updating sale value persists only the requested preference", async () => {
  const patches: unknown[] = [];
  const service = new UsersService(
    { findById: async () => ({ id: "user-1" }) } as never,
    {
      findNotificationPreferencesByUserId: async () => ({
        promotionInviteNotificationsEnabled: true,
        salePushNotificationsEnabled: true,
        saleNotificationValue: "CONTRIBUTION_MARGIN",
        notificationTone: "SERIOUS",
      }),
      upsertNotificationPreferences: async (_userId: string, patch: unknown) => {
        patches.push(patch);
      },
    } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const result = await service.updateNotificationPreferences("user-1", {
    saleNotificationValue: "CONTRIBUTION_MARGIN",
  });
  assert.deepEqual(patches, [{ saleNotificationValue: "CONTRIBUTION_MARGIN" }]);
  assert.equal(result.saleNotificationValue, "CONTRIBUTION_MARGIN");
});

test("sale notification value rejects unsupported input", async () => {
  const dto = new UpdateNotificationPreferencesDto();
  dto.saleNotificationValue = "OTHER" as never;
  assert.ok((await validate(dto)).some((error) => error.property === "saleNotificationValue"));
});
