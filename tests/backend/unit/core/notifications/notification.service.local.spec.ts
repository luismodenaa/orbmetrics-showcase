import * as assert from "node:assert/strict";
import { it } from "node:test";
import { NotificationService } from "@orbmetrics/core/notifications/notification.service";

it("não exige Resend para e-mail sensível em runtime localhost", async () => {
  const previousFrontendUrl = process.env.FRONTEND_URL;
  const previousMlRedirectUri = process.env.ML_REDIRECT_URI;
  const previousResendApiKey = process.env.RESEND_API_KEY;

  try {
    process.env.FRONTEND_URL = "http://localhost:3000";
    delete process.env.ML_REDIRECT_URI;
    delete process.env.RESEND_API_KEY;

    const service = new NotificationService({} as never, {} as never);

    await assert.doesNotReject(
      service.sendSensitiveEmailStrict(
        "dev@example.com",
        "Código local",
        "<p>Código de teste: 123456</p>",
      ),
    );
  } finally {
    if (previousFrontendUrl === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = previousFrontendUrl;
    if (previousMlRedirectUri === undefined) delete process.env.ML_REDIRECT_URI;
    else process.env.ML_REDIRECT_URI = previousMlRedirectUri;
    if (previousResendApiKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousResendApiKey;
  }
});
