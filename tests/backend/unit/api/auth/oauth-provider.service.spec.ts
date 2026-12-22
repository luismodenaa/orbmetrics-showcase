import * as assert from "node:assert/strict";
import { it } from "node:test";
import { AuthProvider } from "@prisma/client";
import { OAuthProviderService } from "@orbmetrics/api/auth/oauth-provider.service";

const APPLE_ENV_NAMES = [
  "APPLE_OAUTH_ENABLED",
  "APPLE_OAUTH_CLIENT_ID",
  "APPLE_OAUTH_TEAM_ID",
  "APPLE_OAUTH_KEY_ID",
  "APPLE_OAUTH_PRIVATE_KEY",
  "APPLE_OAUTH_REDIRECT_URI",
] as const;

it("mantém Apple desativada até a flag explícita e todas as credenciais", () => {
  const previous = new Map(
    APPLE_ENV_NAMES.map((name) => [name, process.env[name]]),
  );

  try {
    process.env.APPLE_OAUTH_CLIENT_ID = "com.orbmetrics.web";
    process.env.APPLE_OAUTH_TEAM_ID = "team-id";
    process.env.APPLE_OAUTH_KEY_ID = "key-id";
    process.env.APPLE_OAUTH_PRIVATE_KEY = "private-key-placeholder";
    process.env.APPLE_OAUTH_REDIRECT_URI =
      "https://orbmetrics.example/api/auth/oauth/apple/callback";

    const service = new OAuthProviderService();

    delete process.env.APPLE_OAUTH_ENABLED;
    assert.equal(service.isEnabled(AuthProvider.APPLE), false);
    assert.throws(
      () =>
        service.buildAuthorizationUrl({
          provider: AuthProvider.APPLE,
          state: "state",
          nonce: "nonce",
        }),
      /Método de acesso indisponível/,
    );

    process.env.APPLE_OAUTH_ENABLED = "false";
    assert.equal(service.isEnabled(AuthProvider.APPLE), false);

    process.env.APPLE_OAUTH_ENABLED = "true";
    assert.equal(service.isEnabled(AuthProvider.APPLE), true);

    delete process.env.APPLE_OAUTH_PRIVATE_KEY;
    assert.equal(service.isEnabled(AuthProvider.APPLE), false);
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
