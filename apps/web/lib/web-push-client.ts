"use client";

const INSTALLATION_ID_KEY = "orbmetrics:pwa-installation-id";
const HEARTBEAT_STATE_KEY = "orbmetrics:pwa-heartbeat-state";
const CONSENT_KEY_PREFIX = "orbmetrics:web-push-consent";
const HEARTBEAT_TTL_MS = 6 * 60 * 60 * 1000;
const CONFIG_CACHE_TTL_MS = 5 * 60 * 1000;

let configCache: { value: PublicConfig; expiresAt: number } | null = null;

export type PushClientState =
  | "loading"
  | "unsupported"
  | "server-disabled"
  | "ios-install-required"
  | "default"
  | "denied"
  | "active"
  | "inactive"
  | "error";

export type PushClientSnapshot = {
  state: PushClientState;
  standalone: boolean;
  platform: "IOS" | "ANDROID" | "DESKTOP" | "UNKNOWN";
  permission: NotificationPermission | "unsupported";
  activeSubscription: boolean;
};

type PublicConfig = {
  enabled: boolean;
  publicKey: string | null;
  keyId: string | null;
};

type InstallationPayload = {
  installationId: string;
  displayMode: "BROWSER" | "STANDALONE" | "FULLSCREEN" | "MINIMAL_UI";
  platform: "IOS" | "ANDROID" | "DESKTOP" | "UNKNOWN";
  pushPermission: "DEFAULT" | "GRANTED" | "DENIED" | "UNSUPPORTED";
};

export async function reconcileWebPush(userId: string, options?: {
  forceHeartbeat?: boolean;
}): Promise<PushClientSnapshot> {
  if (!canIdentifyInstallation()) return unsupportedSnapshot();

  const installation = buildInstallationPayload();
  const standalone = isStandalone(installation);
  if (installation.platform === "IOS" && !standalone) {
    await recordInstallation(
      userId,
      installation,
      options?.forceHeartbeat ?? false,
    );
    return snapshot("ios-install-required", installation, false);
  }
  if (!isPushSupported()) return unsupportedSnapshot();
  const config = await getPublicConfig();

  if (!config.enabled || !config.publicKey) {
    await recordInstallation(
      userId,
      installation,
      options?.forceHeartbeat ?? false,
    );
    return snapshot("server-disabled", installation, false);
  }
  if (Notification.permission === "denied") {
    writeConsent(userId, "disabled");
    await revokeServerSubscription(installation.installationId);
    await recordInstallation(
      userId,
      installation,
      options?.forceHeartbeat ?? false,
    );
    return snapshot("denied", installation, false);
  }
  if (Notification.permission === "default") {
    await recordInstallation(
      userId,
      installation,
      options?.forceHeartbeat ?? false,
    );
    return snapshot("default", installation, false);
  }

  const registration = await registerPushServiceWorker();
  let subscription = await registration.pushManager.getSubscription();
  if (readConsent(userId) !== "enabled") {
    await subscription?.unsubscribe().catch(() => false);
    await revokeServerSubscription(installation.installationId);
    await recordInstallation(
      userId,
      installation,
      options?.forceHeartbeat ?? false,
    );
    return snapshot("inactive", installation, false);
  }
  if (
    subscription &&
    !subscriptionUsesApplicationServerKey(subscription, config.publicKey)
  ) {
    await subscription.unsubscribe();
    subscription = null;
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(config.publicKey),
    });
  }
  await persistSubscription(installation, subscription);
  writeHeartbeatState(userId, installation);
  return snapshot("active", installation, true);
}

export async function enableWebPush(userId: string): Promise<PushClientSnapshot> {
  if (!canIdentifyInstallation()) return unsupportedSnapshot();
  const installation = buildInstallationPayload();
  if (installation.platform === "IOS" && !isStandalone(installation)) {
    return snapshot("ios-install-required", installation, false);
  }
  if (!isPushSupported()) return unsupportedSnapshot();
  const permission = await Notification.requestPermission();
  writeConsent(userId, permission === "granted" ? "enabled" : "disabled");
  return reconcileWebPush(userId, { forceHeartbeat: true });
}

export function shouldOfferWebPushOnboarding(
  userId: string,
  current: PushClientSnapshot,
): boolean {
  return (
    current.standalone &&
    readConsent(userId) === null &&
    (current.state === "default" || current.state === "inactive")
  );
}

export function dismissWebPushOnboarding(userId: string): void {
  writeConsent(userId, "disabled");
}

export async function disableWebPush(userId: string): Promise<PushClientSnapshot> {
  if (!isPushSupported()) return unsupportedSnapshot();
  const installationId = getInstallationId();
  writeConsent(userId, "disabled");
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  await subscription?.unsubscribe().catch(() => false);
  await revokeServerSubscription(installationId);
  return snapshot("inactive", buildInstallationPayload(), false);
}

/**
 * Registra o Service Worker do push. Falhas, inclusive a ausência da API (Safari iOS em
 * alguns contextos), chegam como rejeição para que os chamadores tratem como recurso opcional.
 */
export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (typeof navigator === "undefined" || !navigator.serviceWorker) {
    throw new Error("Service Worker indisponível neste navegador");
  }
  return navigator.serviceWorker.register("/push-service-worker.js", {
    scope: "/",
    updateViaCache: "none",
  });
}

export async function unsubscribeBrowserPushLocally(): Promise<void> {
  if (!isPushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  await subscription?.unsubscribe();
}

async function recordInstallation(
  userId: string,
  payload: InstallationPayload,
  force: boolean,
): Promise<void> {
  const signature = JSON.stringify({
    userId,
    displayMode: payload.displayMode,
    platform: payload.platform,
    pushPermission: payload.pushPermission,
  });
  const previous = readHeartbeatState();
  if (
    !force &&
    previous?.signature === signature &&
    Date.now() - previous.recordedAt < HEARTBEAT_TTL_MS
  ) {
    return;
  }
  const response = await fetch("/api/web-push/installation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(
      await readError(response, "Não foi possível registrar esta instalação"),
    );
  }
  writeHeartbeatState(userId, payload);
}

async function persistSubscription(
  installation: InstallationPayload,
  subscription: PushSubscription,
): Promise<void> {
  const serialized = subscription.toJSON();
  if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys?.auth) {
    throw new Error("O navegador retornou uma assinatura de push incompleta");
  }
  const response = await fetch("/api/web-push/subscription", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...installation,
      endpoint: serialized.endpoint,
      expirationTime: serialized.expirationTime ?? null,
      keys: serialized.keys,
    }),
  });
  if (!response.ok) {
    throw new Error(await readError(response, "Não foi possível ativar o push"));
  }
}

async function revokeServerSubscription(installationId: string): Promise<void> {
  await fetch("/api/web-push/subscription", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ installationId }),
  }).catch(() => undefined);
}

function buildInstallationPayload(): InstallationPayload {
  return {
    installationId: getInstallationId(),
    displayMode: detectDisplayMode(),
    platform: detectPlatform(),
    pushPermission: !("Notification" in window)
      ? "UNSUPPORTED"
      : (Notification.permission.toUpperCase() as
          | "DEFAULT"
          | "GRANTED"
          | "DENIED"),
  };
}

function getInstallationId(): string {
  const existing = localStorage.getItem(INSTALLATION_ID_KEY)?.trim();
  if (existing) return existing;
  const created = crypto.randomUUID();
  localStorage.setItem(INSTALLATION_ID_KEY, created);
  return created;
}

function detectDisplayMode(): InstallationPayload["displayMode"] {
  if (window.matchMedia("(display-mode: fullscreen)").matches) return "FULLSCREEN";
  const safariStandalone =
    "standalone" in navigator &&
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (
    safariStandalone ||
    window.matchMedia("(display-mode: standalone)").matches
  ) {
    return "STANDALONE";
  }
  if (window.matchMedia("(display-mode: minimal-ui)").matches) return "MINIMAL_UI";
  return "BROWSER";
}

function detectPlatform(): InstallationPayload["platform"] {
  const ua = navigator.userAgent;
  const isAppleMobile =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isAppleMobile) return "IOS";
  if (/Android/i.test(ua)) return "ANDROID";
  if (/Windows|Macintosh|Linux/i.test(ua)) return "DESKTOP";
  return "UNKNOWN";
}

function isPushSupported(): boolean {
  return (
    canIdentifyInstallation() &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window &&
    "crypto" in window
  );
}

function canIdentifyInstallation(): boolean {
  return (
    typeof window !== "undefined" &&
    "crypto" in window &&
    typeof crypto.randomUUID === "function"
  );
}

function isStandalone(payload: InstallationPayload): boolean {
  return payload.displayMode === "STANDALONE" || payload.displayMode === "FULLSCREEN";
}

function snapshot(
  state: PushClientState,
  payload: InstallationPayload,
  activeSubscription: boolean,
): PushClientSnapshot {
  return {
    state,
    standalone: isStandalone(payload),
    platform: payload.platform,
    permission:
      "Notification" in window ? Notification.permission : "unsupported",
    activeSubscription,
  };
}

function unsupportedSnapshot(): PushClientSnapshot {
  return {
    state: "unsupported",
    standalone: false,
    platform: "UNKNOWN",
    permission: "unsupported",
    activeSubscription: false,
  };
}

function readHeartbeatState(): {
  signature: string;
  recordedAt: number;
} | null {
  try {
    const value = localStorage.getItem(HEARTBEAT_STATE_KEY);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function writeHeartbeatState(
  userId: string,
  payload: InstallationPayload,
): void {
  const signature = JSON.stringify({
    userId,
    displayMode: payload.displayMode,
    platform: payload.platform,
    pushPermission: payload.pushPermission,
  });
  localStorage.setItem(
    HEARTBEAT_STATE_KEY,
    JSON.stringify({ signature, recordedAt: Date.now() }),
  );
}

function consentKey(userId: string): string {
  return `${CONSENT_KEY_PREFIX}:${userId}`;
}

function readConsent(userId: string): "enabled" | "disabled" | null {
  const value = localStorage.getItem(consentKey(userId));
  return value === "enabled" || value === "disabled" ? value : null;
}

function writeConsent(userId: string, value: "enabled" | "disabled"): void {
  localStorage.setItem(consentKey(userId), value);
}

function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

function subscriptionUsesApplicationServerKey(
  subscription: PushSubscription,
  expectedPublicKey: string,
): boolean {
  const actual = subscription.options.applicationServerKey;
  if (!actual) return false;
  const actualBytes = new Uint8Array(actual);
  const expectedBytes = urlBase64ToUint8Array(expectedPublicKey);
  if (actualBytes.length !== expectedBytes.length) return false;
  return actualBytes.every((byte, index) => byte === expectedBytes[index]);
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(await readError(response, "Falha ao consultar Web Push"));
  }
  return response.json() as Promise<T>;
}

async function getPublicConfig(): Promise<PublicConfig> {
  if (configCache && configCache.expiresAt > Date.now()) {
    return configCache.value;
  }
  const value = await fetchJson<PublicConfig>("/api/web-push/config");
  configCache = {
    value,
    expiresAt: Date.now() + CONFIG_CACHE_TTL_MS,
  };
  return value;
}

async function readError(response: Response, fallback: string): Promise<string> {
  const data = await response.json().catch(() => null);
  const message = data?.message ?? data?.error;
  return Array.isArray(message) ? (message[0] ?? fallback) : (message ?? fallback);
}
