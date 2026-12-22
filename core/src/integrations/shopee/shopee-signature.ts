import { createHmac } from "node:crypto";

export function buildShopeePublicSign(input: {
  partnerId: string;
  path: string;
  timestamp: number;
  partnerKey: string;
}): string {
  return sign(
    `${input.partnerId}${input.path}${input.timestamp}`,
    input.partnerKey,
  );
}

export function buildShopeeShopSign(input: {
  partnerId: string;
  path: string;
  timestamp: number;
  accessToken: string;
  shopId: string;
  partnerKey: string;
}): string {
  return sign(
    `${input.partnerId}${input.path}${input.timestamp}${input.accessToken}${input.shopId}`,
    input.partnerKey,
  );
}

function sign(baseString: string, partnerKey: string): string {
  return createHmac("sha256", partnerKey).update(baseString).digest("hex");
}
