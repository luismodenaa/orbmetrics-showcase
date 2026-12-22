import type { AuthUser } from "@/store/auth.store";
import type { CookieConsentVendorConfig } from "./cookie-consent.types";
import {
  bootstrapGoogleTagManager,
  disableGoogleTagManager,
  googleTagManagerTrackEvent,
} from "./google-tag-manager";
import { flushMetaConversions } from "./meta-conversions";
import {
  bootstrapPosthogClient,
  captureEvent,
  capturePageview,
  shutdownPosthogClient,
  resetPosthogIdentity,
  trackDomain,
} from "./posthog-client";

const MARKETING_EVENT_NAVIGATION_DELAY_MS = 300;

export {
  captureEvent,
  capturePageview,
  resetPosthogIdentity,
  trackDomain,
  identifyUser,
  setMarketplaceGroup,
  isPosthogActive,
} from "./posthog-client";

/**
 * Google Tag Manager — o script só é injetado quando o backend marcar o vendor como `enabled`
 * e o usuário tiver consentido com Analytics.
 */
export function bootstrapGoogleTagManagerVendor(
  vendor: CookieConsentVendorConfig,
  analyticsAccepted: boolean,
): void {
  if (!analyticsAccepted || !vendor.enabled || !vendor.id) {
    disableGoogleTagManager();
    return;
  }

  bootstrapGoogleTagManager(vendor.id);
}

export function trackGoogleTagManagerEvent(
  event: string,
  data?: Record<string, unknown>,
): void {
  googleTagManagerTrackEvent(event, data);
}

export async function trackEmailRegistrationConfirmed(options: {
  method?: "social" | "email_verification";
  marketingAllowed: boolean;
  metaPixelId?: string | null;
}): Promise<void> {
  trackGoogleTagManagerEvent("cadastro_sucesso", {
    method: options.method ?? "email_verification",
  });

  if (!options.marketingAllowed || !options.metaPixelId) {
    return;
  }

  try {
    await flushMetaConversions(options.metaPixelId);
    await new Promise((resolve) =>
      setTimeout(resolve, MARKETING_EVENT_NAVIGATION_DELAY_MS),
    );
  } catch (err) {
    console.error(err);
  }
}

/**
 * PostHog respeita a preferência efetiva de Analytics da visita.
 */
export async function bootstrapPosthog(
  vendor: CookieConsentVendorConfig,
  analyticsAccepted: boolean,
  user?: AuthUser | null,
): Promise<void> {
  if (!analyticsAccepted || !vendor.enabled || !vendor.id) {
    await shutdownPosthogClient();
    return;
  }

  await bootstrapPosthogClient(vendor, user);
}

export async function disablePosthog(): Promise<void> {
  await shutdownPosthogClient();
}

export function capturePosthogPageview(path?: string): void {
  capturePageview(path);
}

export function capturePosthogEvent(
  event: string,
  properties?: Record<string, unknown>,
): void {
  captureEvent(event, properties);
}
