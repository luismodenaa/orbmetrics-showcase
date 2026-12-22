import {
  BILLING_FEATURES,
  getMinimumPlanForFeature,
  type BillingFeature,
  type BillingAccessPlan,
  type BillingPlanCode,
} from "@orbmetrics/core/billing/billing-features";
import { subscriptionIncludesFeature, type SubscriptionAccessView } from "@/lib/billing-access";

export type ScreenAccess = "none" | "read" | "write";

export type ScreenPermission = {
  access: ScreenAccess;
  hiddenMetrics?: string[];
};

export type PermissionScreen =
  | "dashboard.overview"
  | "sales.orders"
  | "sales.analysis"
  | "sales.abc"
  | "products.catalog"
  | "management.promotions"
  | "management.freightMonitoring"
  | "ads.overview"
  | "ads.campaigns"
  | "ads.campaignDetail"
  | "ads.items"
  | "ads.positioning"
  | "financial.entries"
  | "financial.categories"
  | "financial.dre";

export type LegacyPermissionKey =
  | "dashboard"
  | "orders"
  | "products"
  | "ads"
  | "reports"
  | "financial";

export type PermissionModuleId =
  | "dashboard"
  | "sales"
  | "products"
  | "management"
  | "ads"
  | "financial";

export type RolePermissions = Partial<
  Record<PermissionScreen | LegacyPermissionKey, ScreenPermission>
>;

export type PermissionModule = {
  id: PermissionModuleId;
  label: string;
  screens: Array<{ key: PermissionScreen; label: string }>;
};

export const PERMISSION_MODULES: PermissionModule[] = [
  {
    id: "dashboard",
    label: "Início",
    screens: [{ key: "dashboard.overview", label: "Dashboard Geral" }],
  },
  {
    id: "sales",
    label: "Vendas",
    screens: [
      { key: "sales.orders", label: "Pedidos" },
      { key: "sales.analysis", label: "Análise de Vendas" },
      { key: "sales.abc", label: "Curva ABC" },
    ],
  },
  {
    id: "products",
    label: "Produtos",
    screens: [{ key: "products.catalog", label: "Catálogo e custos" }],
  },
  {
    id: "management",
    label: "Gestão",
    screens: [
      { key: "management.promotions", label: "Promoções" },
      {
        key: "management.freightMonitoring",
        label: "Monitoramento de frete",
      },
    ],
  },
  {
    id: "ads",
    label: "Publicidade",
    screens: [
      { key: "ads.overview", label: "Publicidade Geral" },
      { key: "ads.campaigns", label: "Campanhas" },
      { key: "ads.campaignDetail", label: "Detalhe de Campanha" },
      { key: "ads.items", label: "Anúncios" },
      { key: "ads.positioning", label: "Análise de Posicionamento" },
    ],
  },
  {
    id: "financial",
    label: "Financeiro",
    screens: [
      { key: "financial.entries", label: "Lançamentos" },
      { key: "financial.categories", label: "Categorias" },
      { key: "financial.dre", label: "DRE" },
    ],
  },
];

export const PERMISSION_SCREENS = PERMISSION_MODULES.flatMap((module) =>
  module.screens.map((screen) => screen.key),
);

export const LEGACY_PERMISSION_SCREEN_MAP: Record<
  LegacyPermissionKey,
  PermissionScreen[]
> = {
  dashboard: ["dashboard.overview", "sales.abc"],
  orders: ["sales.orders"],
  products: ["products.catalog", "sales.analysis"],
  ads: [
    "ads.overview",
    "ads.campaigns",
    "ads.campaignDetail",
    "ads.items",
    "ads.positioning",
  ],
  reports: ["sales.analysis", "sales.abc"],
  financial: ["financial.entries", "financial.categories", "financial.dre"],
};

export const ACCESS_LABELS: Record<ScreenAccess, string> = {
  none: "Sem acesso",
  read: "Leitura",
  write: "Escrita",
};

const ACCESS_WEIGHT: Record<ScreenAccess, number> = {
  none: 0,
  read: 1,
  write: 2,
};

export function hasAccess(
  actual: ScreenAccess | undefined,
  required: ScreenAccess,
): boolean {
  if (!actual) return false;
  return ACCESS_WEIGHT[actual] >= ACCESS_WEIGHT[required];
}

export function getScreenPermission(
  permissions: RolePermissions | null | undefined,
  screen: PermissionScreen,
): ScreenPermission | null {
  if (!permissions) return null;

  const direct = permissions[screen];
  if (direct) return direct;

  for (const [legacyKey, mappedScreens] of Object.entries(
    LEGACY_PERMISSION_SCREEN_MAP,
  ) as Array<[LegacyPermissionKey, PermissionScreen[]]>) {
    if (mappedScreens.includes(screen)) {
      const legacyPermission = permissions[legacyKey];
      if (legacyPermission) return legacyPermission;
    }
  }

  return null;
}

export function hasScreenPermission(
  permissions: RolePermissions | null | undefined,
  screen: PermissionScreen,
  required: ScreenAccess,
): boolean {
  return hasAccess(getScreenPermission(permissions, screen)?.access, required);
}

export function userHasScreenPermission(
  user:
    | {
        isMember?: boolean;
        permissions?: RolePermissions | null;
      }
    | null
    | undefined,
  screen: PermissionScreen,
  required: ScreenAccess,
): boolean {
  if (!user) return false;
  if (user.isMember === false) return true;
  if (user.isMember !== true) return false;
  return hasScreenPermission(user.permissions, screen, required);
}

export function normalizeRolePermissions(
  permissions: RolePermissions | null | undefined,
): RolePermissions {
  const normalized: RolePermissions = {};
  if (!permissions) return normalized;

  for (const screen of PERMISSION_SCREENS) {
    const permission = getScreenPermission(permissions, screen);
    if (permission) {
      normalized[screen] = permission;
    }
  }

  return normalized;
}

export type RouteAccessRequirement =
  | { ownerOnly: true }
  | {
      anyOf: Array<{ screen: PermissionScreen; access: ScreenAccess }>;
      billingFeature?: BillingFeature;
    };

export type BillingRouteAccess = {
  allowed: boolean;
  currentPlan: BillingAccessPlan | null;
  requiredPlan: BillingPlanCode | null;
  feature: BillingFeature | null;
};

type BillingAccessUser = {
  subscription?: SubscriptionAccessView | null;
};

export function getDashboardRouteAccess(
  pathname: string,
): RouteAccessRequirement | null {
  if (pathname === "/dashboard" || pathname === "/dashboard/desempenho" || pathname === "/dashboard/previsao") {
    return {
      anyOf: [{ screen: "dashboard.overview", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    };
  }
  if (pathname === "/dashboard/vendas") {
    return {
      anyOf: [{ screen: "sales.orders", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    };
  }
  if (pathname.startsWith("/dashboard/vendas/analise/curva-abc")) {
    return {
      anyOf: [{ screen: "sales.abc", access: "read" }],
      billingFeature: BILLING_FEATURES.SALES_ABC_CURVE,
    };
  }
  if (pathname.startsWith("/dashboard/vendas/analise")) {
    return {
      anyOf: [{ screen: "sales.analysis", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    };
  }
  if (pathname.startsWith("/dashboard/products/analise")) {
    return {
      anyOf: [{ screen: "sales.analysis", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    };
  }
  if (pathname.startsWith("/dashboard/products")) {
    return {
      anyOf: [{ screen: "products.catalog", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    };
  }
  if (pathname.startsWith("/dashboard/ads/campanhas/")) {
    return {
      anyOf: [{ screen: "ads.campaignDetail", access: "read" }],
      billingFeature: BILLING_FEATURES.ADS_ADVANCED,
    };
  }
  if (pathname.startsWith("/dashboard/ads/campanhas")) {
    return {
      anyOf: [{ screen: "ads.campaigns", access: "read" }],
      billingFeature: BILLING_FEATURES.ADS_ADVANCED,
    };
  }
  if (pathname.startsWith("/dashboard/ads/anuncios")) {
    return {
      anyOf: [{ screen: "ads.items", access: "read" }],
      billingFeature: BILLING_FEATURES.ADS_ADVANCED,
    };
  }
  if (pathname === "/dashboard/ads") {
    return {
      anyOf: [{ screen: "ads.overview", access: "read" }],
      billingFeature: BILLING_FEATURES.ADS_BASIC,
    };
  }
  if (pathname.startsWith("/dashboard/publicidade/posicionamento")) {
    return {
      anyOf: [{ screen: "ads.positioning", access: "read" }],
      billingFeature: BILLING_FEATURES.MARKET_INTELLIGENCE,
    };
  }
  if (
    pathname === "/dashboard/financeiro" ||
    pathname.startsWith("/dashboard/financeiro/movimentacoes") ||
    pathname.startsWith("/dashboard/financeiro/recorrencias")
  ) {
    return {
      anyOf: [{ screen: "financial.entries", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    };
  }
  if (pathname.startsWith("/dashboard/financeiro/categorias")) {
    return {
      anyOf: [{ screen: "financial.categories", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    };
  }
  if (pathname.startsWith("/dashboard/financeiro/dre")) {
    return {
      anyOf: [{ screen: "financial.dre", access: "read" }],
      billingFeature: BILLING_FEATURES.FINANCIAL_DRE,
    };
  }
  if (pathname.startsWith("/dashboard/gestao/promocoes")) {
    return {
      anyOf: [{ screen: "management.promotions", access: "read" }],
      billingFeature: BILLING_FEATURES.PROMOTIONS_CAMPAIGNS,
    };
  }
  if (pathname.startsWith("/dashboard/gestao/fretes")) {
    return {
      anyOf: [{ screen: "management.freightMonitoring", access: "read" }],
      billingFeature: BILLING_FEATURES.FREIGHT_MANAGEMENT,
    };
  }
  if (pathname === "/dashboard/gestao") {
    return {
      anyOf: [
        { screen: "products.catalog", access: "read" },
        { screen: "management.promotions", access: "read" },
        { screen: "management.freightMonitoring", access: "read" },
      ],
    };
  }
  if (
    pathname.startsWith("/dashboard/equipe") ||
    pathname.startsWith("/dashboard/marketplaces") ||
    pathname.startsWith("/dashboard/empresas") ||
    pathname.startsWith("/dashboard/connect-ml")
  ) {
    return { ownerOnly: true };
  }
  return null;
}

export function userCanAccessRoute(
  user:
    | {
        isMember?: boolean;
        permissions?: RolePermissions | null;
      }
    | null
    | undefined,
  requirement: RouteAccessRequirement | null,
): boolean {
  if (!requirement) return true;
  if (!user) return false;
  if (user.isMember === false) return true;
  if (user.isMember !== true) return false;
  if ("ownerOnly" in requirement) return false;

  return requirement.anyOf.some(({ screen, access }) =>
    hasScreenPermission(user.permissions, screen, access),
  );
}

export function getBillingRouteAccess(
  user: BillingAccessUser | null | undefined,
  requirement: RouteAccessRequirement | null,
): BillingRouteAccess {
  const feature =
    requirement && !("ownerOnly" in requirement)
      ? (requirement.billingFeature ?? null)
      : null;
  if (!feature) {
    return {
      allowed: true,
      currentPlan: user?.subscription?.accessPlan ?? null,
      requiredPlan: null,
      feature: null,
    };
  }

  const currentPlan = user?.subscription?.accessPlan ?? null;
  return {
    allowed: subscriptionIncludesFeature(user?.subscription, feature),
    currentPlan,
    requiredPlan: getMinimumPlanForFeature(feature),
    feature,
  };
}

const DASHBOARD_FALLBACK_ROUTES: Array<{
  href: string;
  requirement: RouteAccessRequirement | null;
}> = [
  {
    href: "/dashboard",
    requirement: {
      anyOf: [{ screen: "dashboard.overview", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    },
  },
  {
    href: "/dashboard/vendas",
    requirement: {
      anyOf: [{ screen: "sales.orders", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    },
  },
  {
    href: "/dashboard/vendas/analise",
    requirement: {
      anyOf: [{ screen: "sales.analysis", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    },
  },
  {
    href: "/dashboard/vendas/analise/curva-abc",
    requirement: {
      anyOf: [{ screen: "sales.abc", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    },
  },
  {
    href: "/dashboard/products",
    requirement: {
      anyOf: [{ screen: "products.catalog", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    },
  },
  {
    href: "/dashboard/gestao/promocoes",
    requirement: {
      anyOf: [{ screen: "management.promotions", access: "read" }],
      billingFeature: BILLING_FEATURES.PROMOTIONS_CAMPAIGNS,
    },
  },
  {
    href: "/dashboard/gestao/fretes",
    requirement: {
      anyOf: [{ screen: "management.freightMonitoring", access: "read" }],
      billingFeature: BILLING_FEATURES.FREIGHT_MANAGEMENT,
    },
  },
  {
    href: "/dashboard/ads",
    requirement: {
      anyOf: [{ screen: "ads.overview", access: "read" }],
      billingFeature: BILLING_FEATURES.ADS_BASIC,
    },
  },
  {
    href: "/dashboard/ads/campanhas",
    requirement: {
      anyOf: [{ screen: "ads.campaigns", access: "read" }],
      billingFeature: BILLING_FEATURES.ADS_ADVANCED,
    },
  },
  {
    href: "/dashboard/ads/anuncios",
    requirement: {
      anyOf: [{ screen: "ads.items", access: "read" }],
      billingFeature: BILLING_FEATURES.ADS_ADVANCED,
    },
  },
  {
    href: "/dashboard/financeiro/movimentacoes",
    requirement: {
      anyOf: [{ screen: "financial.entries", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    },
  },
  {
    href: "/dashboard/financeiro/categorias",
    requirement: {
      anyOf: [{ screen: "financial.categories", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    },
  },
  {
    href: "/dashboard/financeiro/dre",
    requirement: {
      anyOf: [{ screen: "financial.dre", access: "read" }],
      billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
    },
  },
  { href: "/dashboard/suporte", requirement: null },
  { href: "/dashboard/subscription", requirement: null },
  { href: "/dashboard/settings", requirement: null },
  { href: "/dashboard/mcp", requirement: null },
];

export function getFirstAccessibleDashboardPath(
  user:
    | {
        isMember?: boolean;
        permissions?: RolePermissions | null;
        subscription?: BillingAccessUser["subscription"];
      }
    | null
    | undefined,
): string | null {
  if (!user) return null;
  if (user.isMember === false) return "/dashboard";
  if (user.isMember !== true) return null;

  return (
    DASHBOARD_FALLBACK_ROUTES.find(({ requirement }) =>
      userCanAccessRoute(user, requirement) &&
      getBillingRouteAccess(user, requirement).allowed,
    )?.href ?? null
  );
}
