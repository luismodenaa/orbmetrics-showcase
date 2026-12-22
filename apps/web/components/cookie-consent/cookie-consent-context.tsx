"use client";

import { createContext, useContext } from "react";
import type {
  CookieConsentConfigResponse,
  CookieConsentResponse,
} from "@/lib/cookie-consent.types";

export const OPEN_COOKIE_PREFERENCES_EVENT = "orbmetrics:open-cookie-preferences";

export interface PricingNavigationPayload {
  href: string;
  plan: string;
  billing: "monthly" | "annual";
  valueBrl: number;
}

export interface CookieConsentContextValue {
  ready: boolean;
  consent: CookieConsentResponse | null;
  config: CookieConsentConfigResponse | null;
  /** Preferência efetiva de marketing + vendor Meta ativo no servidor. */
  marketingTrackingAllowed: boolean;
  openCookiePreferences: () => void;
  navigatePricingWithMarketing: (payload: PricingNavigationPayload) => void | Promise<void>;
}

const CookieConsentContext = createContext<CookieConsentContextValue | null>(null);

export function useCookieConsent(): CookieConsentContextValue {
  const ctx = useContext(CookieConsentContext);
  if (!ctx) {
    throw new Error("useCookieConsent deve ser usado dentro de CookieConsentProvider");
  }
  return ctx;
}

export function CookieConsentContextProvider({
  value,
  children,
}: {
  value: CookieConsentContextValue;
  children: React.ReactNode;
}) {
  return (
    <CookieConsentContext.Provider value={value}>{children}</CookieConsentContext.Provider>
  );
}
