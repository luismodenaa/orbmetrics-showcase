import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  Building2,
  CreditCard,
  FileText,
  FolderTree,
  Gauge,
  LayoutDashboard,
  Layers,
  LifeBuoy,
  Network,
  Megaphone,
  Package,
  PieChart,
  ReceiptText,
  Settings2,
  ShoppingCart,
  Store,
  Tag,
  TrendingUp,
  Truck,
  Users2,
  WalletCards,
} from "lucide-react";
import type { PermissionScreen, RolePermissions } from "@/lib/permissions";
import { hasScreenPermission } from "@/lib/permissions";
import {
  BILLING_FEATURES,
  getMinimumPlanForFeature,
  type BillingFeature,
  type BillingAccessPlan,
  type BillingPlanCode,
} from "@orbmetrics/core/billing/billing-features";
import { BILLING_PLAN_LABELS } from "@/lib/billing-plans";
import { subscriptionIncludesFeature, type SubscriptionAccessView } from "@/lib/billing-access";
import {
  getFeatureAvailabilityBadge,
  getFeatureAvailabilityLabel,
  type MarketplaceProductFeature,
} from "@/lib/marketplace-product-availability";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  exact: boolean;
  permissionKey?: PermissionScreen;
  ownerOnly?: boolean;
  disabled?: boolean;
  badge?: string;
  feature?: MarketplaceProductFeature;
  billingFeature?: BillingFeature;
}

export interface NavModule {
  id: "overview" | "sales" | "products" | "ads" | "financial";
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  items: NavItem[];
}

export interface BottomNavModule {
  id: string;
  label: string;
  icon: LucideIcon;
  items: NavItem[];
}

export interface NavVisibilityUser {
  isMember?: boolean;
  permissions?: RolePermissions | null;
  subscription?: SubscriptionAccessView | null;
}

export const DASHBOARD_NAV: NavModule[] = [
  {
    id: "overview",
    label: "Visão geral",
    shortLabel: "Visão",
    icon: LayoutDashboard,
    items: [
      {
        href: "/dashboard",
        label: "Resumo",
        icon: LayoutDashboard,
        exact: true,
        permissionKey: "dashboard.overview",
        billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
      },
      {
        href: "/dashboard/desempenho",
        label: "Desempenho",
        icon: Gauge,
        exact: true,
        permissionKey: "dashboard.overview",
        billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
      },
      {
        href: "/dashboard/previsao",
        label: "Previsão",
        icon: TrendingUp,
        exact: true,
        permissionKey: "dashboard.overview",
        billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
      },
    ],
  },
  {
    id: "sales",
    label: "Vendas",
    shortLabel: "Vendas",
    icon: ShoppingCart,
    items: [
      {
        href: "/dashboard/vendas",
        label: "Pedidos",
        icon: ShoppingCart,
        exact: true,
        permissionKey: "sales.orders",
        billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
      },
      {
        href: "/dashboard/vendas/analise",
        label: "Análise",
        icon: TrendingUp,
        exact: true,
        permissionKey: "sales.analysis",
        billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
      },
      {
        href: "/dashboard/vendas/analise/curva-abc",
        label: "Curva ABC",
        icon: PieChart,
        exact: true,
        permissionKey: "sales.abc",
        billingFeature: BILLING_FEATURES.SALES_ABC_CURVE,
      },
      {
        href: "/dashboard/vendas/analise/diagnostico",
        label: "Diagnóstico de anúncios",
        icon: BarChart3,
        exact: true,
        permissionKey: "sales.analysis",
        billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
      },
    ],
  },
  {
    id: "products",
    label: "Produtos",
    shortLabel: "Produtos",
    icon: Package,
    items: [
      {
        href: "/dashboard/products",
        label: "Catálogo",
        icon: Package,
        exact: true,
        permissionKey: "products.catalog",
        billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
      },
      {
        href: "/dashboard/gestao/promocoes",
        label: "Promoções",
        icon: Tag,
        exact: false,
        permissionKey: "management.promotions",
        feature: "promotions",
        billingFeature: BILLING_FEATURES.PROMOTIONS_CAMPAIGNS,
      },
      {
        href: "/dashboard/gestao/fretes",
        label: "Frete",
        icon: Truck,
        exact: false,
        permissionKey: "management.freightMonitoring",
        feature: "shippingCostMonitoring",
        billingFeature: BILLING_FEATURES.FREIGHT_MANAGEMENT,
      },
    ],
  },
  {
    id: "ads",
    label: "Publicidade",
    shortLabel: "Ads",
    icon: Megaphone,
    items: [
      {
        href: "/dashboard/ads",
        label: "Visão geral",
        icon: BarChart3,
        exact: true,
        permissionKey: "ads.overview",
        feature: "productAds",
        billingFeature: BILLING_FEATURES.ADS_BASIC,
      },
      {
        href: "/dashboard/ads/campanhas",
        label: "Campanhas",
        icon: Layers,
        exact: false,
        permissionKey: "ads.campaigns",
        feature: "productAds",
        billingFeature: BILLING_FEATURES.ADS_ADVANCED,
      },
      {
        href: "/dashboard/ads/anuncios",
        label: "Anúncios",
        icon: Megaphone,
        exact: false,
        permissionKey: "ads.items",
        feature: "productAds",
        billingFeature: BILLING_FEATURES.ADS_ADVANCED,
      },
    ],
  },
  {
    id: "financial",
    label: "Financeiro",
    shortLabel: "Finanças",
    icon: WalletCards,
    items: [
      {
        href: "/dashboard/financeiro",
        label: "Visão geral",
        icon: WalletCards,
        exact: true,
        permissionKey: "financial.entries",
        billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
      },
      {
        href: "/dashboard/financeiro/movimentacoes",
        label: "Lançamentos",
        icon: ReceiptText,
        exact: true,
        permissionKey: "financial.entries",
        billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
      },
      {
        href: "/dashboard/financeiro/dre",
        label: "DRE",
        icon: FileText,
        exact: false,
        permissionKey: "financial.dre",
        billingFeature: BILLING_FEATURES.FINANCIAL_DRE,
      },
      {
        href: "/dashboard/financeiro/recorrencias",
        label: "Recorrências",
        icon: CreditCard,
        exact: false,
        permissionKey: "financial.entries",
        billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
      },
      {
        href: "/dashboard/financeiro/categorias",
        label: "Categorias",
        icon: FolderTree,
        exact: true,
        permissionKey: "financial.categories",
        billingFeature: BILLING_FEATURES.CORE_ANALYTICS,
      },
    ],
  },
];

export const OPERATION_SETTINGS_NAV: NavItem[] = [
  {
    href: "/dashboard/empresas",
    label: "Empresas",
    icon: Building2,
    exact: true,
    ownerOnly: true,
  },
  {
    href: "/dashboard/marketplaces",
    label: "Marketplaces",
    icon: Store,
    exact: true,
    ownerOnly: true,
  },
  {
    href: "/dashboard/equipe",
    label: "Equipe",
    icon: Users2,
    exact: false,
    ownerOnly: true,
  },
];

export const CUSTOMER_MCP_NAV: NavItem = {
  href: "/dashboard/mcp",
  label: "Conexões MCP",
  icon: Network,
  exact: true,
};

export const ACCOUNT_NAV: NavItem[] = [
  {
    href: "/dashboard/settings",
    label: "Perfil",
    icon: Settings2,
    exact: false,
  },
  {
    href: "/dashboard/subscription",
    label: "Assinatura",
    icon: CreditCard,
    exact: false,
  },
  {
    href: "/dashboard/suporte",
    label: "Suporte",
    icon: LifeBuoy,
    exact: false,
  },
];

export function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (item.disabled) return false;
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function getNavItemAvailabilityBadge(item: NavItem): string | null {
  return (
    item.badge ??
    (item.feature ? getFeatureAvailabilityBadge(item.feature) : null)
  );
}

export function getNavItemAvailabilityLabel(item: NavItem): string | null {
  return item.feature ? getFeatureAvailabilityLabel(item.feature) : null;
}

export function getNavItemBillingRequirement(
  item: NavItem,
  user: NavVisibilityUser | null,
): { locked: boolean; requiredPlan: BillingPlanCode; label: string } | null {
  if (!item.billingFeature) return null;
  const requiredPlan = getMinimumPlanForFeature(item.billingFeature);
  return {
    // A lista efetiva de recursos da API decide (inclui direitos legados do Start); nunca o plano sozinho.
    locked: !subscriptionIncludesFeature(user?.subscription, item.billingFeature),
    requiredPlan,
    label: `Disponível no plano ${BILLING_PLAN_LABELS[requiredPlan]}`,
  };
}

export function getNavModuleAvailability(module: { items: NavItem[] }): {
  badge: string;
  label: string;
} | null {
  const availability = module.items.map((item) => ({
    badge: getNavItemAvailabilityBadge(item),
    label: getNavItemAvailabilityLabel(item),
  }));
  if (
    availability.some((entry) => !entry.badge || !entry.label) ||
    new Set(availability.map((entry) => entry.badge)).size !== 1 ||
    new Set(availability.map((entry) => entry.label)).size !== 1
  ) {
    return null;
  }

  const firstEntry = availability[0];
  if (!firstEntry?.badge || !firstEntry.label) return null;

  return {
    badge: firstEntry.badge,
    label: firstEntry.label,
  };
}

export function filterNavItems(
  items: NavItem[],
  user: NavVisibilityUser | null,
): NavItem[] {
  return items.filter((item) => {
    if (!user) return false;
    if (user.isMember === false) return true;
    if (user.isMember !== true) return false;
    if (item.ownerOnly) return false;
    if (!item.permissionKey) return true;
    return Boolean(
      user.permissions &&
        hasScreenPermission(user.permissions, item.permissionKey, "read"),
    );
  });
}

export function getDashboardModules(
  user: NavVisibilityUser | null,
): NavModule[] {
  return DASHBOARD_NAV.flatMap((module) => {
    const items = filterNavItems(module.items, user);
    return items.length > 0 ? [{ ...module, items }] : [];
  });
}

export function isNavModuleActive(
  pathname: string,
  module: NavModule,
): boolean {
  if (module.id === "products" && pathname === "/dashboard/gestao") {
    return true;
  }
  return module.items.some((item) => isNavItemActive(pathname, item));
}

export function getModuleForPath(
  pathname: string,
  user: NavVisibilityUser | null,
): NavModule | null {
  return (
    getDashboardModules(user).find((module) =>
      isNavModuleActive(pathname, module),
    ) ?? null
  );
}

export function getBottomNavModules(
  user: NavVisibilityUser | null,
): BottomNavModule[] {
  return getDashboardModules(user).map((module) => ({
    id: module.id,
    label: module.shortLabel,
    icon: module.icon,
    items: module.items,
  }));
}

export function isBottomNavModuleActive(
  pathname: string,
  module: BottomNavModule,
): boolean {
  return module.items.some((item) => isNavItemActive(pathname, item));
}
