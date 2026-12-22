import { Marketplace } from "@prisma/client";

export class AdminPresenceMarketplaceAccountDto {
  id: string;
  marketplace: Marketplace;
  externalId: string;
  sellerName: string | null;
  isActive: boolean;
  syncStatus: string;
  tokenStatus: string;
}

export class AdminPresenceUserDto {
  id: string;
  name: string;
  email: string;
  role: string;
  isMember: boolean;
  ownerId: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  ownerMarketplaces: AdminPresenceMarketplaceAccountDto[];
  activeConnections: number;
  connectedAt: string;
  lastSeenAt: string;
  currentPaths: string[];
  userAgents: string[];
  ips: string[];
}

export class AdminPresenceDto {
  users: AdminPresenceUserDto[];
  totalUsers: number;
  totalConnections: number;
  generatedAt: string;
}
