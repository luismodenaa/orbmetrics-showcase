import { createHmac, timingSafeEqual } from "node:crypto";

const SHOPEE_AUTHORIZATION_HEX_PATTERN = /^[a-fA-F0-9]{64}$/;

/**
 * Shopee Open Platform — Push Authorization:
 * HMAC-SHA256(partnerKey, callbackUrl + "|" + rawRequestBody), em hexadecimal.
 * O corpo deve ser exatamente o recebido; parsear e serializar o JSON altera a assinatura.
 */
export function calculateShopeePushAuthorization(input: {
  callbackUrl: string;
  rawBody: Buffer;
  partnerKey: string;
}): string {
  const signatureBase = Buffer.concat([
    Buffer.from(`${input.callbackUrl}|`, "utf8"),
    input.rawBody,
  ]);
  return createHmac("sha256", input.partnerKey)
    .update(signatureBase)
    .digest("hex");
}

export function verifyShopeePushAuthorization(input: {
  callbackUrl: string;
  rawBody: Buffer;
  partnerKey: string;
  authorization: string;
}): boolean {
  const received = input.authorization.trim();
  if (!SHOPEE_AUTHORIZATION_HEX_PATTERN.test(received)) {
    return false;
  }

  const expected = calculateShopeePushAuthorization(input);
  const expectedBytes = Buffer.from(expected, "hex");
  const receivedBytes = Buffer.from(received, "hex");
  return timingSafeEqual(expectedBytes, receivedBytes);
}
