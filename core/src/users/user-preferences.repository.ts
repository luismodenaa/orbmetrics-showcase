import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import {
  SALES_DIGEST_EVENING_DEFAULT,
  SALES_DIGEST_MORNING_DEFAULT,
} from "../sales-digest/sales-digest-time";
import type {
  DigestEligibleUser,
  IUserPreferencesRepository,
  NotificationPreferencesSnapshot,
  SalesDigestPreferencesSnapshot,
} from "./interfaces/i-user-preferences.repository";

const salesDigestSelect = {
  salesDigestMorningEnabled: true,
  salesDigestEveningEnabled: true,
  salesDigestMorningLocalTime: true,
  salesDigestEveningLocalTime: true,
  salesDigestLastMorningSentFor: true,
  salesDigestLastEveningSentFor: true,
  salesDigestMorningEmailEnabled: true,
  salesDigestMorningPushEnabled: true,
  salesDigestEveningEmailEnabled: true,
  salesDigestEveningPushEnabled: true,
  notificationTone: true,
} as const;

const notificationPreferencesSelect = {
  promotionInviteNotificationsEnabled: true,
  salePushNotificationsEnabled: true,
  saleNotificationValue: true,
  notificationTone: true,
} as const;

@Injectable()
export class UserPreferencesRepository implements IUserPreferencesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findEligibleSalesDigestUsers(): Promise<DigestEligibleUser[]> {
    const rows = await this.prisma.user.findMany({
      where: {
        marketplaceAccounts: { some: { isActive: true } },
        OR: [
          { preferences: { is: null } },
          {
            preferences: {
              is: {
                OR: [
                  { salesDigestMorningEnabled: true },
                  { salesDigestEveningEnabled: true },
                ],
              },
            },
          },
        ],
      },
      select: {
        id: true,
        email: true,
        name: true,
        timezone: true,
        preferences: { select: salesDigestSelect },
      },
    });

    const out: DigestEligibleUser[] = [];
    for (const r of rows) {
      const p = r.preferences;
      if (!p) {
        out.push({
          id: r.id,
          email: r.email,
          name: r.name,
          timezone: r.timezone,
          salesDigestMorningEnabled: true,
          salesDigestEveningEnabled: true,
          salesDigestMorningLocalTime: SALES_DIGEST_MORNING_DEFAULT,
          salesDigestEveningLocalTime: SALES_DIGEST_EVENING_DEFAULT,
          salesDigestLastMorningSentFor: null,
          salesDigestLastEveningSentFor: null,
          salesDigestMorningEmailEnabled: true,
          salesDigestMorningPushEnabled: true,
          salesDigestEveningEmailEnabled: true,
          salesDigestEveningPushEnabled: true,
          notificationTone: "SERIOUS",
        });
        continue;
      }
      if (!p.salesDigestMorningEnabled && !p.salesDigestEveningEnabled) continue;
      out.push({
        id: r.id,
        email: r.email,
        name: r.name,
        timezone: r.timezone,
        ...p,
      });
    }
    return out;
  }

  async findSalesDigestPreferencesByUserId(
    userId: string,
  ): Promise<SalesDigestPreferencesSnapshot | null> {
    return this.prisma.userPreferences.findUnique({
      where: { userId },
      select: salesDigestSelect,
    });
  }

  async findNotificationPreferencesByUserId(
    userId: string,
  ): Promise<NotificationPreferencesSnapshot | null> {
    return this.prisma.userPreferences.findUnique({
      where: { userId },
      select: notificationPreferencesSelect,
    });
  }

  async upsertSalesDigestPreferences(
    userId: string,
    patch: Partial<SalesDigestPreferencesSnapshot>,
  ): Promise<SalesDigestPreferencesSnapshot> {
    return this.prisma.userPreferences.upsert({
      where: { userId },
      create: { userId, ...patch },
      update: patch,
      select: salesDigestSelect,
    });
  }

  async upsertNotificationPreferences(
    userId: string,
    patch: Partial<NotificationPreferencesSnapshot>,
  ): Promise<NotificationPreferencesSnapshot> {
    return this.prisma.userPreferences.upsert({
      where: { userId },
      create: { userId, ...patch },
      update: patch,
      select: notificationPreferencesSelect,
    });
  }

  async markDigestSentForSlot(
    userId: string,
    slot: "morning" | "evening",
    calendarDayKey: string,
  ): Promise<void> {
    const data =
      slot === "morning"
        ? { salesDigestLastMorningSentFor: calendarDayKey }
        : { salesDigestLastEveningSentFor: calendarDayKey };

    await this.prisma.userPreferences.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
  }
}
