import {
  ensureMetaPixelForMarketing,
  trackMetaBrowserEvent,
} from "./meta-pixel";

export type MetaBrowserEvent = {
  eventId: string;
  eventName: "CompleteRegistration" | "StartTrial" | "ContaConectada";
  customData: Record<string, string | number>;
};

let pending: Promise<void> | null = null;
const sent = new Set<string>();

/** Events come from authenticated, committed backend state, never OAuth query strings. */
export function flushMetaConversions(pixelId: string): Promise<void> {
  if (pending) return pending;
  pending = flush(pixelId)
    .catch(() => undefined)
    .finally(() => {
      pending = null;
    });
  return pending;
}

async function flush(pixelId: string): Promise<void> {
  const response = await fetch("/api/auth/meta-conversions", {
    cache: "no-store",
    signal: AbortSignal.timeout(1500),
  });
  if (!response.ok) return;
  const events: MetaBrowserEvent[] = await response.json();
  if (!events.length) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      ensureMetaPixelForMarketing(pixelId),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Meta SDK timeout")), 1500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  const acknowledged: string[] = [];
  for (const event of events) {
    if (sent.has(event.eventId) || trackMetaBrowserEvent(event)) {
      sent.add(event.eventId);
      acknowledged.push(event.eventId);
    }
  }
  if (acknowledged.length)
    await fetch("/api/auth/meta-conversions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventIds: acknowledged }),
      keepalive: true,
      signal: AbortSignal.timeout(500),
    });
}
