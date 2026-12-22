import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import AdminBillingPage from "@/app/admin/(panel)/billing/page";
import { RolePermissionEditor } from "@/app/dashboard/equipe/_components/role-permission-editor";
import { NotificationPreferencesForm } from "@/app/dashboard/settings/_components/notification-preferences-form";
import { CustomerMcpSettings } from "@/app/dashboard/mcp/_components/customer-mcp-settings";
import { DiagnosticsContent, type DiagnosticsResult } from "@/app/dashboard/vendas/analise/diagnostico/_components/diagnostics-content";
import { ProductScenes } from "@/app/(marketing)/_components/sections/product-scenes";
import { HumanSupport } from "@/app/(marketing)/_components/sections/human-support";
import { LandingFinalCta } from "@/app/(marketing)/_components/sections/landing-final-cta";
import { LandingHero } from "@/app/(marketing)/_components/sections/landing-hero";
import { MobileStore } from "@/app/(marketing)/_components/sections/mobile-store";
import { SellerJourney } from "@/app/(marketing)/_components/sections/seller-journey";
import { PricingCards } from "@/app/(marketing)/_components/sections/pricing-cards";
import { PricingPlansClient } from "@/app/pricing/_components/pricing-plans-client";
import { CookieConsentContextProvider } from "@/components/cookie-consent/cookie-consent-context";
import { SubscriptionManagement, type SubscriptionManagementOverview } from "@/app/dashboard/subscription/_components/subscription-management";
import { OrderQuotaPreparing } from "@/app/dashboard/_components/order-quota-preparing";
import { SalesAnalysisTable } from "@/app/dashboard/vendas/analise/_components/sales-analysis-table";
import { SalesAbcTab } from "@/app/dashboard/vendas/analise/_components/sales-abc-tab";
import { salesReferenceItems, abcReferenceItems } from "./sales-reference-data";
import type { RolePermissions } from "@/lib/types/team";
import "@fontsource-variable/archivo";
import "@/app/globals.css";

type NotificationPreferences = {
  promotionInviteNotificationsEnabled: boolean;
  salePushNotificationsEnabled: boolean;
  saleNotificationValue: "GROSS_AMOUNT" | "CONTRIBUTION_MARGIN";
  notificationTone: "SERIOUS" | "CASUAL";
};

const params = new URLSearchParams(window.location.search);
const component = params.get("component") ?? "notifications";
const theme = params.get("theme") === "dark" ? "dark" : "light";
const state = params.get("state") ?? "new";
const mcpHasExistingConnection = ["existing", "plan-insufficient", "revocation-success", "revocation-error"].includes(state);
const mobileFrame = params.get("frame") === "mobile";

document.documentElement.classList.toggle("dark", theme === "dark");
document.documentElement.style.setProperty("--font-archivo", "'Archivo Variable'");

let preferences: NotificationPreferences = {
  promotionInviteNotificationsEnabled: true,
  salePushNotificationsEnabled: true,
  saleNotificationValue:
    state === "existing" ? "CONTRIBUTION_MARGIN" : "GROSS_AMOUNT",
  notificationTone: state === "existing" ? "CASUAL" : "SERIOUS",
};

type PreviewConnection = {
  id: string;
  name: string;
  status: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  tokenHint: string;
  accounts: { id: string; marketplace: string; label: string }[];
  owner: null;
};

let mcpConnections: PreviewConnection[] = mcpHasExistingConnection ? [{
  id: "preview-connection-1", name: "Claude Code no notebook", status: "ACTIVE",
  createdAt: "2026-11-01T12:00:00.000Z", expiresAt: "2026-12-01T12:00:00.000Z",
  revokedAt: null, lastUsedAt: "2026-11-07T18:00:00.000Z", tokenHint: "omcp_preview…",
  accounts: [{ id: "conta-demo", marketplace: "MERCADO_LIVRE", label: "Loja demonstração" }], owner: null,
}] : [];

window.fetch = async (input, init) => {
  if (component === "admin-billing" && String(input).startsWith("/api/admin/billing")) {
    const path = String(input);
    const date = "2026-11-12T14:00:00.000Z";
    const row = {
      status: "EXPIRED", billingInterval: "MONTHLY", hasAccessNow: true, manualAccess: null,
      lastPaymentAt: null, entitlementEndsAt: null, paymentMethod: null,
      caktoLastOrderId: null, caktoSubscriptionId: null, checkoutReference: null, caktoCustomerEmail: null,
    };
    const body = path.includes("/cakto/webhooks") ? {
      page: 1, hasNextPage: false, events: [
        { id: "evento-demo-1", eventType: "purchase_approved", orderId: "pedido-demo-1", subscriptionId: "assinatura-demo-1",
          status: "failed", attempts: 2, nextAttemptAt: date, receivedAt: date, updatedAt: date, diagnosis: "Cakto indisponível" },
        { id: "evento-demo-2", eventType: "subscription_renewed", status: "processing", stalled: true, attempts: 1, receivedAt: date, updatedAt: date },
      ],
    } : {
      billingMode: "PAID", automation: { gatewayConfigured: true, autoRefundEnabled: true, refundGraceMinutes: 30 },
      summary: { totalSubscriptions: 2, entitledUsers: 2, usersWithPayment: 1, orphanStatuses: {} },
      subscriptions: [
        { ...row, id: "assinatura-demo-1", userId: "demo-1", userName: "Conta Free", userEmail: "free@example.test", plan: "PRO",
          accessPlan: "FREE", termsVersion: "V2", entitlementSource: "FREE", productAccessAllowed: false, orderQuota: { limit: 50, used: 51, blocked: true } },
        { ...row, id: "assinatura-demo-2", userId: "demo-2", userName: "Conta legada", userEmail: "legado@example.test",
          status: "ACTIVE", plan: "START", accessPlan: "START", termsVersion: "LEGACY", entitlementSource: "CAKTO",
          productAccessAllowed: true, entitlementEndsAt: "2026-12-12T14:00:00.000Z", orderQuota: { limit: null }, lastPaymentAt: date },
      ],
      orphanPayments: [], page: 1, pageSize: 25, total: 2,
    };
    return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
  }
  if (String(input) === "/api/mcp-connections/overview") {
    if (component === "customer-mcp" && state === "loading") return new Promise<Response>(() => {});
    if (component === "customer-mcp" && state === "error") {
      return new Response(JSON.stringify({ message: "Falha simulada ao carregar a disponibilidade." }), { status: 503, headers: { "Content-Type": "application/json" } });
    }
    const tools = [
      { name: "list_accounts", group: "Contas", requiredPermissions: [] },
      { name: "get_sales_overview", group: "Vendas", requiredPermissions: ["dashboard.overview"] },
      { name: "get_sales_trend", group: "Vendas", requiredPermissions: ["dashboard.overview"] },
      { name: "get_top_products", group: "Vendas", requiredPermissions: ["dashboard.overview", "sales.analysis"] },
      { name: "get_ads_overview", group: "Publicidade", requiredPermissions: ["ads.overview"] },
      { name: "list_ad_campaigns", group: "Publicidade", requiredPermissions: ["ads.campaigns"] },
      { name: "get_ad_campaign_detail", group: "Publicidade", requiredPermissions: ["ads.campaignDetail"] },
      { name: "get_ad_items_performance", group: "Publicidade", requiredPermissions: ["ads.items"] },
      { name: "get_financial_dre", group: "Financeiro", requiredPermissions: ["financial.dre"] },
      { name: "list_financial_entries", group: "Financeiro", requiredPermissions: ["financial.entries"] },
    ];
    const permissionDenied = component === "customer-mcp" && state === "permission-insufficient";
    const eligible = !(component === "customer-mcp" && state === "plan-insufficient");
    return new Response(JSON.stringify({
      eligible, ineligibleReason: eligible ? null : "PLAN_REQUIRED",
      entitlement: { plan: "PRO", source: "PAID", endsAt: "2026-12-01T00:00:00.000Z" },
      isMember: false, ownerName: null, endpointUrl: component === "customer-mcp" && state === "endpoint-unavailable" ? null : "https://mcp.example.test/mcp",
      limits: { maxActiveConnections: 10, maxExpiryDays: 90, defaultExpiryDays: 30, maxAccounts: 20 },
      tools: tools.map((tool) => ({ ...tool, allowed: permissionDenied ? tool.requiredPermissions.length === 0 : true })),
      accounts: [{ id: "conta-demo", marketplace: "MERCADO_LIVRE", label: "Loja demonstração" }],
      canRevokeTeamConnections: true,
      copy: {
        freshness: "A OrbMetrics sincroniza os dados de forma recorrente. Esta resposta usa os dados disponíveis na última sincronização ou apuração aplicável e não representa necessariamente o estado do marketplace em tempo real.",
        revocation: "Revogar interrompe novas consultas imediatamente.",
      },
    }), { headers: { "Content-Type": "application/json" } });
  }
  if (String(input).startsWith("/api/mcp-connections?")) {
    if (component === "customer-mcp" && state === "error") {
      return new Response(JSON.stringify({ message: "Falha simulada ao carregar conexões." }), { status: 503, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ items: mcpConnections }), { headers: { "Content-Type": "application/json" } });
  }
  if (String(input) === "/api/mcp-connections" && init?.method === "POST") {
    const connection = {
      id: "preview-created", name: "Conexão de preview", status: "ACTIVE",
      createdAt: "2026-11-07T18:00:00.000Z", expiresAt: "2026-12-07T18:00:00.000Z",
      revokedAt: null, lastUsedAt: null, tokenHint: "omcp_preview…",
      accounts: [{ id: "conta-demo", marketplace: "MERCADO_LIVRE", label: "Loja demonstração" }], owner: null,
    };
    mcpConnections = [connection, ...mcpConnections];
    return new Response(JSON.stringify({ connection, token: "omcp_preview-only-not-a-real-token" }), { status: 201, headers: { "Content-Type": "application/json" } });
  }
  if (String(input).startsWith("/api/mcp-connections/") && init?.method === "DELETE") {
    if (component === "customer-mcp" && state === "revocation-error") {
      return new Response(JSON.stringify({ message: "Falha simulada ao revogar a conexão." }), { status: 503, headers: { "Content-Type": "application/json" } });
    }
    const id = String(input).split("/").pop();
    mcpConnections = mcpConnections.map((connection) => connection.id === id ? { ...connection, status: "REVOKED", revokedAt: "2026-11-08T12:00:00.000Z" } : connection);
    return new Response(null, { status: 204 });
  }
  if (String(input) === "/api/companies") {
    return new Response(JSON.stringify([{ id: "empresa-demo", name: "Empresa demonstração", marketplaceAccounts: [{ id: "conta-demo", companyId: "empresa-demo", marketplace: "MERCADO_LIVRE", sellerName: "Loja demonstração", externalId: "MLB-DEMO", isActive: true }] }]), { headers: { "Content-Type": "application/json" } });
  }
  if (String(input) !== "/api/users/me/notification-preferences") {
    throw new Error("O preview visual não permite chamadas externas.");
  }
  if (init?.method === "PATCH") {
    preferences = { ...preferences, ...JSON.parse(String(init.body)) };
  }
  return new Response(JSON.stringify(preferences), {
    headers: { "Content-Type": "application/json" },
  });
};

const existingPermissions: RolePermissions = {
  "dashboard.overview": { access: "none" },
  "sales.orders": { access: "write" },
  "sales.analysis": { access: "read" },
};

function RolesPreview() {
  const [permissions, setPermissions] = useState<RolePermissions>(
    state === "existing" ? existingPermissions : {},
  );
  return (
    <RolePermissionEditor permissions={permissions} onChange={setPermissions} />
  );
}

const noConsent = {
  ready: true, consent: null, config: null, marketingTrackingAllowed: false,
  openCookiePreferences: () => undefined, navigatePricingWithMarketing: () => undefined,
};

/** Estados sintéticos da assinatura (sem API, auth ou dados reais) para validar Free, cota e medição em preparo. */
function previewSubscription(): SubscriptionManagementOverview {
  const resetsAt = "2026-12-01T03:00:00.000Z";
  const quota = (limit: number | null, used: number | null, extra: Partial<NonNullable<SubscriptionManagementOverview["orderQuota"]>> = {}): NonNullable<SubscriptionManagementOverview["orderQuota"]> => ({
    limit, used, remaining: limit !== null && used !== null ? Math.max(0, limit - used) : null,
    periodKey: "2026-11", resetsAt, metering: limit === null ? "NOT_ACTIVE" : used === null ? "NOT_READY" : "ACTIVE",
    blocked: false, unavailable: false, ...extra,
  });
  const base: SubscriptionManagementOverview = {
    allowed: true, billingMode: "PAID", paidModeActivatedAt: "2026-10-01T12:00:00.000Z", plan: "START", accessPlan: "FREE",
    billingInterval: "MONTHLY", status: "EXPIRED", trialStartedAt: "2026-10-15T12:00:00.000Z", trialEndsAt: "2026-10-30T12:00:00.000Z",
    accessEndsAt: null, daysRemaining: 0, entitlementSource: "FREE", productAccessAllowed: true, collectionAllowed: true, termsVersion: "V2",
    orderQuota: quota(50, 12), manualAccess: null, affiliateCode: null, paymentMethod: null, lastPaymentAt: null, canceledAt: null,
    checkoutConfiguredOptions: [{ plan: "START", billingInterval: "MONTHLY" }, { plan: "PRO", billingInterval: "MONTHLY" }, { plan: "SCALE", billingInterval: "MONTHLY" }],
    hasCaktoSubscription: false, providerManagementConfigured: true, providerSyncError: false, providerSubscription: null, billingCycles: [],
    timezone: "America/Sao_Paulo", isMember: false, ownerName: null,
  };
  const paid = { plan: "START" as const, accessPlan: "START" as const, status: "ACTIVE", entitlementSource: "CAKTO" as const, accessEndsAt: "2026-12-10T12:00:00.000Z", hasCaktoSubscription: true, lastPaymentAt: "2026-11-10T12:00:00.000Z", paymentMethod: "credit_card" };
  if (state === "free-near") return { ...base, orderQuota: quota(50, 49) };
  if (state === "free-limit") return { ...base, orderQuota: quota(50, 50) };
  if (state === "exceeded") return { ...base, productAccessAllowed: false, orderQuota: quota(50, 51, { blocked: true }) };
  if (state === "preparing") return { ...base, productAccessAllowed: false, orderQuota: quota(50, null, { unavailable: true }) };
  if (state === "start-v2") return { ...base, ...paid, orderQuota: quota(200, 140) };
  if (state === "legacy") return { ...base, ...paid, termsVersion: "LEGACY", orderQuota: quota(null, null) };
  if (state === "scale") return { ...base, ...paid, plan: "SCALE", accessPlan: "SCALE", orderQuota: quota(null, null) };
  return base;
}

function Preview() {
  if (component === "admin-billing") return (
    <main className="min-h-screen bg-[#0b1115] px-6 py-8 text-white">
      <p className="mb-4 text-sm text-[#8ca0ab]">Preview local com dados simulados</p>
      <AdminBillingPage />
    </main>
  );
  if (component === "landing-hero") return <main className="orb-landing dark bg-background"><LandingHero plansV2Available={state !== "legacy"} /></main>;
  if (component === "plans-landing") return <CookieConsentContextProvider value={noConsent}><main className="orb-landing dark bg-background"><PricingCards plansV2Available={state !== "legacy"} /></main></CookieConsentContextProvider>;
  if (component === "plans-pricing") return <CookieConsentContextProvider value={noConsent}><main className="orb-public orb-editorial-surface dark min-h-screen bg-background text-foreground"><PricingPlansClient plansV2Available={state !== "legacy"} /></main></CookieConsentContextProvider>;
  if (component === "subscription") return <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-8"><div className="mx-auto max-w-5xl"><SubscriptionManagement initialOverview={previewSubscription()} /></div></main>;
  if (component === "quota-preparing") return <main className="min-h-screen bg-background text-foreground"><OrderQuotaPreparing onRetry={() => undefined} /></main>;
  if (component === "landing-scenes") return <main className="orb-landing dark"><ProductScenes /></main>;
  if (component === "landing-complement") return <main className="orb-landing dark"><HumanSupport /><SellerJourney /><MobileStore /><LandingFinalCta /></main>;
  const diagnostics: DiagnosticsResult = {
    items: [
      { marketplaceAccountId: "conta-demo", externalId: "MLB-EXEMPLO-101", title: "Luminária de mesa articulada, preto fosco", thumbnail: null, availableQty: 24, permalink: null, kind: "visits_without_sales", visits: 438, soldQty: 0, ordersCount: 0, ordersPerVisitPercent: 0, unitsPerVisitPercent: 0, measuredDays: 7, coverageDays: 7, analysisDateFrom: "2026-10-04" },
      { marketplaceAccountId: "conta-demo", externalId: "MLB-EXEMPLO-102", title: "Organizador modular para escritório", thumbnail: null, availableQty: 18, permalink: null, kind: "low_conversion", visits: 312, soldQty: 2, ordersCount: 2, ordersPerVisitPercent: 0.64, unitsPerVisitPercent: 0.64, measuredDays: 7, coverageDays: 7, analysisDateFrom: "2026-10-04" },
      { marketplaceAccountId: "conta-demo", externalId: "MLB-EXEMPLO-103", title: "Suporte de parede para livros e plantas", thumbnail: null, availableQty: 15, permalink: null, kind: "insufficient_data", visits: null, measuredVisits: 81, soldQty: 1, ordersCount: null, ordersPerVisitPercent: null, unitsPerVisitPercent: null, measuredDays: 3, coverageDays: 7, analysisDateFrom: "2026-10-04" },
      { marketplaceAccountId: "conta-demo", externalId: "MLB-EXEMPLO-104", title: "Luminária de leitura com presilha", thumbnail: null, availableQty: 12, permalink: null, kind: "low_traffic_high_conversion", visits: 48, soldQty: 5, ordersCount: 4, ordersPerVisitPercent: 8.33, unitsPerVisitPercent: 10.42, measuredDays: 7, coverageDays: 7, analysisDateFrom: "2026-10-04", benchmark: { maximumVisits: 61, conversionPercentile: 3.1 } },
    ],
    total: 4, page: 1, totalPages: 1, dateFrom: "2026-10-04", dateTo: "2026-10-10", analysisDateTo: "2026-10-10", consolidatedThrough: "2026-10-10", includesToday: false, measuredAt: "2026-10-12T10:30:00.000Z", benchmarkRequired: false,
    counts: { visits_without_sales: 1, zero_visits_zero_sales: 0, low_conversion: 1, low_traffic_high_conversion: 1, insufficient_data: 1, out_of_stock: 0, no_issue: 0 },
    withSalesCount: 3,
  };
  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-8 sm:py-12">
      <div className={component === "customer-mcp" ? "w-full space-y-5" : "mx-auto max-w-5xl space-y-8"}>
        <header className={component === "customer-mcp" ? "space-y-1" : "space-y-2 border-b border-border pb-6"}>
          <h1 className="text-2xl font-semibold">
            {component === "sales-reference" ? "Análise de Vendas" : component === "abc-reference" ? "Curva ABC" : component === "roles" ? "Editar função" : component === "diagnostics" ? "Diagnóstico de anúncios" : component === "customer-mcp" ? "Conexões MCP" : "Notificações"}
          </h1>
          <p className="text-sm text-muted-foreground">
            Preview local com dados simulados, sem autenticação ou API.
          </p>
        </header>
        {component === "customer-mcp" ? <CustomerMcpSettings /> : component === "sales-reference" ? <SalesAnalysisTable items={salesReferenceItems} totalRevenue={10000} total={5} page={1} totalPages={1} loading={false} /> : component === "abc-reference" ? <SalesAbcTab items={abcReferenceItems} /> : component === "diagnostics" ? <DiagnosticsContent result={state === "new" ? { ...diagnostics, items: [], total: 0 } : diagnostics} /> : component === "roles" ? (
          <RolesPreview />
        ) : (
          <NotificationPreferencesForm />
        )}
      </div>
    </main>
  );
}

const mount = document.getElementById("root");
if (!mount) throw new Error("Elemento root ausente no preview visual.");
const root = createRoot(mount);
if (mobileFrame) {
  const innerParams = new URLSearchParams(params);
  innerParams.delete("frame");
  root.render(
    <div className="flex min-h-screen justify-center bg-background py-6">
      <iframe
        title="Preview mobile em 390 pixels"
        src={`/?${innerParams.toString()}`}
        width="390"
        height={component === "roles" ? "1900" : component === "diagnostics" ? "1700" : component === "customer-mcp" ? "1900" : "1100"}
        className="max-w-full border-0"
      />
    </div>,
  );
} else {
  root.render(
    <StrictMode>
      <Preview />
    </StrictMode>,
  );
}
