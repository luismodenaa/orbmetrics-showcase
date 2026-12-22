import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PrivacyService } from "@orbmetrics/api/privacy/privacy.service";

describe("PrivacyService em modo suporte", () => {
  it("nega exportação antes de ler PII ou criar recibo", async () => {
    let identityRead = false;
    let receiptCreated = false;
    const service = Object.assign(Object.create(PrivacyService.prototype), {
      privacyRepository: {
        getUserIdentity: async () => {
          identityRead = true;
          return null;
        },
      },
      privacyAuditService: {
        recordDataExportRequest: async () => {
          receiptCreated = true;
        },
      },
    }) as PrivacyService;

    await assert.rejects(
      service.exportOwnData("target-user", {
        authPurpose: "support_access",
        requestIp: "127.0.0.1",
        userAgent: "support-browser",
      }),
      (error: { getStatus?: () => number; name?: string }) =>
        error.name === "ForbiddenException" && error.getStatus?.() === 403,
    );
    assert.equal(identityRead, false);
    assert.equal(receiptCreated, false);
  });
});
