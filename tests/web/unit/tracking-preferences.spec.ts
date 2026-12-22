import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  readTrackingPreferences,
  resolveTrackingPreferences,
  saveTrackingPreferences,
} from "../../../apps/web/lib/tracking-preferences";
import type { CookieConsentResponse } from "../../../apps/web/lib/cookie-consent.types";

const rejectedConsent: CookieConsentResponse = {
  subjectId: "subject-1234567890",
  hasStoredConsent: true,
  isExpired: false,
  requiresRenewal: false,
  categories: {
    necessary: true,
    analytics: false,
    marketing: false,
    preferences: false,
  },
  policyVersion: "1",
  bannerVersion: "1",
  lastAction: "REJECT_NON_ESSENTIAL",
  expiresAt: null,
  updatedAt: null,
};

describe("preferências de rastreamento", () => {
  beforeEach(() => { window.localStorage.clear(); document.cookie = "orbmetrics_tracking_marketing=;path=/;max-age=0"; });

  it("ativa Meta e PostHog na primeira visita, sem ativar preferências", () => {
    expect(resolveTrackingPreferences(null, null)).toEqual({
      analytics: true,
      marketing: true,
      preferences: false,
    });
  });

  it("respeita a recusa já registrada no servidor sem preferência local", () => {
    expect(resolveTrackingPreferences(rejectedConsent, null)).toEqual({
      analytics: false,
      marketing: false,
      preferences: false,
    });
  });

  it("mantém a escolha local mesmo se a gravação no servidor falhar", () => {
    const local = { analytics: false, marketing: false, preferences: false };
    expect(resolveTrackingPreferences({
      ...rejectedConsent,
      categories: { necessary: true, analytics: true, marketing: true, preferences: false },
    }, local)).toEqual(local);
  });

  it("mantém recusa local quando o registro do servidor expira", () => {
    const local = { analytics: false, marketing: false, preferences: false };
    saveTrackingPreferences(local);
    expect(readTrackingPreferences()).toEqual(local);
    expect(
      resolveTrackingPreferences(
        { ...rejectedConsent, hasStoredConsent: false, isExpired: true },
        readTrackingPreferences(),
      ),
    ).toEqual(local);
  });

  it("ignora preferência local malformada", () => {
    expect(readTrackingPreferences()).toBeNull();
    window.localStorage.setItem("orbmetrics.tracking.preferences", "{broken");
    expect(readTrackingPreferences()).toBeNull();
    window.localStorage.setItem("orbmetrics.tracking.preferences", "null");
    expect(readTrackingPreferences()).toBeNull();
    window.localStorage.setItem("orbmetrics.tracking.preferences", JSON.stringify({ analytics: 1 }));
    expect(readTrackingPreferences()).toBeNull();
  });

  it("mantém a escolha em memória quando o navegador bloqueia o armazenamento", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    expect(() => saveTrackingPreferences({ analytics: false, marketing: false, preferences: false })).not.toThrow();
    setItem.mockRestore();
  });
});


it("sincroniza a recusa com o BFF e permite reativação posterior", () => {
  saveTrackingPreferences({ analytics: true, marketing: false, preferences: false });
  expect(document.cookie).toContain("orbmetrics_tracking_marketing=0");
  saveTrackingPreferences({ analytics: true, marketing: true, preferences: false });
  expect(document.cookie).toContain("orbmetrics_tracking_marketing=1");
});

it("recusa de cookies não quebra a preferência local", () => {
  const cookie = vi.spyOn(document, "cookie", "set").mockImplementation(() => { throw new Error("blocked"); });
  expect(() => saveTrackingPreferences({ analytics: false, marketing: false, preferences: false })).not.toThrow();
  expect(readTrackingPreferences()?.marketing).toBe(false);
  cookie.mockRestore();
});
