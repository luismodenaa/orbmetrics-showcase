import { addDays } from "date-fns";
import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { MetaRegistrationRequest } from "./meta-registration-context";
import {
  metaConsentVersions,
  type MetaBrowserEvent,
} from "./meta-conversions.types";

export type MetaConsent = {
  userId: string | null;
  marketing: boolean;
  expiresAt: Date;
  policyVersion: string;
  bannerVersion: string;
};

export function allowsMetaMarketing(
  consent: MetaConsent | null,
  userId: string,
): consent is MetaConsent {
  const versions = metaConsentVersions();
  return Boolean(
    consent &&
    (consent.userId === null || consent.userId === userId) &&
    consent.marketing &&
    consent.expiresAt > new Date() &&
    consent.policyVersion === versions.policyVersion &&
    consent.bannerVersion === versions.bannerVersion,
  );
}

export function metaCookie(value?: string): string | null {
  return value && /^fb\.\d+\.\d{13}\.[A-Za-z0-9._-]{1,450}$/.test(value)
    ? value
    : null;
}

export function registrationMetaEvents(userId: string): MetaBrowserEvent[] {
  return [
    {
      eventId: `reg_${userId}`,
      eventName: "CompleteRegistration",
      customData: { content_name: "cadastro" },
    },
    {
      eventId: `trial_${userId}`,
      eventName: "StartTrial",
      customData: { value: 0, currency: "BRL", predicted_ltv: 97.9 },
    },
  ];
}

export function metaMarketplaceName(marketplace: string): string | undefined {
  const names: Record<string, string> = {
    MERCADO_LIVRE: "mercadolivre",
    SHOPEE: "shopee",
  };
  return names[marketplace];
}

export function metaPlanName(plan: string): string {
  const names: Record<string, string> = {
    PRO: "Pro",
    SCALE: "Scale",
    START: "Start",
  };
  return names[plan] ?? plan;
}

export function buildMetaPayload(input: {
  user: { id: string; email: string; phoneNumber: string | null };
  attribution: { fbp: string | null; fbc: string | null };
  eventId: string;
  eventName: string;
  customData: Prisma.InputJsonObject;
  occurredAt: Date;
  path: string;
  registrationRequest?: MetaRegistrationRequest;
}) {
  const hash = (value: string) =>
    createHash("sha256").update(value).digest("hex");
  const digits = input.user.phoneNumber?.replace(/\D/g, "") || "";
  const phone =
    digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  const origin = new URL(
    process.env.FRONTEND_URL || "https://orbmetrics.example",
  ).origin;
  return {
    event_name: input.eventName,
    event_id: input.eventId,
    event_time: Math.floor(input.occurredAt.getTime() / 1000),
    action_source: "website",
    event_source_url: new URL(input.path, origin).toString(),
    custom_data: input.customData,
    user_data: {
      ...(["CompleteRegistration", "StartTrial"].includes(input.eventName) ? { external_id: [hash(input.user.id)] } : {}),
      em: [hash(input.user.email.trim().toLowerCase())],
      ...(phone.length >= 10 && phone.length <= 15
        ? { ph: [hash(phone)] }
        : {}),
      ...(input.attribution.fbp ? { fbp: input.attribution.fbp } : {}),
      ...(input.attribution.fbc ? { fbc: input.attribution.fbc } : {}),
      ...(input.registrationRequest?.clientIpAddress ? { client_ip_address: input.registrationRequest.clientIpAddress } : {}),
      ...(input.registrationRequest?.clientUserAgent ? { client_user_agent: input.registrationRequest.clientUserAgent } : {}),
    },
  };
}


/** The site's existing default; this records policy application, not a visitor's acceptance. */
export function automaticTrackingPreference(now = new Date()) {
  const days = (name: string, fallback: number) => {
    const parsed = Number.parseInt(process.env[name]?.trim() ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  };
  return {
    userId: null,
    necessary: true,
    analytics: true,
    marketing: true,
    preferences: false,
    lastAction: "AUTO_DEFAULT" as const,
    ...metaConsentVersions(),
    expiresAt: addDays(now, days("COOKIE_CONSENT_MAX_AGE_DAYS", 365)),
    retentionUntil: addDays(now, days("COOKIE_CONSENT_RETENTION_DAYS", 730)),
  };
}
