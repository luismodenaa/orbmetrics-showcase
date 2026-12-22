import type { Event, EventHint } from "@sentry/core";
import { sanitizeObservabilityText } from "@orbmetrics/core";
import { isCorsOriginDeniedError } from "./cors-origin-denied.error";

/** Applies the API's Sentry event privacy rules without initializing the SDK. */
export function sanitizeSentryEvent<T extends Event>(
  event: T,
  hint: EventHint,
): T | null {
  if (isCorsOriginDeniedError(hint.originalException)) {
    return null;
  }
  if (event.message) {
    event.message = sanitizeObservabilityText(event.message);
  }
  for (const value of event.exception?.values ?? []) {
    if (value.value) {
      value.value = sanitizeObservabilityText(value.value, 2_000);
    }
  }
  if (event.request?.url) {
    event.request.url = sanitizeObservabilityText(event.request.url);
  }
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    if (event.request.headers) {
      for (const key of Object.keys(event.request.headers)) {
        if (
          /^x-orb-meta-registration$/i.test(key) ||
          /authorization|cookie|token|secret|api[_-]?key/i.test(key)
        ) {
          event.request.headers[key] = "[REDACTED]";
        }
      }
    }
  }
  delete event.user;
  return event;
}
