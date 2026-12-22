import type { User, SystemRole } from "@prisma/client";
import type { UserWithAccounts } from "./i-users.repository";
import type { TrialRegistrationData } from "./i-users.repository";
import type { UpdateNotificationPreferencesDto } from "../dto/update-notification-preferences.dto";
import type { UpdateSalesDigestDto } from "../dto/update-sales-digest.dto";
import type { NotificationTone, SaleNotificationValue } from "@prisma/client";

export type { User };

export type CreateUserData = {
  name: string;
  email: string;
  password?: string | null;
  phoneNumber?: string | null;
  timezone?: string;
  role?: SystemRole;
  emailVerifiedAt?: Date | null;
};

export type SalesDigestPreferencesResponse = {
  salesDigestMorningEnabled: boolean;
  salesDigestEveningEnabled: boolean;
  salesDigestMorningLocalTime: string;
  salesDigestEveningLocalTime: string;
  salesDigestMorningEmailEnabled: boolean;
  salesDigestMorningPushEnabled: boolean;
  salesDigestEveningEmailEnabled: boolean;
  salesDigestEveningPushEnabled: boolean;
};

export type NotificationPreferencesResponse = {
  promotionInviteNotificationsEnabled: boolean;
  salePushNotificationsEnabled: boolean;
  saleNotificationValue: SaleNotificationValue;
  notificationTone: NotificationTone;
};

export interface IUsersService {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  create(data: CreateUserData): Promise<User>;
  createWithTrial(
    data: CreateUserData,
    trial: TrialRegistrationData,
  ): Promise<User>;
  updateProfile(
    id: string,
    name: string,
    phoneNumber?: string | null,
  ): Promise<Omit<User, "password">>;
  findMany(filters: {
    search?: string;
    role?: SystemRole;
    hasMarketplace?: boolean;
    page: number;
    pageSize: number;
  }): Promise<{ users: UserWithAccounts[]; total: number }>;
  updateRole(id: string, role: SystemRole): Promise<User>;
  markEmailVerified(id: string): Promise<User>;
  overwriteUnverifiedWithTrial(
    id: string,
    name: string,
    trial: TrialRegistrationData,
    phoneNumber?: string | null,
    timezone?: string,
  ): Promise<User>;
  requestEmailChange(id: string, newEmail: string): Promise<void>;
  confirmCurrentEmailForChange(id: string, code: string): Promise<void>;
  confirmEmailChange(id: string, code: string): Promise<void>;
  getSalesDigestPreferences(id: string): Promise<SalesDigestPreferencesResponse>;
  updateSalesDigestPreferences(
    id: string,
    dto: UpdateSalesDigestDto,
  ): Promise<SalesDigestPreferencesResponse>;
  getNotificationPreferences(id: string): Promise<NotificationPreferencesResponse>;
  updateNotificationPreferences(
    id: string,
    dto: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferencesResponse>;
}
