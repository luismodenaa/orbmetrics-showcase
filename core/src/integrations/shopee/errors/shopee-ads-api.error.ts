export class ShopeeAdsApiError extends Error {
  constructor(
    readonly code: string,
    readonly endpoint: string,
    readonly retryable: boolean,
    readonly providerMessage?: string,
  ) {
    super(`Falha da Shopee Ads em ${endpoint} (${code})`);
    this.name = "ShopeeAdsApiError";
  }
}

export class ShopeeAdsAuthenticationError extends ShopeeAdsApiError {
  constructor(code: string, endpoint: string) {
    super(code, endpoint, false);
    this.name = "ShopeeAdsAuthenticationError";
  }
}

export function getInvalidShopeeProductCampaignIds(
  error: unknown,
  requestedCampaignIds: string[],
): Set<string> | null {
  if (
    !(error instanceof ShopeeAdsApiError) ||
    error.code !== "error_param" ||
    !error.providerMessage
  ) {
    return null;
  }
  const match =
    /invalid product ads campaign ids[^0-9]*([0-9][0-9,;\s]*)/i.exec(
      error.providerMessage,
    );
  if (!match?.[1]) return null;
  const requested = new Set(requestedCampaignIds);
  const invalid = new Set(
    (match[1].match(/\d+/g) ?? []).filter((id) => requested.has(id)),
  );
  return invalid.size > 0 ? invalid : null;
}
