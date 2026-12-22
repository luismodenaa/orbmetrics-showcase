import type { CookieConsentCategories, CookieConsentResponse } from "./cookie-consent.types";

const TRACKING_PREFERENCES_KEY = "orbmetrics.tracking.preferences";

export type OptionalTrackingPreferences = Pick<
  CookieConsentCategories,
  "analytics" | "marketing" | "preferences"
>;

const DEFAULT_TRACKING_PREFERENCES: OptionalTrackingPreferences = {
  analytics: true,
  marketing: true,
  preferences: false,
};

export function readTrackingPreferences(): OptionalTrackingPreferences | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(TRACKING_PREFERENCES_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const value = parsed as Record<string, unknown>;
    if (
      typeof value.analytics !== "boolean" ||
      typeof value.marketing !== "boolean" ||
      typeof value.preferences !== "boolean"
    ) {
      return null;
    }
    return {
      analytics: value.analytics,
      marketing: value.marketing,
      preferences: value.preferences,
    };
  } catch {
    return null;
  }
}

export function saveTrackingPreferences(preferences: OptionalTrackingPreferences): void {
  if (typeof window === "undefined") return;
  const secure = window.location.protocol === "https:" ? ";Secure" : "";
  try {
    document.cookie = `orbmetrics_tracking_marketing=${preferences.marketing ? "1" : "0"};path=/;max-age=31536000;SameSite=Lax${secure}`;
  } catch {
    // Local preferences still apply if the browser refuses cookies.
  }
  try {
    window.localStorage.setItem(TRACKING_PREFERENCES_KEY, JSON.stringify(preferences));
  } catch {
    // O estado da visita continua válido quando o armazenamento é bloqueado.
  }
}

export function resolveTrackingPreferences(
  consent: CookieConsentResponse | null,
  stored: OptionalTrackingPreferences | null,
): OptionalTrackingPreferences {
  if (stored) return stored;
  if (consent?.hasStoredConsent) {
    return {
      analytics: consent.categories.analytics,
      marketing: consent.categories.marketing,
      preferences: consent.categories.preferences,
    };
  }
  return DEFAULT_TRACKING_PREFERENCES;
}
