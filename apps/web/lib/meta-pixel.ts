import type { MetaBrowserEvent } from "./meta-conversions";
type MetaPixelArguments = unknown[];
type MetaPixelFunction = ((...args: MetaPixelArguments) => void) & {
  callMethod?: (...args: MetaPixelArguments) => void;
  loaded?: boolean;
  push?: MetaPixelFunction;
  queue?: MetaPixelArguments[];
  version?: string;
};

declare global {
  interface Window {
    _fbq?: MetaPixelFunction;
    fbq?: MetaPixelFunction;
  }
}

const META_PIXEL_SCRIPT_ID = "meta-pixel-script";
const META_PIXEL_SCRIPT_SRC = "https://connect.facebook.net/en_US/fbevents.js";

let metaScriptPromise: Promise<void> | null = null;
let initializedPixelId: string | null = null;
let trackingAllowed = false;

/** Impede novos eventos e revoga a permissão do SDK quando o visitante desativa marketing. */
export function setMetaPixelTrackingAllowed(allowed: boolean): void {
  if (trackingAllowed === allowed) return;
  trackingAllowed = allowed;
  if (typeof window === "undefined" || !window.fbq) return;
  window.fbq("consent", allowed ? "grant" : "revoke");
  if (allowed && initializedPixelId) {
    window.fbq("track", "PageView");
  }
}

function ensureMetaPixelQueue(): MetaPixelFunction | null {
  if (typeof window === "undefined") {
    return null;
  }
  if (window.fbq) {
    return window.fbq;
  }

  let fbq: MetaPixelFunction;
  fbq = ((...args: MetaPixelArguments) => {
    if (fbq.callMethod) {
      fbq.callMethod(...args);
      return;
    }
    fbq.queue?.push(args);
  }) as MetaPixelFunction;

  window.fbq = fbq;
  if (!window._fbq) {
    window._fbq = fbq;
  }
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = "2.0";
  fbq.queue = [];

  return fbq;
}

export function loadMetaPixelScript(): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.resolve();
  }

  ensureMetaPixelQueue();
  if (metaScriptPromise) {
    return metaScriptPromise;
  }
  if (document.getElementById(META_PIXEL_SCRIPT_ID)) {
    return Promise.resolve();
  }

  metaScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.id = META_PIXEL_SCRIPT_ID;
    script.async = true;
    script.src = META_PIXEL_SCRIPT_SRC;
    script.onload = () => resolve();
    script.onerror = () => {
      metaScriptPromise = null;
      reject(new Error("Meta Pixel: falha ao carregar fbevents.js"));
    };
    const first = document.getElementsByTagName("script")[0];
    if (first?.parentNode) {
      first.parentNode.insertBefore(script, first);
      return;
    }
    document.head.appendChild(script);
  });
  return metaScriptPromise;
}

export function metaPixelInitAndFirstView(pixelId: string): void {
  if (!trackingAllowed || !window.fbq) return;
  if (initializedPixelId === pixelId) {
    return;
  }
  window.fbq("init", pixelId);
  initializedPixelId = pixelId;
  window.fbq("track", "PageView");
  window.fbq("track", "ViewContent");
}

/** Garante script carregado e pixel inicializado (sem repetir `init`). */
export async function ensureMetaPixelForMarketing(pixelId: string): Promise<void> {
  if (!trackingAllowed || !pixelId) return;
  await loadMetaPixelScript();
  if (!trackingAllowed) return;
  metaPixelInitAndFirstView(pixelId);
}

export function metaPixelPageView(): void {
  if (!trackingAllowed || !initializedPixelId) return;
  window.fbq?.("track", "PageView");
}

export function trackMetaBrowserEvent(event: MetaBrowserEvent): boolean {
  if (!trackingAllowed || !initializedPixelId || !window.fbq) return false;
  if (!["CompleteRegistration", "StartTrial", "ContaConectada"].includes(event.eventName)) return false;
  window.fbq(event.eventName === "ContaConectada" ? "trackCustom" : "track",
    event.eventName, event.customData, { eventID: event.eventId });
  return true;
}

export function metaPixelPricingEvents(payload: {
  plan: string;
  billing: "monthly" | "annual";
  value: number;
  currency: string;
}): void {
  if (!trackingAllowed || !window.fbq) return;
  const contents = [
    {
      id: payload.plan.toLowerCase(),
      quantity: 1,
      item_price: payload.value,
    },
  ];
  window.fbq("track", "AddToCart", {
    content_type: "product",
    content_ids: [payload.plan],
    content_name: payload.plan,
    currency: payload.currency,
    value: payload.value,
    contents,
    num_items: 1,
  });
  window.fbq("track", "InitiateCheckout", {
    content_type: "product",
    content_ids: [payload.plan],
    content_name: payload.plan,
    currency: payload.currency,
    value: payload.value,
    contents,
    num_items: 1,
    billing: payload.billing,
  });
}
