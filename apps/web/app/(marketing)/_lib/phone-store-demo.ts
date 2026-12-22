/**
 * Demonstração "loja no bolso" da landing. Todos os valores são determinísticos e simulados:
 * não vêm de uma conta, de uma API ou de dados reais de clientes.
 */
export type PhoneDemoNotificationKind = "sale" | "shipping" | "campaign";

export type PhoneDemoNotification = {
  kind: PhoneDemoNotificationKind;
  title: string;
  detail: string;
};

export type PhoneDemoOrder = { product: string; revenueCents: number };

export type PhoneDemoPanel = {
  revenueCents: number;
  orders: number;
  marginCents: number;
  recentOrders: readonly PhoneDemoOrder[];
};

/** Ritmo pedido na issue: cerca de 1,5 s entre notificações e ciclo de 8 a 10 s. */
export const PHONE_DEMO_STEP_MS = 1500;
export const PHONE_DEMO_FIRST_AT_MS = 600;
export const PHONE_DEMO_CYCLE_MS = 9000;

const START_PANEL = {
  revenueCents: 428_000,
  orders: 31,
  marginCents: 102_720,
  recentOrders: [
    { product: "Caixa organizadora", revenueCents: 24_990 },
    { product: "Suporte de parede", revenueCents: 7_990 },
  ],
} as const satisfies PhoneDemoPanel;

const SALE = { product: "Kit de potes", revenueCents: 18_990, marginCents: 4_650 } as const;

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const percent = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Valores monetários da demonstração, sempre em BRL. */
export function formatDemoBrl(cents: number): string {
  return brl.format(cents / 100).replace(/\u00a0/g, " ");
}

export function formatDemoPercent(numeratorCents: number, denominatorCents: number): string {
  return `${percent.format((numeratorCents / denominatorCents) * 100)}%`;
}

export const PHONE_DEMO_NOTIFICATIONS: readonly PhoneDemoNotification[] = [
  {
    kind: "sale",
    title: "Nova venda",
    detail: `${SALE.product} · ${formatDemoBrl(SALE.revenueCents)} · margem ${formatDemoBrl(SALE.marginCents)} (${formatDemoPercent(SALE.marginCents, SALE.revenueCents)})`,
  },
  {
    kind: "shipping",
    title: "Frete alterado",
    detail: "Mercado Livre: de R$ 17,90 para R$ 21,90 por venda",
  },
  {
    kind: "campaign",
    title: "Campanha fora da meta",
    detail: "Acessórios: ACOS de ontem em 27,4%, meta de 25%",
  },
];

/** Estado do painel quando `visibleNotifications` notificações já chegaram; a venda soma ao painel uma vez. */
export function phoneDemoPanel(visibleNotifications: number): PhoneDemoPanel {
  if (visibleNotifications < 1) return START_PANEL;
  return {
    revenueCents: START_PANEL.revenueCents + SALE.revenueCents,
    orders: START_PANEL.orders + 1,
    marginCents: START_PANEL.marginCents + SALE.marginCents,
    recentOrders: [{ product: SALE.product, revenueCents: SALE.revenueCents }, ...START_PANEL.recentOrders.slice(0, 1)],
  };
}

/** Instantes, dentro de um ciclo, em que cada notificação aparece. */
export function phoneDemoSchedule(): number[] {
  return PHONE_DEMO_NOTIFICATIONS.map((_, index) => PHONE_DEMO_FIRST_AT_MS + index * PHONE_DEMO_STEP_MS);
}
