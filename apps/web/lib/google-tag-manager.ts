declare global {
  interface Window {
    dataLayer?: Record<string, unknown>[];
  }
}

const GTM_SCRIPT_ID = "google-tag-manager-script";

let initializedContainerId: string | null = null;
let initialPageviewCaptured = false;

type GtmEventPayload = Record<string, unknown> & {
  event: string;
  event_id: string;
};

function ensureDataLayer(): Record<string, unknown>[] {
  if (typeof window === "undefined") {
    return [];
  }
  window.dataLayer = window.dataLayer ?? [];
  return window.dataLayer;
}

function createEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function injectGtmScript(containerId: string): void {
  if (typeof document === "undefined") return;
  if (document.getElementById(GTM_SCRIPT_ID)) return;

  const script = document.createElement("script");
  script.id = GTM_SCRIPT_ID;
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(containerId)}`;
  const first = document.head.firstChild;
  if (first) {
    document.head.insertBefore(script, first);
    return;
  }
  document.head.appendChild(script);
}

export function googleTagManagerTrackEvent(
  event: string,
  data?: Record<string, unknown>,
): void {
  if (typeof window === "undefined" || !initializedContainerId) return;

  const payload: GtmEventPayload = {
    event,
    event_id: createEventId(),
    ...data,
  };

  ensureDataLayer().push(payload);
}

export function bootstrapGoogleTagManager(containerId: string): void {
  if (typeof window === "undefined" || !containerId.trim()) return;
  if (initializedContainerId === containerId) {
    if (!initialPageviewCaptured) {
      initialPageviewCaptured = true;
      googleTagManagerPageView();
    }
    return;
  }

  const dataLayer = ensureDataLayer();
  dataLayer.push({
    "gtm.start": new Date().getTime(),
    event: "gtm.js",
  });
  injectGtmScript(containerId);
  initializedContainerId = containerId;

  if (!initialPageviewCaptured) {
    initialPageviewCaptured = true;
    googleTagManagerPageView();
  }

}

export function disableGoogleTagManager(): void {
  if (typeof document !== "undefined") {
    document.getElementById(GTM_SCRIPT_ID)?.remove();
  }
  initializedContainerId = null;
  initialPageviewCaptured = false;
}

export function googleTagManagerPageView(path?: string): void {
  if (typeof window === "undefined" || !initializedContainerId) return;

  const pagePath = path ?? `${window.location.pathname}${window.location.search}`;
  ensureDataLayer().push({
    event: "page_view",
    page_path: pagePath,
    page_location: window.location.href,
    page_title: document.title,
  });
}
