import type {
  CookieConsentConfigResponse,
  CookieConsentResponse,
  UpsertCookieConsentBody,
} from "./cookie-consent.types";

async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

export async function fetchCookieConsentConfig(): Promise<CookieConsentConfigResponse> {
  const res = await fetch("/api/privacy/cookies/config", { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`cookie config ${res.status}`);
  }
  return parseJson<CookieConsentConfigResponse>(res);
}

export async function fetchCookieConsent(subjectId: string): Promise<CookieConsentResponse> {
  const qs = new URLSearchParams({ subjectId });
  const res = await fetch(`/api/privacy/cookies/consent?${qs.toString()}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`cookie consent get ${res.status}`);
  }
  return parseJson<CookieConsentResponse>(res);
}

export async function saveCookieConsent(body: UpsertCookieConsentBody): Promise<CookieConsentResponse> {
  const res = await fetch("/api/privacy/cookies/consent", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    const err = await res.text().catch(() => "");
    throw new Error(err || `cookie consent put ${res.status}`);
  }
  return parseJson<CookieConsentResponse>(res);
}
