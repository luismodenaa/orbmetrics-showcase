export type MetaAttributionContext = {
  metaSubjectId?: string;
  metaMarketingDisabled?: boolean;
  metaFbp?: string;
  metaFbc?: string;
  /** Server-verified request context, never accepted as a public DTO field. */
  registrationRequest?: import("./meta-registration-context").MetaRegistrationRequest;
};

export type MetaBrowserEvent = {
  eventId: string;
  eventName: "CompleteRegistration" | "StartTrial" | "ContaConectada";
  customData: Record<string, string | number>;
};

export type MetaPurchase = {
  orderId: string;
  paidAt: Date;
  plan: string;
  amount: number | null;
};

export const META_CONVERSIONS_QUEUE = "marketing.meta-conversions.dispatch";
export const META_CONVERSIONS_ENABLED = () => {
  const pixelEnabled = process.env.META_PIXEL_ENABLED?.trim().toLowerCase();
  return process.env.META_CONVERSIONS_ENABLED === "true" &&
    (!pixelEnabled || ["1", "true", "yes", "on"].includes(pixelEnabled)) &&
    Boolean(process.env.META_PIXEL_ID?.trim());
};

export function metaConsentVersions() {
  return {
    policyVersion:
      process.env.COOKIE_CONSENT_POLICY_VERSION?.trim() || "2026-05-11",
    bannerVersion: process.env.COOKIE_CONSENT_BANNER_VERSION?.trim() || "1",
  };
}

export function metaAmount(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !/^\d+(\.\d{1,2})?$/.test(value.trim()))
    return null;
  const amount = Number(value);
  return Number.isFinite(amount) &&
    amount > 0 &&
    Number.isSafeInteger(Math.round(amount * 100))
    ? Math.round(amount * 100) / 100
    : null;
}
