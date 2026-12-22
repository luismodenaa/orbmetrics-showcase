export const COOKIE_CONSENT_SUBJECT_KEY = "orbmetrics_cookie_subject";

const COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 400;

function parseDocumentCookie(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (!k) continue;
    out[k] = decodeURIComponent(rest.join("="));
  }
  return out;
}

function persistSubjectCookie(subjectId: string): void {
  if (typeof document === "undefined") return;
  const secure = process.env.NODE_ENV === "production" ? ";Secure" : "";
  document.cookie = `${COOKIE_CONSENT_SUBJECT_KEY}=${encodeURIComponent(subjectId)};path=/;max-age=${COOKIE_MAX_AGE_SEC};SameSite=Lax${secure}`;
}

/** Lê o subject persistido (localStorage tem prioridade sobre o cookie). */
export function readCookieConsentSubjectId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const fromLs = window.localStorage.getItem(COOKIE_CONSENT_SUBJECT_KEY)?.trim();
    if (fromLs && fromLs.length >= 16) return fromLs;
  } catch {
    /* ignore */
  }
  const fromCookie = parseDocumentCookie(document.cookie)[COOKIE_CONSENT_SUBJECT_KEY]?.trim();
  if (fromCookie && fromCookie.length >= 16) return fromCookie;
  return null;
}

/** Garante um UUID v4 persistido em localStorage e cookie. */
export function getOrCreateCookieConsentSubjectId(): string {
  if (typeof window === "undefined") return "";
  const existing = readCookieConsentSubjectId();
  if (existing) {
    try {
      window.localStorage.setItem(COOKIE_CONSENT_SUBJECT_KEY, existing);
    } catch {
      /* ignore */
    }
    persistSubjectCookie(existing);
    return existing;
  }
  const id = crypto.randomUUID();
  try {
    window.localStorage.setItem(COOKIE_CONSENT_SUBJECT_KEY, id);
  } catch {
    /* ignore */
  }
  persistSubjectCookie(id);
  return id;
}
