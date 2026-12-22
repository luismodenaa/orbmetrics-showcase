export const MARKETPLACE_CODES = ["MERCADO_LIVRE", "SHOPEE"] as const;

export type MarketplaceCode = (typeof MARKETPLACE_CODES)[number];

export const MARKETPLACE_PRODUCT_FEATURES = [
  "core",
  "promotions",
  "shippingCostMonitoring",
  "productAds",
  "positioning",
] as const;

export type MarketplaceProductFeature =
  (typeof MARKETPLACE_PRODUCT_FEATURES)[number];

export type MarketplaceAvailabilityStatus =
  "available" | "planned" | "unavailable";

interface IMarketplaceFeatureMeta {
  label: string;
  connectionLabel: string;
  showWhenUnavailableInConnection: boolean;
}

interface IMarketplaceProductMeta {
  label: string;
  shortLabel: string;
  availability: Record<
    MarketplaceProductFeature,
    MarketplaceAvailabilityStatus
  >;
}

export interface IMarketplaceFeatureAccount {
  marketplace: string;
  isActive: boolean;
}

export interface IMarketplaceFeatureScopeAccount extends IMarketplaceFeatureAccount {
  id: string;
  companyId: string;
}

export interface IMarketplaceFeatureAccess {
  allowedMarketplaces: readonly MarketplaceCode[];
  hasCompatibleAccount: boolean;
  hasShopeeAccount: boolean;
}

export interface IMarketplaceConnectionFeature {
  feature: MarketplaceProductFeature;
  label: string;
  status: MarketplaceAvailabilityStatus;
}

const FEATURE_META: Record<MarketplaceProductFeature, IMarketplaceFeatureMeta> =
  {
    core: {
      label: "Pedidos e produtos",
      connectionLabel: "Pedidos e produtos",
      showWhenUnavailableInConnection: true,
    },
    promotions: {
      label: "Promoções",
      connectionLabel: "Promoções",
      showWhenUnavailableInConnection: true,
    },
    shippingCostMonitoring: {
      label: "Monitoramento de frete",
      connectionLabel: "Monitoramento de frete",
      showWhenUnavailableInConnection: true,
    },
    productAds: {
      label: "Publicidade",
      connectionLabel: "Publicidade",
      showWhenUnavailableInConnection: true,
    },
    positioning: {
      label: "Análise de posicionamento",
      connectionLabel: "Posicionamento",
      showWhenUnavailableInConnection: false,
    },
  };

export const MARKETPLACE_PRODUCT_CATALOG: Record<
  MarketplaceCode,
  IMarketplaceProductMeta
> = {
  MERCADO_LIVRE: {
    label: "Mercado Livre",
    shortLabel: "ML",
    availability: {
      core: "available",
      promotions: "available",
      shippingCostMonitoring: "available",
      productAds: "available",
      positioning: "unavailable",
    },
  },
  SHOPEE: {
    label: "Shopee",
    shortLabel: "Shopee",
    availability: {
      core: "available",
      promotions: "unavailable",
      shippingCostMonitoring: "unavailable",
      productAds:
        process.env.NEXT_PUBLIC_SHOPEE_ADS_ENABLED === "true"
          ? "available"
          : "planned",
      positioning: "unavailable",
    },
  },
};

function collectAvailableMarketplaces(
  feature: MarketplaceProductFeature,
): readonly MarketplaceCode[] {
  return Object.freeze(
    MARKETPLACE_CODES.filter(
      (marketplace) =>
        MARKETPLACE_PRODUCT_CATALOG[marketplace].availability[feature] ===
        "available",
    ),
  );
}

const AVAILABLE_MARKETPLACES_BY_FEATURE = {
  core: collectAvailableMarketplaces("core"),
  promotions: collectAvailableMarketplaces("promotions"),
  shippingCostMonitoring: collectAvailableMarketplaces(
    "shippingCostMonitoring",
  ),
  productAds: collectAvailableMarketplaces("productAds"),
  positioning: collectAvailableMarketplaces("positioning"),
} satisfies Record<MarketplaceProductFeature, readonly MarketplaceCode[]>;

export function isMarketplaceCode(value: string): value is MarketplaceCode {
  return MARKETPLACE_CODES.some((marketplace) => marketplace === value);
}

export function getMarketplaceAvailability(
  marketplace: MarketplaceCode,
  feature: MarketplaceProductFeature,
): MarketplaceAvailabilityStatus {
  return MARKETPLACE_PRODUCT_CATALOG[marketplace].availability[feature];
}

export function getAvailableMarketplacesForFeature(
  feature: MarketplaceProductFeature,
): readonly MarketplaceCode[] {
  return AVAILABLE_MARKETPLACES_BY_FEATURE[feature];
}

export function isMarketplaceAvailableForFeature(
  marketplace: string,
  feature: MarketplaceProductFeature,
): boolean {
  return (
    isMarketplaceCode(marketplace) &&
    getMarketplaceAvailability(marketplace, feature) === "available"
  );
}

export function getFeatureLabel(feature: MarketplaceProductFeature): string {
  return FEATURE_META[feature].label;
}

export function getExclusiveMarketplaceForFeature(
  feature: MarketplaceProductFeature,
): MarketplaceCode | null {
  const available = getAvailableMarketplacesForFeature(feature);
  return available.length === 1 ? available[0] : null;
}

export function getMarketplaceLabel(marketplace: MarketplaceCode): string {
  return MARKETPLACE_PRODUCT_CATALOG[marketplace].label;
}

export function getMarketplaceShortLabel(marketplace: MarketplaceCode): string {
  return MARKETPLACE_PRODUCT_CATALOG[marketplace].shortLabel;
}

export function getFeatureAvailabilityLabel(
  feature: MarketplaceProductFeature,
): string | null {
  const marketplace = getExclusiveMarketplaceForFeature(feature);
  return marketplace
    ? `Disponível para ${getMarketplaceLabel(marketplace)}`
    : null;
}

export function getFeatureAvailabilityBadge(
  feature: MarketplaceProductFeature,
): string | null {
  const marketplace = getExclusiveMarketplaceForFeature(feature);
  return marketplace ? getMarketplaceShortLabel(marketplace) : null;
}

export function getFeatureAccountAvailabilityLabel(
  feature: MarketplaceProductFeature,
): string {
  const availableMarketplaces = getAvailableMarketplacesForFeature(feature);
  if (
    availableMarketplaces.length === 1 &&
    availableMarketplaces[0] === "MERCADO_LIVRE"
  ) {
    return "Disponível para contas do Mercado Livre";
  }

  const labels = availableMarketplaces.map(getMarketplaceLabel);
  return `Disponível para contas de ${labels.join(" ou ")}`;
}

export function resolveMarketplaceFeatureAccess(
  accounts: IMarketplaceFeatureAccount[],
  feature: MarketplaceProductFeature,
): IMarketplaceFeatureAccess {
  const allowedMarketplaces = getAvailableMarketplacesForFeature(feature);
  const activeAccounts = accounts.filter((account) => account.isActive);

  return {
    allowedMarketplaces,
    hasCompatibleAccount: activeAccounts.some((account) =>
      allowedMarketplaces.some(
        (marketplace) => marketplace === account.marketplace,
      ),
    ),
    hasShopeeAccount: activeAccounts.some(
      (account) => account.marketplace === "SHOPEE",
    ),
  };
}

export function sanitizeMarketplaceFeatureSearchParams(
  searchParams: URLSearchParams,
  accounts: IMarketplaceFeatureScopeAccount[],
  feature: MarketplaceProductFeature,
): { changed: boolean; searchParams: URLSearchParams } {
  const next = new URLSearchParams(searchParams.toString());
  const allowedMarketplaces = getAvailableMarketplacesForFeature(feature);
  const activeCompatibleAccounts = accounts.filter(
    (account) =>
      account.isActive &&
      allowedMarketplaces.some(
        (marketplace) => marketplace === account.marketplace,
      ),
  );
  const requestedMarketplace = next.get("marketplace");
  const requestedAccountId =
    next.get("marketplaceAccountId") ?? next.get("accountId");
  const requestedCompanyId = next.get("companyId");
  const marketplaceIsCompatible =
    !requestedMarketplace ||
    allowedMarketplaces.some(
      (marketplace) => marketplace === requestedMarketplace,
    );
  const accountIsCompatible =
    !requestedAccountId ||
    activeCompatibleAccounts.some(
      (account) => account.id === requestedAccountId,
    );
  const companyIsCompatible =
    !requestedCompanyId ||
    activeCompatibleAccounts.some(
      (account) => account.companyId === requestedCompanyId,
    );

  if (!marketplaceIsCompatible) {
    if (allowedMarketplaces.length === 1) {
      next.set("marketplace", allowedMarketplaces[0]);
    } else {
      next.delete("marketplace");
    }
  }
  if (!accountIsCompatible) {
    next.delete("marketplaceAccountId");
    next.delete("accountId");
  }
  if (!companyIsCompatible) next.delete("companyId");

  return {
    changed: next.toString() !== searchParams.toString(),
    searchParams: next,
  };
}

export function getMarketplaceConnectionFeatures(
  marketplace: MarketplaceCode,
): IMarketplaceConnectionFeature[] {
  return MARKETPLACE_PRODUCT_FEATURES.flatMap((feature) => {
    const status = getMarketplaceAvailability(marketplace, feature);
    const meta = FEATURE_META[feature];
    if (status === "unavailable" && !meta.showWhenUnavailableInConnection) {
      return [];
    }

    return [
      {
        feature,
        label:
          marketplace === "SHOPEE" && feature === "productAds"
            ? "Shopee Ads"
            : meta.connectionLabel,
        status,
      },
    ];
  });
}
