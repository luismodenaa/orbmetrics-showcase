import type { PermissionScreen } from "../../roles/permissions.types";

export const MCP_TOOL_NAMES = [
  "list_accounts",
  "get_sales_overview",
  "get_sales_trend",
  "get_top_products",
  "get_ads_overview",
  "list_ad_campaigns",
  "get_ad_campaign_detail",
  "get_ad_items_performance",
  "get_financial_dre",
  "list_financial_entries",
] as const;

export type McpToolName = (typeof MCP_TOOL_NAMES)[number];

export type McpToolGroup = "Contas" | "Vendas" | "Publicidade" | "Financeiro";

export interface McpToolDefinition {
  name: McpToolName;
  group: McpToolGroup;
  /** Every listed screen needs `read`; screens are independent (ads never implies DRE). */
  requiredScreens: PermissionScreen[];
}

/** Single source of truth shared by the transport allowlist and the management overview. */
export const MCP_TOOL_CATALOG: readonly McpToolDefinition[] = [
  { name: "list_accounts", group: "Contas", requiredScreens: [] },
  { name: "get_sales_overview", group: "Vendas", requiredScreens: ["dashboard.overview"] },
  { name: "get_sales_trend", group: "Vendas", requiredScreens: ["dashboard.overview"] },
  {
    name: "get_top_products",
    group: "Vendas",
    requiredScreens: ["dashboard.overview", "sales.analysis"],
  },
  { name: "get_ads_overview", group: "Publicidade", requiredScreens: ["ads.overview"] },
  { name: "list_ad_campaigns", group: "Publicidade", requiredScreens: ["ads.campaigns"] },
  { name: "get_ad_campaign_detail", group: "Publicidade", requiredScreens: ["ads.campaignDetail"] },
  { name: "get_ad_items_performance", group: "Publicidade", requiredScreens: ["ads.items"] },
  { name: "get_financial_dre", group: "Financeiro", requiredScreens: ["financial.dre"] },
  { name: "list_financial_entries", group: "Financeiro", requiredScreens: ["financial.entries"] },
];

export const MCP_FRESHNESS_DISCLAIMER =
  "A OrbMetrics sincroniza os dados de forma recorrente. Esta resposta usa os dados disponíveis na última sincronização ou apuração aplicável e não representa necessariamente o estado do marketplace em tempo real.";

export const MCP_LIMITS = {
  maxActiveConnectionsPerUser: 10,
  maxExpiryDays: 90,
  defaultExpiryDays: 30,
  maxAccountsPerConnection: 20,
  auditRetentionDays: 90,
  lastUsedWriteIntervalMs: 5 * 60_000,
} as const;
