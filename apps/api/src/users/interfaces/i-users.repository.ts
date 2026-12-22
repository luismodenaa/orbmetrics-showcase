import type {
  User,
  SystemRole,
  Marketplace,
} from "@prisma/client";

export type UserWithAccounts = User & {
  marketplaceAccounts: {
    id: string;
    marketplace: Marketplace;
    externalId: string;
    sellerName: string | null;
    syncStatus: string;
    tokenStatus: string;
    isActive: boolean;
    lastSyncAt: Date | null;
    taxConfiguredAt: Date | null;
    hasProductAds: boolean;
    createdAt: Date;
  }[];
};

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

export type UpdateUserData = {
  name?: string;
  phoneNumber?: string | null;
  email?: string;
  normalizedEmail?: string;
  pendingEmail?: string | null;
  emailVerifiedAt?: Date;
  timezone?: string;
};

export type TrialRegistrationData = import("@orbmetrics/core").BillingTrialSetup & {
  metaAttribution?: import("@orbmetrics/core").MetaAttributionContext;
};

export interface IUsersRepository {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  create(data: CreateUserData): Promise<User>;
  createWithTrial(
    data: CreateUserData,
    trial: TrialRegistrationData,
  ): Promise<User>;
  overwriteUnverifiedWithTrial(
    id: string,
    data: UpdateUserData,
    trial: TrialRegistrationData,
  ): Promise<User>;
  update(id: string, data: UpdateUserData): Promise<User>;
  findMany(filters: {
    search?: string;
    role?: SystemRole;
    hasMarketplace?: boolean;
    page: number;
    pageSize: number;
  }): Promise<{ users: UserWithAccounts[]; total: number }>;
  updateRole(id: string, role: SystemRole): Promise<User>;
  markEmailVerified(id: string): Promise<User>;
  revokeAuthSessionsByUserId(id: string): Promise<void>;
}
