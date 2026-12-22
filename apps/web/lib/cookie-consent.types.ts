export type CookieConsentAction =
  | "AUTO_DEFAULT"
  | "ACCEPT_ALL"
  | "REJECT_NON_ESSENTIAL"
  | "SAVE_CUSTOM"
  | "REVOKE";

export interface CookieConsentCategories {
  necessary: boolean;
  analytics: boolean;
  marketing: boolean;
  preferences: boolean;
}

export interface CookieConsentVendorConfig {
  key: string;
  label: string;
  category: keyof CookieConsentCategories;
  enabled: boolean;
  provider?: string;
  id?: string | null;
  host?: string | null;
  uiHost?: string | null;
  events?: string[];
}

export interface CookieConsentCategoryConfig {
  key: keyof CookieConsentCategories;
  label: string;
  description: string;
  required: boolean;
  defaultAccepted: boolean;
  vendors: CookieConsentVendorConfig[];
}

export interface CookieConsentConfigResponse {
  policyVersion: string;
  bannerVersion: string;
  consentMaxAgeDays: number;
  categories: CookieConsentCategoryConfig[];
  vendors: {
    metaPixel: CookieConsentVendorConfig;
    googleTagManager: CookieConsentVendorConfig;
    posthog: CookieConsentVendorConfig;
  };
}

export interface CookieConsentResponse {
  subjectId: string;
  hasStoredConsent: boolean;
  isExpired: boolean;
  requiresRenewal: boolean;
  categories: CookieConsentCategories;
  policyVersion: string;
  bannerVersion: string;
  lastAction: CookieConsentAction | null;
  expiresAt: string | null;
  updatedAt: string | null;
}

/** Corpo enviado ao backend (o cliente completa `subjectId` e versões no serviço de persistência). */
export type UpsertCookieConsentBody = {
  subjectId: string;
  action: Exclude<CookieConsentAction, "AUTO_DEFAULT">;
  categories?: Pick<
    CookieConsentCategories,
    "analytics" | "marketing" | "preferences"
  >;
  policyVersion?: string;
  bannerVersion?: string;
  pagePath?: string;
};

export type UpsertCookieConsentPayload = Omit<
  UpsertCookieConsentBody,
  "subjectId" | "policyVersion" | "bannerVersion" | "pagePath"
> &
  Partial<Pick<UpsertCookieConsentBody, "pagePath">>;
