import type { Marketplace, SubscriptionStatus, BillingPlan, SystemRole } from "@prisma/client";
import type { RolePermissions } from "../../roles/permissions.types";

export interface McpSubscriptionFacts {
  plan: BillingPlan;
  status: SubscriptionStatus;
  trialEndsAt: Date;
  accessEndsAt: Date | null;
  pricingTermsVersion?: string | null;
  freePlanEligible?: boolean | null;
  firstMarketplaceConnectedAt?: Date | null;
  manualAccess: { plan: BillingPlan; endsAt: Date | null; revokedAt: Date | null } | null;
}

export interface McpIdentity {
  id: string;
  name: string;
  timezone: string;
  systemRole: SystemRole;
  membership: {
    ownerId: string;
    isActive: boolean;
    deletedAt: Date | null;
    permissions: RolePermissions | null;
  } | null;
}

export interface McpAccountSummary {
  id: string;
  marketplace: Marketplace;
  label: string;
  isActive: boolean;
  lastSyncAt: Date | null;
}

export interface McpConnectionRecord {
  id: string;
  publicId: string;
  ownerId: string;
  userId: string;
  userName: string | null;
  name: string;
  expiresAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
  accountIds: string[];
}

export interface NewMcpConnection {
  ownerId: string;
  userId: string;
  name: string;
  publicId: string;
  tokenHash: string;
  expiresAt: Date;
  accountIds: string[];
}

export interface McpAuditEntry {
  connectionId: string;
  ownerId: string;
  userId: string;
  tool: string;
  outcome: string;
  errorCode: string | null;
  durationMs: number;
  resultCount: number | null;
  expiresAt: Date;
}

/** Authenticated caller of the management API (owner or member). */
export interface McpManagementPrincipal {
  userId: string;
  ownerId: string;
  isMember: boolean;
  permissions: RolePermissions | null;
  ownerName: string | null;
}

export type McpErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "PLAN_REQUIRED"
  | "INVALID_ARGUMENTS"
  | "RATE_LIMITED"
  | "RESPONSE_TOO_LARGE"
  | "TIMEOUT"
  | "UNAVAILABLE";
