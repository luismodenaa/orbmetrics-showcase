import { BadRequestException, Injectable } from "@nestjs/common";
import { CookieConsentAction } from "@prisma/client";
import { addDays } from "date-fns";
import { createHmac } from "node:crypto";
import { UpsertCookieConsentDto } from "./dto/upsert-cookie-consent.dto";
import { CookieConsentRepository } from "./cookie-consent.repository";
import type { CookieConsentCategories } from "./interfaces/i-cookie-consent.repository";

const DEFAULT_POLICY_VERSION = "2026-05-11";
const DEFAULT_BANNER_VERSION = "1";
const DEFAULT_CONSENT_MAX_AGE_DAYS = 365;
const DEFAULT_EVENT_RETENTION_DAYS = 730;
const DEFAULT_META_PIXEL_ID = "";

export interface CookieConsentRequestContext {
  userId?: string | null;
  requestIp?: string | null;
  userAgent?: string | null;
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

@Injectable()
export class CookieConsentService {
  constructor(private readonly repository: CookieConsentRepository) {}

  getConfig(): CookieConsentConfigResponse {
    const metaPixel = this.buildMetaPixelVendor();
    const googleTagManager = this.buildGoogleTagManagerVendor();
    const posthog = this.buildPosthogVendor();

    return {
      policyVersion: this.policyVersion,
      bannerVersion: this.bannerVersion,
      consentMaxAgeDays: this.consentMaxAgeDays,
      categories: [
        {
          key: "necessary",
          label: "Cookies Necessários",
          description:
            "Essenciais para autenticação, segurança e funcionamento básico da plataforma.",
          required: true,
          defaultAccepted: true,
          vendors: [
            {
              key: "orbmetrics_session",
              label: "Sessão e segurança OrbMetrics",
              category: "necessary",
              enabled: true,
              provider: "OrbMetrics",
            },
          ],
        },
        {
          key: "analytics",
          label: "Cookies de Analytics",
          description:
            "Ajudam a entender uso da plataforma e melhorar estabilidade e experiência.",
          required: false,
          defaultAccepted: false,
          vendors: [googleTagManager, posthog],
        },
        {
          key: "marketing",
          label: "Cookies de Marketing",
          description:
            "Usados para medir campanhas, eventos de funil e personalização de anúncios.",
          required: false,
          defaultAccepted: false,
          vendors: [metaPixel],
        },
        {
          key: "preferences",
          label: "Cookies de Preferências",
          description:
            "Lembram escolhas de interface e preferências que não são essenciais.",
          required: false,
          defaultAccepted: false,
          vendors: [
            {
              key: "orbmetrics_preferences",
              label: "Preferências OrbMetrics",
              category: "preferences",
              enabled: true,
              provider: "OrbMetrics",
            },
          ],
        },
      ],
      vendors: {
        metaPixel,
        googleTagManager,
        posthog,
      },
    };
  }

  async getConsent(subjectId: string): Promise<CookieConsentResponse> {
    const normalizedSubjectId = this.normalizeSubjectId(subjectId);
    const subjectHash = this.hmac(normalizedSubjectId);
    const preference = await this.repository.findCurrentBySubjectHash(subjectHash);

    if (!preference) {
      return this.defaultConsentResponse(normalizedSubjectId, {
        isExpired: false,
      });
    }

    const isExpired = preference.expiresAt.getTime() <= Date.now();
    const isOutdated =
      preference.policyVersion !== this.policyVersion ||
      preference.bannerVersion !== this.bannerVersion;
    if (isExpired || isOutdated) {
      return this.defaultConsentResponse(normalizedSubjectId, {
        isExpired,
        requiresRenewal: isOutdated,
      });
    }

    return {
      subjectId: normalizedSubjectId,
      hasStoredConsent: true,
      isExpired: false,
      requiresRenewal: false,
      categories: {
        necessary: true,
        analytics: preference.analytics,
        marketing: preference.marketing,
        preferences: preference.preferences,
      },
      policyVersion: preference.policyVersion,
      bannerVersion: preference.bannerVersion,
      lastAction: preference.lastAction,
      expiresAt: preference.expiresAt.toISOString(),
      updatedAt: preference.updatedAt.toISOString(),
    };
  }

  async saveConsent(
    dto: UpsertCookieConsentDto,
    context: CookieConsentRequestContext = {},
  ): Promise<CookieConsentResponse> {
    this.assertCurrentVersions(dto);

    const normalizedSubjectId = this.normalizeSubjectId(dto.subjectId);
    const now = new Date();
    const categories = this.resolveCategories(dto);
    const subjectHash = this.hmac(normalizedSubjectId);
    const requestIpHash = this.hmacNullable(context.requestIp);
    const userAgentHash = this.hmacNullable(context.userAgent);

    const { preference } = await this.repository.upsertConsent({
      subjectHash,
      userId: context.userId ?? null,
      action: dto.action,
      categories,
      policyVersion: this.policyVersion,
      bannerVersion: this.bannerVersion,
      requestIpHash,
      userAgentHash,
      pagePath: this.sanitizePagePath(dto.pagePath),
      expiresAt: addDays(now, this.consentMaxAgeDays),
      retentionUntil: addDays(now, this.eventRetentionDays),
    });

    return {
      subjectId: normalizedSubjectId,
      hasStoredConsent: true,
      isExpired: false,
      requiresRenewal: false,
      categories: {
        necessary: true,
        analytics: preference.analytics,
        marketing: preference.marketing,
        preferences: preference.preferences,
      },
      policyVersion: preference.policyVersion,
      bannerVersion: preference.bannerVersion,
      lastAction: preference.lastAction,
      expiresAt: preference.expiresAt.toISOString(),
      updatedAt: preference.updatedAt.toISOString(),
    };
  }

  private resolveCategories(dto: UpsertCookieConsentDto): CookieConsentCategories {
    if (dto.action === CookieConsentAction.ACCEPT_ALL) {
      return {
        necessary: true,
        analytics: true,
        marketing: true,
        preferences: true,
      };
    }

    if (
      dto.action === CookieConsentAction.REJECT_NON_ESSENTIAL ||
      dto.action === CookieConsentAction.REVOKE
    ) {
      return this.defaultCategories();
    }

    return {
      necessary: true,
      analytics: dto.categories?.analytics ?? false,
      marketing: dto.categories?.marketing ?? false,
      preferences: dto.categories?.preferences ?? false,
    };
  }

  private assertCurrentVersions(dto: UpsertCookieConsentDto): void {
    if (dto.policyVersion && dto.policyVersion !== this.policyVersion) {
      throw new BadRequestException("Versão da política de cookies desatualizada");
    }

    if (dto.bannerVersion && dto.bannerVersion !== this.bannerVersion) {
      throw new BadRequestException("Versão do banner de cookies desatualizada");
    }
  }

  private defaultConsentResponse(
    subjectId: string,
    state: { isExpired: boolean; requiresRenewal?: boolean },
  ): CookieConsentResponse {
    return {
      subjectId,
      hasStoredConsent: false,
      isExpired: state.isExpired,
      requiresRenewal: state.requiresRenewal ?? false,
      categories: this.defaultCategories(),
      policyVersion: this.policyVersion,
      bannerVersion: this.bannerVersion,
      lastAction: null,
      expiresAt: null,
      updatedAt: null,
    };
  }

  private defaultCategories(): CookieConsentCategories {
    return {
      necessary: true,
      analytics: false,
      marketing: false,
      preferences: false,
    };
  }

  private buildMetaPixelVendor(): CookieConsentVendorConfig {
    const pixelId = this.envString("META_PIXEL_ID") || DEFAULT_META_PIXEL_ID;
    return {
      key: "meta_pixel",
      label: "Meta Pixel",
      category: "marketing",
      enabled: this.envBoolean("META_PIXEL_ENABLED", true) && Boolean(pixelId),
      provider: "Meta",
      id: pixelId,
      events: [
        "PageView",
        "ViewContent",
        "AddToCart",
        "InitiateCheckout",
        "CompleteRegistration",
      ],
    };
  }

  private buildGoogleTagManagerVendor(): CookieConsentVendorConfig {
    const containerId = this.envString("GOOGLE_TAG_MANAGER_ID");
    return {
      key: "google_tag_manager",
      label: "Google Tag Manager",
      category: "analytics",
      enabled:
        this.envBoolean("GOOGLE_TAG_MANAGER_ENABLED", false) &&
        Boolean(containerId),
      provider: "Google",
      id: containerId,
    };
  }

  private buildPosthogVendor(): CookieConsentVendorConfig {
    const projectToken = this.envString("POSTHOG_API_KEY");
    const ingestHost =
      this.envString("POSTHOG_HOST") || "https://us.i.posthog.com";
    const host = this.envString("POSTHOG_WEB_HOST") || ingestHost;
    const uiHost =
      this.envString("POSTHOG_UI_HOST") || "https://us.posthog.com";
    return {
      key: "posthog",
      label: "PostHog",
      category: "analytics",
      enabled:
        this.envBoolean("POSTHOG_ENABLED", false) &&
        Boolean(projectToken),
      provider: "PostHog",
      id: projectToken,
      host,
      uiHost,
    };
  }

  private normalizeSubjectId(subjectId: string): string {
    const normalized = subjectId.trim();
    if (normalized.length < 16 || normalized.length > 128) {
      throw new BadRequestException("Identificador de consentimento inválido");
    }

    return normalized;
  }

  private sanitizePagePath(pagePath: string | undefined): string | null {
    const normalized = pagePath?.trim();
    if (!normalized) return null;
    if (!normalized.startsWith("/") || normalized.startsWith("//")) return null;
    return normalized.slice(0, 2048);
  }

  private hmacNullable(value: string | null | undefined): string | null {
    const normalized = value?.trim();
    return normalized ? this.hmac(normalized) : null;
  }

  private hmac(value: string): string {
    const secret =
      process.env.PRIVACY_AUDIT_SECRET?.trim() || process.env.JWT_SECRET?.trim();
    if (!secret) {
      throw new Error("PRIVACY_AUDIT_SECRET ou JWT_SECRET deve estar configurado");
    }

    return createHmac("sha256", secret).update(value).digest("hex");
  }

  private envString(name: string): string | null {
    return process.env[name]?.trim() || null;
  }

  private envBoolean(name: string, defaultValue: boolean): boolean {
    const raw = this.envString(name);
    if (!raw) return defaultValue;
    return ["1", "true", "yes", "on"].includes(raw.toLowerCase());
  }

  private envInteger(name: string, defaultValue: number): number {
    const raw = this.envString(name);
    if (!raw) return defaultValue;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultValue;
  }

  private get policyVersion(): string {
    return this.envString("COOKIE_CONSENT_POLICY_VERSION") || DEFAULT_POLICY_VERSION;
  }

  private get bannerVersion(): string {
    return this.envString("COOKIE_CONSENT_BANNER_VERSION") || DEFAULT_BANNER_VERSION;
  }

  private get consentMaxAgeDays(): number {
    return this.envInteger(
      "COOKIE_CONSENT_MAX_AGE_DAYS",
      DEFAULT_CONSENT_MAX_AGE_DAYS,
    );
  }

  private get eventRetentionDays(): number {
    return this.envInteger(
      "COOKIE_CONSENT_RETENTION_DAYS",
      DEFAULT_EVENT_RETENTION_DAYS,
    );
  }
}
