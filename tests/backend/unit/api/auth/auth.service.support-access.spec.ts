import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { AuthService } from "@orbmetrics/api/auth/auth.service";

function serviceWith(dependencies: Record<string, unknown>): AuthService {
  return Object.assign(
    Object.create(AuthService.prototype),
    dependencies,
  ) as AuthService;
}

describe("AuthService marketplace OAuth em modo suporte", () => {
  it("nega a emissão da URL antes de resolver integração ou empresa", async () => {
    let integrationResolved = false;
    let companyResolved = false;
    const service = serviceWith({
      integrationsService: {
        resolve: () => {
          integrationResolved = true;
        },
      },
      companyService: {
        resolveForConnection: async () => {
          companyResolved = true;
        },
      },
    });

    await assert.rejects(
      service.getMarketplaceAuthorizationUrl(
        "target-user",
        Marketplace.MERCADO_LIVRE,
        "support_access",
        undefined,
      ),
      (error: { getStatus?: () => number; name?: string }) =>
        error.name === "ForbiddenException" && error.getStatus?.() === 403,
    );
    assert.equal(integrationResolved, false);
    assert.equal(companyResolved, false);
  });

  it("rejeita callback cujo state não declara user_access", async () => {
    let cacheRead = false;
    let marketplaceConnected = false;
    const service = serviceWith({
      jwtService: {
        verify: () => ({
          purpose: "marketplace_oauth",
          authPurpose: "support_access",
          marketplace: Marketplace.MERCADO_LIVRE,
          jti: "support-state",
        }),
      },
      cacheService: {
        get: async () => {
          cacheRead = true;
          return null;
        },
      },
      marketplaceAccountService: {
        connectMarketplace: async () => {
          marketplaceConnected = true;
        },
      },
    });

    await assert.rejects(
      service.connectMarketplace(
        "state-token",
        Marketplace.MERCADO_LIVRE,
        "oauth-code",
      ),
      (error: { getStatus?: () => number; name?: string }) =>
        error.name === "UnauthorizedException" && error.getStatus?.() === 401,
    );
    assert.equal(cacheRead, false);
    assert.equal(marketplaceConnected, false);
  });
});
