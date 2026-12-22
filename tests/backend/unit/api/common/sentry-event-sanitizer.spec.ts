import * as assert from "node:assert/strict";
import { afterEach, it, mock } from "node:test";
import Sentry = require("@sentry/nestjs");
import type { Event, EventHint } from "@sentry/core";
import { CorsOriginDeniedError } from "@orbmetrics/api/common/cors-origin-denied.error";
import { sanitizeSentryEvent } from "@orbmetrics/api/common/sentry-event-sanitizer";
import { signMetaRegistrationContext } from "@orbmetrics/core/meta-conversions/meta-registration-context";

const syntheticSecret = "synthetic-sentry-test-secret-with-32-bytes";

afterEach(() => {
  delete process.env.META_ATTRIBUTION_CONTEXT_SECRET;
});

it("connects the sanitizer to the actual API beforeSend without starting telemetry", async () => {
  const environment = { ...process.env };
  let options: Parameters<typeof Sentry.init>[0];
  const init = mock.method(Sentry, "init", (value: Parameters<typeof Sentry.init>[0]) => {
    options = value;
    return undefined;
  });
  try {
    process.env.POSTHOG_ENABLED = "false";
    process.env.POSTHOG_LOGS_ENABLED = "false";
    process.env.SENTRY_DSN = "https://synthetic@example.invalid/1";
    await import("@orbmetrics/api/instrument");
    assert.equal(init.mock.callCount(), 1);
    assert.equal(options?.beforeSend, sanitizeSentryEvent);
    assert.equal(options?.beforeSendTransaction, sanitizeSentryEvent);
    assert.equal(options?.sendDefaultPii, false);
  } finally {
    init.mock.restore();
    process.env = environment;
  }
});

it("removes the signed registration proof and its encoded IP and user agent", () => {
  process.env.META_ATTRIBUTION_CONTEXT_SECRET = syntheticSecret;
  const proof = signMetaRegistrationContext(
    "email-verify",
    { code: "synthetic-code", sessionBinding: "synthetic-binding" },
    { clientIpAddress: "8.8.8.8", clientUserAgent: "SyntheticAgent/1.0" },
  );
  assert.ok(proof);
  const original: Event = {
    request: {
      headers: {
        "X-Orb-Meta-Registration": proof,
        Accept: "application/json",
      },
    },
  };

  const result = sanitizeSentryEvent(original, {});
  assert.ok(result);
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes(proof), false);
  assert.equal(serialized.includes("8.8.8.8"), false);
  assert.equal(serialized.includes("SyntheticAgent/1.0"), false);
  assert.equal(
    (result.request?.headers as Record<string, string>)[
      "X-Orb-Meta-Registration"
    ],
    "[REDACTED]",
  );
});

it("redacts existing secret headers and removes request cookies, body, and user", () => {
  const event: Event = {
    request: {
      cookies: { session: "synthetic-cookie" },
      data: { email: "synthetic@example.test" },
      headers: {
        Authorization: "Bearer synthetic-auth",
        Cookie: "synthetic-cookie",
        "x-access-token": "synthetic-token",
        "x-client-secret": "synthetic-secret",
        "x-api-key": "synthetic-api-key",
        Accept: "application/json",
      },
    },
    user: { id: "synthetic-user" },
  };
  const result = sanitizeSentryEvent(event, {});
  assert.ok(result?.request);
  assert.equal(result.request.cookies, undefined);
  assert.equal(result.request.data, undefined);
  assert.equal(result.user, undefined);
  assert.deepEqual(result.request.headers, {
    Authorization: "[REDACTED]",
    Cookie: "[REDACTED]",
    "x-access-token": "[REDACTED]",
    "x-client-secret": "[REDACTED]",
    "x-api-key": "[REDACTED]",
    Accept: "application/json",
  });
});

it("preserves message, exception, and URL sanitization", () => {
  const event: Event = {
    message: "failed for synthetic@example.test at 8.8.8.8",
    exception: { values: [{ value: "token=synthetic-token" }] },
    request: { url: "https://example.test/path?token=synthetic-token" },
  };
  const result = sanitizeSentryEvent(event, {});
  assert.equal(
    result?.message,
    "failed for [REDACTED_EMAIL] at [REDACTED_IP]",
  );
  assert.equal(result?.exception?.values?.[0]?.value, "token=[REDACTED]");
  assert.equal(
    result?.request?.url,
    "https://example.test/path?token=[REDACTED]",
  );
});

it("handles omitted request fields and suppresses only the typed CORS error", () => {
  assert.deepEqual(sanitizeSentryEvent({ message: "safe" }, {}), {
    message: "safe",
  });
  const hint: EventHint = { originalException: new CorsOriginDeniedError() };
  assert.equal(sanitizeSentryEvent({ message: "safe" }, hint), null);
  assert.deepEqual(
    sanitizeSentryEvent({ message: "safe" }, {
      originalException: new Error("CORS Origin denied"),
    }),
    { message: "safe" },
  );
});
