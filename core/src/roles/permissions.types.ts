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
  "dashboard" | "orders" | "products" | "ads" | "reports" | "financial";

export type PermissionModuleId =
  "dashboard" | "sales" | "products" | "management" | "ads" | "financial";

export type PermissionModule = {
  id: PermissionModuleId;
  label: string;
  screens: Array<{ key: PermissionScreen; label: string }>;
};

export type RolePermissions = Partial<
  Record<PermissionScreen | LegacyPermissionKey, ScreenPermission>
>;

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

export const ACCESS_WEIGHT: Record<ScreenAccess, number> = {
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
