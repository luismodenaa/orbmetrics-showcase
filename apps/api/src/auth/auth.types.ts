import type { Marketplace } from "@prisma/client";

export type RequestContext = {
  ip: string;
  userAgent: string;
  metaRegistrationRequest?: import("@orbmetrics/core/meta-conversions/meta-registration-context").MetaRegistrationRequest;
};

export type SafeAuthUser = {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  timezone: string;
  role: string;
};

export type AuthenticatedResult = {
  status: "ok";
  accessToken: string;
  refreshToken: string;
  accessTokenMaxAgeSeconds: number;
  refreshTokenMaxAgeSeconds: number | null;
  user: SafeAuthUser;
  registrationCompleted?: boolean;
};

export type AdminAuthenticatedResult = {
  status: "ok";
  accessToken: string;
  accessTokenMaxAgeSeconds: number;
  user: SafeAuthUser;
};

export type MarketplaceConnectionSurface = "CORE" | "ADS";

export type MarketplaceConnectionReason =
  | "CONNECTED"
  | "REQUIRES_TAX"
  | "USER_CANCELLED"
  | "STATE_EXPIRED"
  | "SHOP_MISMATCH"
  | "PERMISSION_DENIED"
  | "ACCOUNT_INELIGIBLE"
  | "PROVIDER_UNAVAILABLE"
  | "UNEXPECTED";

export type MarketplaceConnectionOutcome = {
  connectionSurface: MarketplaceConnectionSurface;
  connectionResult: "SUCCESS" | "ERROR";
  connectionReason: MarketplaceConnectionReason;
  marketplace: Marketplace;
  marketplaceAccountId?: string;
};
