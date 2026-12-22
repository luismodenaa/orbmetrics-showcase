import { Marketplace } from "@prisma/client";

export class AdminUserPresenceDto {
  isOnline: boolean;
  isMember: boolean;
  ownerId: string | null;
  ownerName: string | null;
  activeConnections: number;
  connectedAt: string;
  lastSeenAt: string;
  currentPaths: string[];
}

export class AdminMarketplaceAccountDto {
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
}

export class AdminUserDto {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  emailVerifiedAt: Date | null;
  timezone: string;
  role: string;
  createdAt: Date;
  marketplaceAccounts: AdminMarketplaceAccountDto[];
  presence: AdminUserPresenceDto | null;
}

export class AdminUserListDto {
  users: AdminUserDto[];
  total: number;
  page: number;
  pageSize: number;
}
