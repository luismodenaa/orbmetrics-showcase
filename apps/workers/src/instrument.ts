import {
  sanitizeObservabilityText,
  startPosthogOtelLogs,
} from "@orbmetrics/core";
import * as Sentry from "@sentry/nestjs";
import { nodeProfilingIntegration } from "@sentry/profiling-node";

startPosthogOtelLogs({ serviceName: "orbmetrics-workers" });

const sentryDsn = process.env.SENTRY_DSN?.trim();

if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    integrations: [nodeProfilingIntegration()],
    enableLogs: true,
    environment: process.env.NODE_ENV?.trim() || "development",
    release: process.env.APP_VERSION?.trim() || undefined,
    tracesSampleRate: readSampleRate("SENTRY_TRACES_SAMPLE_RATE", 0.1),
    profileSessionSampleRate: readSampleRate(
      "SENTRY_PROFILE_SAMPLE_RATE",
      0.05,
    ),
    profileLifecycle: "trace",
    sendDefaultPii: false,
    beforeSend(event) {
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
            if (/authorization|cookie|token|secret|api[_-]?key/i.test(key)) {
              event.request.headers[key] = "[REDACTED]";
            }
          }
        }
      }
      delete event.user;
      return event;
    },
  });
}

function readSampleRate(name: string, fallback: number): number {
  const value = Number.parseFloat(process.env[name]?.trim() ?? "");
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
}
