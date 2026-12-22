"use client";

import { flushMetaConversions } from "@/lib/meta-conversions";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CookieConsentContextProvider,
  OPEN_COOKIE_PREFERENCES_EVENT,
  type PricingNavigationPayload,
} from "./cookie-consent-context";
import { CookieConsentBanner } from "./cookie-consent-banner";
import { CookieConsentRouteTracker } from "./cookie-consent-route-tracker";
import {
  fetchCookieConsent,
  fetchCookieConsentConfig,
  saveCookieConsent,
} from "@/lib/cookie-consent-api";
import { getOrCreateCookieConsentSubjectId } from "@/lib/cookie-consent-subject";
import { useAuthStore } from "@/store/auth.store";
import type {
  CookieConsentCategories,
  CookieConsentConfigResponse,
  CookieConsentResponse,
  UpsertCookieConsentPayload,
} from "@/lib/cookie-consent.types";
import { bootstrapGoogleTagManagerVendor, bootstrapPosthog, capturePosthogEvent, disablePosthog } from "@/lib/analytics-vendors";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";
import {
  ensureMetaPixelForMarketing,
  metaPixelPricingEvents,
  setMetaPixelTrackingAllowed,
} from "@/lib/meta-pixel";
import {
  readTrackingPreferences,
  resolveTrackingPreferences,
  saveTrackingPreferences,
  type OptionalTrackingPreferences,
} from "@/lib/tracking-preferences";
import {
  normalizeBillingPlan,
  normalizeBillingInterval,
  persistSelectedBillingInterval,
  persistSelectedPlan,
  registrationHref,
} from "@/lib/billing-attribution";

type ToggleKey = "analytics" | "marketing" | "preferences";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function CookieConsentProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<CookieConsentConfigResponse | null>(null);
  const [consent, setConsent] = useState<CookieConsentResponse | null>(null);
  const [localPreferences, setLocalPreferences] = useState<OptionalTrackingPreferences | null>(null);
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  const [draft, setDraft] = useState<Pick<CookieConsentCategories, ToggleKey>>({
    analytics: true,
    marketing: true,
    preferences: false,
  });
  const [saving, setSaving] = useState(false);
  const metaInitRef = useRef(false);
  const user = useAuthStore((state) => state.user);
  const trackingPreferences = useMemo(
    () => resolveTrackingPreferences(consent, localPreferences),
    [consent, localPreferences],
  );

  const marketingTrackingAllowed = Boolean(
    ready &&
      trackingPreferences.marketing &&
      config?.vendors.metaPixel.enabled &&
      config.vendors.metaPixel.id,
  );
  const analyticsTrackingAllowed = Boolean(
    ready &&
      trackingPreferences.analytics &&
      config?.vendors.posthog.enabled &&
      config.vendors.posthog.id,
  );
  const googleAnalyticsAllowed = Boolean(
    ready &&
      trackingPreferences.analytics &&
      consent?.hasStoredConsent &&
      consent.lastAction !== "AUTO_DEFAULT" &&
      consent.categories.analytics &&
      config?.vendors.googleTagManager.enabled &&
      config.vendors.googleTagManager.id,
  );

  const load = useCallback(async () => {
    setReady(false);
    try {
      const subjectId = getOrCreateCookieConsentSubjectId();
      const savedPreferences = readTrackingPreferences();
      if (savedPreferences) saveTrackingPreferences(savedPreferences);
      const [cfg, cns] = await Promise.all([
        fetchCookieConsentConfig(),
        fetchCookieConsent(subjectId),
      ]);
      const resolvedPreferences = resolveTrackingPreferences(cns, savedPreferences);
      if (!savedPreferences && cns.hasStoredConsent) {
        saveTrackingPreferences(resolvedPreferences);
      }
      setConfig(cfg);
      setConsent(cns);
      setLocalPreferences(resolvedPreferences);
      setDraft(resolvedPreferences);
      setNoticeOpen(cns.lastAction === "AUTO_DEFAULT" || (!cns.hasStoredConsent && !savedPreferences));
    } catch (e) {
      console.error(e);
      toast.error("Não foi possível carregar as preferências de cookies.");
      setConfig(null);
      setConsent(null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    function onOpen() {
      setNoticeOpen(false);
      setManagerOpen(true);
    }
    window.addEventListener(OPEN_COOKIE_PREFERENCES_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_COOKIE_PREFERENCES_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (managerOpen && ready) {
      setDraft(trackingPreferences);
    }
  }, [managerOpen, ready, trackingPreferences]);

  useEffect(() => {
    if (!ready || !config) return;
    setMetaPixelTrackingAllowed(marketingTrackingAllowed);
    if (!marketingTrackingAllowed) {
      metaInitRef.current = false;
      return;
    }
    if (metaInitRef.current) return;
    metaInitRef.current = true;
    void ensureMetaPixelForMarketing(config.vendors.metaPixel.id ?? "").catch((err) => {
      console.error(err);
      metaInitRef.current = false;
    });
  }, [ready, config, marketingTrackingAllowed]);

  useEffect(() => {
    if (!ready || !config) return;
    bootstrapGoogleTagManagerVendor(
      config.vendors.googleTagManager,
      googleAnalyticsAllowed,
    );
    void bootstrapPosthog(
      config.vendors.posthog,
      analyticsTrackingAllowed,
      user,
    ).catch((err) => console.error(err));
  }, [ready, config, user, analyticsTrackingAllowed, googleAnalyticsAllowed]);

  const restrictTracking = useCallback((next: OptionalTrackingPreferences) => {
    const restricted = {
      analytics: trackingPreferences.analytics && next.analytics,
      marketing: trackingPreferences.marketing && next.marketing,
      preferences: trackingPreferences.preferences && next.preferences,
    };
    if (!restricted.marketing) setMetaPixelTrackingAllowed(false);
    if (!restricted.analytics) void disablePosthog();
    saveTrackingPreferences(restricted);
    setLocalPreferences(restricted);
  }, [trackingPreferences]);

  const persist = useCallback(
    async (body: UpsertCookieConsentPayload) => {
      if (!config) throw new Error("config ausente");
      const subjectId = getOrCreateCookieConsentSubjectId();
      const pagePath =
        typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : "/";
      const next = await saveCookieConsent({
        ...body,
        subjectId,
        policyVersion: config.policyVersion,
        bannerVersion: config.bannerVersion,
        pagePath: pagePath.slice(0, 2048),
      });
      const savedPreferences = {
        analytics: next.categories.analytics,
        marketing: next.categories.marketing,
        preferences: next.categories.preferences,
      };
      saveTrackingPreferences(savedPreferences);
      setLocalPreferences(savedPreferences);
      setConsent(next);
      setDraft(savedPreferences);
      if (next.categories.analytics) {
        capturePosthogEvent(POSTHOG_WEB_EVENTS.cookieConsentUpdated, {
          action: body.action,
          analytics: next.categories.analytics,
          marketing: next.categories.marketing,
          preferences: next.categories.preferences,
        });
      }
      return next;
    },
    [config],
  );

  const onAcceptAll = useCallback(async () => {
    if (!config) return;
    setSaving(true);
    try {
      await persist({ action: "ACCEPT_ALL" });
      setNoticeOpen(false);
      setManagerOpen(false);
    } catch (e) {
      console.error(e);
      toast.error("Não foi possível salvar. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }, [config, persist]);

  const onSaveCustom = useCallback(async () => {
    if (!config) return;
    setSaving(true);
    restrictTracking(draft);
    try {
      await persist({
        action: "SAVE_CUSTOM",
        categories: {
          analytics: draft.analytics,
          marketing: draft.marketing,
          preferences: draft.preferences,
        },
      });
      setNoticeOpen(false);
      setManagerOpen(false);
      toast.success("Preferências de cookies atualizadas.");
    } catch (e) {
      console.error(e);
      toast.error("Não foi possível salvar. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }, [config, draft, persist, restrictTracking]);

  const openCookiePreferences = useCallback(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(OPEN_COOKIE_PREFERENCES_EVENT));
    }
  }, []);

  const navigatePricingWithMarketing = useCallback(
    async (payload: PricingNavigationPayload) => {
      const selectedPlan = normalizeBillingPlan(payload.plan) ?? "PRO";
      const selectedBillingInterval =
        normalizeBillingInterval(payload.billing) ?? "MONTHLY";
      persistSelectedPlan(selectedPlan);
      persistSelectedBillingInterval(selectedBillingInterval);
      const targetHref = registrationHref(
        payload.href,
        selectedPlan,
        selectedBillingInterval,
      );
      if (analyticsTrackingAllowed) {
        capturePosthogEvent(POSTHOG_WEB_EVENTS.pricingCheckoutStarted, {
          plan: payload.plan,
          billing: payload.billing,
          value_brl: payload.valueBrl,
        });
      }
      const pixelId = config?.vendors.metaPixel.id;
      const allow = marketingTrackingAllowed && Boolean(pixelId);
      if (!allow) {
        router.push(targetHref);
        return;
      }
      try {
        await ensureMetaPixelForMarketing(pixelId!);
        metaPixelPricingEvents({
          plan: payload.plan,
          billing: payload.billing,
          value: payload.valueBrl,
          currency: "BRL",
        });
      } catch (e) {
        console.error(e);
      }
      await sleep(300);
      router.push(targetHref);
    },
    [analyticsTrackingAllowed, marketingTrackingAllowed, config, router],
  );

  const showBanner = ready && Boolean(config) && (noticeOpen || managerOpen);

  const value = useMemo(
    () => ({
      ready,
      consent,
      config,
      marketingTrackingAllowed,
      openCookiePreferences,
      navigatePricingWithMarketing,
    }),
    [
      ready,
      consent,
      config,
      marketingTrackingAllowed,
      openCookiePreferences,
      navigatePricingWithMarketing,
    ],
  );

  useEffect(() => {
    if (!ready || !user || !marketingTrackingAllowed || !config?.vendors.metaPixel.id) return;
    void flushMetaConversions(config.vendors.metaPixel.id);
  }, [ready, user, marketingTrackingAllowed, config]);

  return (
    <CookieConsentContextProvider value={value}>
      {children}
      <CookieConsentRouteTracker
        ready={ready}
        analyticsTrackingAllowed={analyticsTrackingAllowed}
        isUserSession={user?.authPurpose === "user_access"}
        googleAnalyticsAllowed={googleAnalyticsAllowed}
        marketingTrackingAllowed={marketingTrackingAllowed}
      />
      <CookieConsentBanner
        visible={showBanner}
        preferencesOpen={managerOpen}
        draft={draft}
        onDraftChange={(key, v) => setDraft((d) => ({ ...d, [key]: v }))}
        config={config}
        saving={saving}
        onAcceptAll={onAcceptAll}
        onSaveCustom={onSaveCustom}
        onClose={() => {
          setManagerOpen(false);
        }}
      />
    </CookieConsentContextProvider>
  );
}
