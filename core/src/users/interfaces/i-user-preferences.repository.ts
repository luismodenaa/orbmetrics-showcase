import type { NotificationTone, SaleNotificationValue } from "@prisma/client";

/** Campos do digest vindos de `UserPreferences` (sem dados cadastrais). */
export type SalesDigestPreferencesSnapshot = {
  salesDigestMorningEnabled: boolean;
  salesDigestEveningEnabled: boolean;
  salesDigestMorningLocalTime: string;
  salesDigestEveningLocalTime: string;
  salesDigestLastMorningSentFor: string | null;
  salesDigestLastEveningSentFor: string | null;
  salesDigestMorningEmailEnabled: boolean;
  salesDigestMorningPushEnabled: boolean;
  salesDigestEveningEmailEnabled: boolean;
  salesDigestEveningPushEnabled: boolean;
  notificationTone: NotificationTone;
};

export type NotificationPreferencesSnapshot = {
  promotionInviteNotificationsEnabled: boolean;
  salePushNotificationsEnabled: boolean;
  saleNotificationValue: SaleNotificationValue;
  notificationTone: NotificationTone;
};

/** Usuário elegível ao cron do digest + preferências já achatadas para o dispatcher. */
export type DigestEligibleUser = {
  id: string;
  email: string;
  name: string;
  timezone: string;
} & SalesDigestPreferencesSnapshot;

export interface IUserPreferencesRepository {
  findEligibleSalesDigestUsers(): Promise<DigestEligibleUser[]>;

  findSalesDigestPreferencesByUserId(
    userId: string,
  ): Promise<SalesDigestPreferencesSnapshot | null>;

  findNotificationPreferencesByUserId(
    userId: string,
  ): Promise<NotificationPreferencesSnapshot | null>;

  upsertSalesDigestPreferences(
    userId: string,
    patch: Partial<SalesDigestPreferencesSnapshot>,
  ): Promise<SalesDigestPreferencesSnapshot>;

  upsertNotificationPreferences(
    userId: string,
    patch: Partial<NotificationPreferencesSnapshot>,
  ): Promise<NotificationPreferencesSnapshot>;

  markDigestSentForSlot(
    userId: string,
    slot: "morning" | "evening",
    calendarDayKey: string,
  ): Promise<void>;
}
