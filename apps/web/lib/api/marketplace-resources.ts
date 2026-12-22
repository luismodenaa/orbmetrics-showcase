export interface CompanyAccountSummary {
  id: string;
  companyId: string;
  marketplace: string;
  externalId: string;
  sellerName: string | null;
  isActive: boolean;
}

export type MarketplaceCode = "MERCADO_LIVRE" | "SHOPEE";

export type MarketplaceTaxRegime =
  "SIMPLES_NACIONAL" | "LUCRO_PRESUMIDO" | "LUCRO_REAL";

export interface MarketplaceAccountSummary {
  id: string;
  companyId: string;
  marketplace: MarketplaceCode;
  externalId: string;
  sellerName: string | null;
  isActive: boolean;
  billingSuspendedAt: string | null;
  syncStatus: string;
  syncProgress: number;
  lastSyncAt: string | null;
  createdAt: string;
  tokenStatus: "healthy" | "invalid" | "unknown" | string;
  taxRegime: MarketplaceTaxRegime | null;
  taxRatePercent: number | null;
  taxConfigNotes: string | null;
  taxIrpjPercent: number | null;
  taxCsllPercent: number | null;
  taxPisPercent: number | null;
  taxCofinsPercent: number | null;
  taxIcmsPercent: number | null;
  taxIssPercent: number | null;
  taxConfiguredAt: string | null;
  actionRequiredReason: string | null;
  actionRequiredAt: string | null;
}

export interface MarketplaceAdsConnectionUserStatus {
  marketplaceAccountId: string;
  connected: boolean;
  syncStatus: "IMPORTING" | "READY" | "RETRYING" | "RECONNECT_REQUIRED";
  lastSyncAt: string | null;
}

export interface CompanySummary {
  id: string;
  name: string;
  marketplaceAccounts: CompanyAccountSummary[];
}

type Fetcher = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

async function fetchArray<T>(
  url: string,
  errorMessage: string,
  fetcher: Fetcher,
): Promise<T[]> {
  const response = await fetcher(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(errorMessage);
  }

  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error(errorMessage);
  }

  return payload as T[];
}

export function fetchCompanies(
  fetcher: Fetcher = fetch,
): Promise<CompanySummary[]> {
  return fetchArray<CompanySummary>(
    "/api/companies",
    "Não foi possível carregar as empresas.",
    fetcher,
  );
}

export function fetchMarketplaceAccounts<TAccount = MarketplaceAccountSummary>(
  fetcher: Fetcher = fetch,
): Promise<TAccount[]> {
  return fetchArray<TAccount>(
    "/api/marketplace-accounts",
    "Não foi possível carregar as contas conectadas.",
    fetcher,
  );
}

export function fetchMarketplaceAdsConnections(
  fetcher: Fetcher = fetch,
): Promise<MarketplaceAdsConnectionUserStatus[]> {
  return fetchArray<MarketplaceAdsConnectionUserStatus>(
    "/api/auth/SHOPEE/ads/connections",
    "Não foi possível carregar as conexões Shopee Ads.",
    fetcher,
  );
}
