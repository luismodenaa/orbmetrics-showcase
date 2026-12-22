import type { AuthUser } from "@/store/auth.store";
import type { CookieConsentVendorConfig } from "./cookie-consent.types";
import type { PosthogWebEvent } from "./posthog-events";

type AppSurface = "marketing" | "auth" | "dashboard" | "legal" | "other";

let posthogInitialized = false;
let posthogActive = false;
let lastIdentifiedUserId: string | null = null;
let initialPageviewCaptured = false;
let currentVendor: CookieConsentVendorConfig | null = null;
let recordingActive = false;
let lifecycleVersion = 0;
let posthogInstance: typeof import("posthog-js").default | null = null;

function shouldRecordSession(pathname: string, isUserSession: boolean): boolean {
  return (
    (isUserSession && (pathname === "/dashboard" || pathname.startsWith("/dashboard/"))) ||
    pathname === "/" ||
    pathname.startsWith("/pricing") ||
    pathname.startsWith("/guias") ||
    pathname.startsWith("/por-que-usar") ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/register")
  );
}

function normalizeHost(host: string | null | undefined): string {
  return (host?.trim() || "https://us.i.posthog.com").replace(/\/+$/, "");
}

function tracingHeaderHosts(): string[] {
  if (typeof window === "undefined") return [];

  const hosts = new Set<string>([window.location.host]);
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  if (apiUrl) {
    try {
      hosts.add(new URL(apiUrl).host);
    } catch {
      // Ignora configuração inválida.
    }
  }
  return Array.from(hosts);
}

export function resolveAppSurface(pathname: string): AppSurface {
  if (pathname.startsWith("/dashboard")) return "dashboard";
  if (pathname === "/login" || pathname === "/register") return "auth";
  if (
    pathname.startsWith("/politica") ||
    pathname.startsWith("/termos") ||
    pathname.startsWith("/privacidade")
  ) {
    return "legal";
  }
  if (
    pathname === "/" ||
    pathname.startsWith("/pricing") ||
    pathname.startsWith("/guias")
  ) {
    return "marketing";
  }
  return "other";
}

function referrerDomain(): string | null {
  if (typeof document === "undefined" || !document.referrer) return null;
  try {
    return new URL(document.referrer).hostname;
  } catch {
    return null;
  }
}

function basePageContext(path?: string) {
  const pagePath =
    path ?? `${window.location.pathname}${window.location.search}`;
  return {
    page_path: pagePath,
    page_title: document.title,
    referrer_domain: referrerDomain(),
    section: resolveAppSurface(window.location.pathname),
    is_authenticated: Boolean(lastIdentifiedUserId),
    source: "web" as const,
  };
}

async function getPosthog() {
  if (!posthogActive) return null;
  return posthogInstance;
}

export async function syncPosthogSessionRecording(
  pathname: string,
  isUserSession: boolean,
): Promise<void> {
  const posthog = await getPosthog();
  if (!posthog) return;
  const shouldRecord = shouldRecordSession(pathname, isUserSession);
  if (shouldRecord === recordingActive) return;
  recordingActive = shouldRecord;
  if (shouldRecord) {
    posthog.startSessionRecording();
  } else {
    posthog.stopSessionRecording();
  }
}

export function registerSuperProperties(
  properties: Record<string, unknown>,
): void {
  if (!posthogInitialized || !posthogActive || typeof window === "undefined") {
    return;
  }
  void getPosthog().then((posthog) => {
    posthog?.register(properties);
  });
}

export async function bootstrapPosthogClient(
  vendor: CookieConsentVendorConfig,
  user?: AuthUser | null,
): Promise<void> {
  if (!vendor.enabled || !vendor.id) {
    await shutdownPosthogClient();
    return;
  }

  const version = ++lifecycleVersion;
  currentVendor = vendor;
  const posthog = (await import("posthog-js")).default;
  if (version !== lifecycleVersion) return;
  posthogInstance = posthog;

  if (!posthogInitialized) {
    posthog.init(vendor.id, {
      api_host: normalizeHost(vendor.host),
      ui_host: normalizeHost(vendor.uiHost ?? "https://us.posthog.com"),
      capture_pageview: false,
      autocapture: true,
      disable_session_recording: true,
      mask_all_element_attributes: true,
      mask_personal_data_properties: true,
      session_recording: {
        maskAllInputs: true,
        maskTextSelector: "[data-ph-mask], [data-sensitive]",
        blockSelector: "[data-ph-block]",
      },
      addTracingHeaders: tracingHeaderHosts(),
    });
    posthogInitialized = true;
  } else {
    posthog.opt_in_capturing();
  }

  posthogActive = true;
  await syncPosthogSessionRecording(
    window.location.pathname,
    user?.authPurpose === "user_access",
  );
  registerSuperProperties({
    environment: process.env.NODE_ENV === "production" ? "production" : "development",
    locale: "pt-BR",
    app_surface: resolveAppSurface(window.location.pathname),
  });
  identifyUser(user ?? null);

  if (!initialPageviewCaptured) {
    initialPageviewCaptured = true;
    capturePageview();
  }
}

export async function shutdownPosthogClient(): Promise<void> {
  const version = ++lifecycleVersion;
  if (!posthogInitialized) {
    posthogActive = false;
    lastIdentifiedUserId = null;
    initialPageviewCaptured = false;
    currentVendor = null;
    recordingActive = false;
    posthogInstance = null;
    return;
  }

  const posthog = posthogInstance;
  if (!posthog) return;
  if (version !== lifecycleVersion) return;
  posthog.stopSessionRecording();
  posthog.opt_out_capturing();
  posthog.reset();
  posthogActive = false;
  lastIdentifiedUserId = null;
  initialPageviewCaptured = false;
  currentVendor = null;
  recordingActive = false;
  posthogInstance = null;
}

export async function resetPosthogIdentity(): Promise<void> {
  if (!posthogInitialized || !posthogActive) return;
  const posthog = await getPosthog();
  posthog?.reset();
  lastIdentifiedUserId = null;
}

export function identifyUser(user: AuthUser | null): void {
  if (!posthogInitialized || !posthogActive) return;

  void getPosthog().then((posthog) => {
    if (!posthog) return;

    if (!user) {
      if (lastIdentifiedUserId) {
        posthog.reset();
        lastIdentifiedUserId = null;
      }
      registerSuperProperties({
        is_authenticated: false,
        owner_id: null,
        app_surface: resolveAppSurface(window.location.pathname),
      });
      return;
    }

    const ownerId = user.ownerId ?? user.id;
    posthog.identify(user.id, {
      email: user.email,
      name: user.name,
      is_member: Boolean(user.isMember),
      owner_id: ownerId,
      timezone: user.timezone,
    });
    posthog.group("owner", ownerId, {
      owner_id: ownerId,
      owner_name: user.ownerName ?? (user.ownerId ? undefined : user.name),
    });
    lastIdentifiedUserId = user.id;
    registerSuperProperties({
      is_authenticated: true,
      owner_id: ownerId,
      app_surface: resolveAppSurface(window.location.pathname),
    });
  });
}

export function setMarketplaceGroup(
  accountId: string,
  properties?: Record<string, string | number | boolean | null | undefined>,
): void {
  if (!posthogInitialized || !posthogActive) return;
  void getPosthog().then((posthog) => {
    if (!posthog) return;
    const sanitized: Record<string, string | number | boolean> = {
      marketplace_account_id: accountId,
    };
    if (properties) {
      for (const [key, value] of Object.entries(properties)) {
        if (
          typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "boolean"
        ) {
          sanitized[key] = value;
        }
      }
    }
    posthog.group("marketplace_account", accountId, sanitized);
  });
}

export function captureEvent(
  event: PosthogWebEvent | string,
  properties?: Record<string, unknown>,
): void {
  if (!posthogInitialized || !posthogActive || typeof window === "undefined") {
    return;
  }
  void getPosthog().then((posthog) => {
    posthog?.capture(event, {
      ...basePageContext(),
      ...properties,
    });
  });
}

export function trackDomain(
  domain: string,
  event: PosthogWebEvent | string,
  properties?: Record<string, unknown>,
): void {
  captureEvent(event, {
    domain,
    surface: resolveAppSurface(window.location.pathname),
    ...properties,
  });
}

export function capturePageview(path?: string): void {
  if (!posthogInitialized || !posthogActive || typeof window === "undefined") {
    return;
  }
  void getPosthog().then((posthog) => {
    posthog?.capture("$pageview", {
      $current_url: window.location.href,
      ...basePageContext(path),
    });
  });
}

export function isPosthogActive(): boolean {
  return posthogActive;
}

export function getPosthogVendor(): CookieConsentVendorConfig | null {
  return currentVendor;
}
