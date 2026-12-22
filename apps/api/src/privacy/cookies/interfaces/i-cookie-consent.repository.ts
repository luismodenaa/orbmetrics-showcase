import type {
  CookieConsentAction,
  CookieConsentEvent,
  CookieConsentPreference,
} from "@prisma/client";

export interface CookieConsentCategories {
  necessary: boolean;
  analytics: boolean;
  marketing: boolean;
  preferences: boolean;
}

export interface UpsertCookieConsentInput {
  subjectHash: string;
  userId?: string | null;
  action: CookieConsentAction;
  categories: CookieConsentCategories;
  policyVersion: string;
  bannerVersion: string;
  requestIpHash?: string | null;
  userAgentHash?: string | null;
  pagePath?: string | null;
  expiresAt: Date;
  retentionUntil: Date;
}

export interface UpsertCookieConsentResult {
  preference: CookieConsentPreference;
  event: CookieConsentEvent;
}

export interface ICookieConsentRepository {
  findCurrentBySubjectHash(
    subjectHash: string,
  ): Promise<CookieConsentPreference | null>;

  upsertConsent(
    input: UpsertCookieConsentInput,
  ): Promise<UpsertCookieConsentResult>;
}
