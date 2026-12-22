import { startPosthogOtelLogs } from "@orbmetrics/core";
import * as Sentry from "@sentry/nestjs";
import { nodeProfilingIntegration } from "@sentry/profiling-node";
import { sanitizeSentryEvent } from "./common/sentry-event-sanitizer";

startPosthogOtelLogs({ serviceName: "orbmetrics-api" });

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
    beforeSend: sanitizeSentryEvent,
    beforeSendTransaction: sanitizeSentryEvent,
  });
}

function readSampleRate(name: string, fallback: number): number {
  const value = Number.parseFloat(process.env[name]?.trim() ?? "");
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : fallback;
}
