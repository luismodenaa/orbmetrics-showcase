import type { Marketplace } from "@prisma/client";
import { wrapOrbmetricsEmail } from "../notifications/email-layout.builder";

export interface DigestAgg {
  revenue: number;
  orders: number;
  units: number;
  cancelled: number;
  visits: number;
  adSpend: number;
  grossProfit: number;
  contributionProfit: number;
  contributionMargin: number;
  avgTicket: number;
}

export interface HourBucket {
  hour: number;
  orderCount: number;
  revenue: number;
}

export interface DigestAccountAgg {
  marketplaceAccountId: string;
  label: string;
  marketplace: Marketplace;
  agg: DigestAgg;
}

const BRAND = "#6366f1";
const BRAND_LIGHT = "#eef2ff";
const TEXT = "#111827";
const MUTED = "#6b7280";
const BORDER = "#e5e7eb";
const SUCCESS = "#059669";
const DANGER = "#dc2626";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatBRL(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatCompactNumber(value: number): string {
  return new Intl.NumberFormat("pt-BR").format(value);
}

export function marketplaceLabel(mp: Marketplace): string {
  switch (mp) {
    case "MERCADO_LIVRE":
      return "Mercado Livre";
    case "SHOPEE":
      return "Shopee";
    case "AMAZON":
      return "Amazon";
    case "MAGALU":
      return "Magalu";
    default:
      return mp;
  }
}

export function pctDelta(curr: number, prev: number): string | null {
  if (prev <= 0) return null;
  const d = ((curr - prev) / prev) * 100;
  const sign = d > 0 ? "+" : "";
  return `${sign}${d.toFixed(1)}%`;
}

function frontendUrl(): string {
  return (process.env.FRONTEND_URL ?? "https://orbmetrics.example").replace(
    /\/+$/,
    "",
  );
}

function dashboardUrl(): string {
  return `${frontendUrl()}/dashboard`;
}

function settingsParametrizacoesUrl(): string {
  return `${frontendUrl()}/dashboard/settings?tab=parametrizacoes`;
}

function deltaBadgeHtml(label: string, pct: string | null): string {
  if (pct == null) {
    return `
      <td width="50%" style="padding:4px">
        <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border-radius:8px;border:1px solid ${BORDER}">
          <tr><td style="padding:10px 12px">
            <p style="margin:0;font-size:11px;color:${MUTED};text-transform:uppercase;letter-spacing:0.04em">${label}</p>
            <p style="margin:4px 0 0;font-size:13px;color:${MUTED}">Sem base anterior</p>
          </td></tr>
        </table>
      </td>`;
  }
  const n = parseFloat(pct);
  const color = n > 0 ? SUCCESS : n < 0 ? DANGER : MUTED;
  const arrow = n > 0 ? "↑" : n < 0 ? "↓" : "→";
  return `
    <td width="50%" style="padding:4px">
      <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border-radius:8px;border:1px solid ${BORDER}">
        <tr><td style="padding:10px 12px">
          <p style="margin:0;font-size:11px;color:${MUTED};text-transform:uppercase;letter-spacing:0.04em">${label}</p>
          <p style="margin:4px 0 0;font-size:18px;font-weight:700;color:${color}">${arrow} ${pct}</p>
        </td></tr>
      </table>
    </td>`;
}

function heroKpiCell(label: string, value: string, accent = false): string {
  const bg = accent ? BRAND_LIGHT : "#f9fafb";
  const valueColor = accent ? BRAND : TEXT;
  return `
    <td width="50%" style="padding:4px;vertical-align:top">
      <table width="100%" cellpadding="0" cellspacing="0" style="background:${bg};border-radius:10px;border:1px solid ${BORDER}">
        <tr><td style="padding:14px 12px">
          <p style="margin:0;font-size:11px;color:${MUTED};text-transform:uppercase;letter-spacing:0.05em;font-weight:600">${label}</p>
          <p style="margin:6px 0 0;font-size:22px;font-weight:700;color:${valueColor};line-height:1.2">${value}</p>
        </td></tr>
      </table>
    </td>`;
}

function heroKpisHtml(agg: DigestAgg): string {
  return `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 4px;border-collapse:collapse">
      <tr>
        ${heroKpiCell("Faturamento Bruto", formatBRL(agg.revenue), true)}
        ${heroKpiCell("Pedidos", formatCompactNumber(agg.orders))}
      </tr>
      <tr>
        ${heroKpiCell("Ticket médio", formatBRL(agg.avgTicket))}
        ${heroKpiCell(
          "Margem de Contribuição",
          `${formatBRL(agg.contributionProfit)} (${agg.contributionMargin.toFixed(1)}%)`,
        )}
      </tr>
    </table>`;
}

function secondaryMetricsHtml(
  agg: DigestAgg,
  options: { includeVisits?: boolean } = {},
): string {
  const { includeVisits = true } = options;
  const rows: Array<[string, string]> = [
    ["Unidades vendidas", formatCompactNumber(agg.units)],
    ["Pedidos cancelados", formatCompactNumber(agg.cancelled)],
    ...(includeVisits ? [["Visitas", formatCompactNumber(agg.visits)] as [string, string]] : []),
    ["Investimento em ads", formatBRL(agg.adSpend)],
  ];
  const trs = rows
    .map(
      ([label, val]) => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid #f3f4f6;color:${MUTED};font-size:13px">${label}</td>
        <td align="right" style="padding:10px 0;border-bottom:1px solid #f3f4f6;font-size:13px;font-weight:600;color:${TEXT}">${val}</td>
      </tr>`,
    )
    .join("");
  return `
    <p style="margin:20px 0 8px;font-size:13px;font-weight:600;color:#374151">Detalhes do dia</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${trs}</table>`;
}

function comparisonRowHtml(delta?: {
  comparisonDayLabel: string;
  revenuePct: string | null;
  ordersPct: string | null;
}): string {
  if (!delta || (delta.revenuePct == null && delta.ordersPct == null)) return "";
  return `
    <p style="margin:20px 0 8px;font-size:13px;font-weight:600;color:#374151">Comparado com o dia anterior (${delta.comparisonDayLabel})</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
      <tr>
        ${deltaBadgeHtml("Faturamento Bruto", delta.revenuePct)}
        ${deltaBadgeHtml("Pedidos", delta.ordersPct)}
      </tr>
    </table>`;
}

function accountBlocksHtml(accounts: readonly DigestAccountAgg[]): string {
  if (accounts.length === 0) return "";
  let blocks = "";
  for (const account of accounts) {
    const { agg } = account;
    blocks += `
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;background:#f9fafb;border-radius:10px;border:1px solid ${BORDER}">
        <tr><td style="padding:14px 16px">
          <p style="margin:0 0 2px;font-size:13px;font-weight:600;color:${TEXT}">${escapeHtml(account.label)}</p>
          <p style="margin:0 0 10px;font-size:11px;color:${MUTED}">${marketplaceLabel(account.marketplace)}</p>
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td width="50%" style="padding:0 8px 10px 0">
                <p style="margin:0;font-size:10px;color:${MUTED}">Faturamento</p>
                <p style="margin:4px 0 0;font-size:15px;font-weight:700;color:${TEXT}">${formatBRL(agg.revenue)}</p>
              </td>
              <td width="50%" style="padding:0 0 10px 8px">
                <p style="margin:0;font-size:10px;color:${MUTED}">Pedidos</p>
                <p style="margin:4px 0 0;font-size:15px;font-weight:700;color:${TEXT}">${agg.orders}</p>
              </td>
            </tr>
            <tr>
              <td width="50%" style="padding:0 8px 0 0">
                <p style="margin:0;font-size:10px;color:${MUTED}">Ticket</p>
                <p style="margin:4px 0 0;font-size:15px;font-weight:700;color:${TEXT}">${formatBRL(agg.avgTicket)}</p>
              </td>
              <td width="50%" style="padding:0 0 0 8px">
                <p style="margin:0;font-size:10px;color:${MUTED}">Margem de Contribuição</p>
                <p style="margin:4px 0 0;font-size:15px;font-weight:700;color:${TEXT}">${formatBRL(agg.contributionProfit)} (${agg.contributionMargin.toFixed(1)}%)</p>
              </td>
            </tr>
          </table>
        </td></tr>
      </table>`;
  }
  return `
    <p style="margin:20px 0 8px;font-size:13px;font-weight:600;color:#374151">Por conta conectada</p>
    ${blocks}`;
}

/** Gráfico de barras em tabela — compatível com Gmail, Outlook e Apple Mail. */
export function buildHourBarChartHtml(buckets: readonly HourBucket[]): string {
  const maxCount = Math.max(...buckets.map((b) => b.orderCount), 1);
  const chartHeight = 72;
  const barCells = buckets
    .map((b) => {
      const h = b.orderCount > 0 ? Math.max(4, Math.round((b.orderCount / maxCount) * chartHeight)) : 2;
      const fill = b.orderCount > 0 ? BRAND : "#e5e7eb";
      const spacer = chartHeight - h;
      return `
        <td width="4.16%" valign="bottom" style="vertical-align:bottom;padding:0 1px">
          <table width="100%" cellpadding="0" cellspacing="0" style="height:${chartHeight}px">
            <tr><td height="${spacer}" style="font-size:0;line-height:0">&nbsp;</td></tr>
            <tr><td height="${h}" bgcolor="${fill}" style="background-color:${fill};font-size:0;line-height:0">&nbsp;</td></tr>
          </table>
        </td>`;
    })
    .join("");

  const labelHours = [0, 6, 12, 18, 23];
  const labelCells = buckets
    .map((b, i) => {
      const show = labelHours.includes(b.hour);
      const text = show ? `${String(b.hour).padStart(2, "0")}h` : "";
      return `
        <td width="4.16%" align="center" style="padding:6px 0 0;font-size:9px;color:${MUTED};font-family:system-ui,sans-serif">
          ${text}
        </td>`;
    })
    .join("");

  const totalOrders = buckets.reduce((s, b) => s + b.orderCount, 0);

  return `
    <p style="margin:20px 0 8px;font-size:13px;font-weight:600;color:#374151">Pedidos ao longo do dia</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#fafafa;border-radius:10px;border:1px solid ${BORDER}">
      <tr><td style="padding:16px 12px 8px">
        <p style="margin:0 0 12px;font-size:12px;color:${MUTED}">${totalOrders} pedido(s) no período</p>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
          <tr>${barCells}</tr>
          <tr>${labelCells}</tr>
        </table>
      </td></tr>
    </table>`;
}

function topHoursHtml(buckets: readonly HourBucket[]): string {
  const sorted = [...buckets]
    .filter((b) => b.orderCount > 0)
    .sort((a, b) => b.orderCount - a.orderCount)
    .slice(0, 3);

  if (sorted.length === 0) {
    return `
      <p style="margin:16px 0 0;font-size:13px;color:${MUTED};text-align:center;padding:12px;background:#f9fafb;border-radius:8px">
        Nenhum pedido registrado neste período.
      </p>`;
  }

  const medals = ["🥇", "🥈", "🥉"];
  const cards = sorted
    .map((b, i) => {
      const medal = medals[i] ?? "•";
      return `
        <td width="33%" style="padding:4px;vertical-align:top">
          <table width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND_LIGHT};border-radius:10px;border:1px solid #c7d2fe">
            <tr><td style="padding:12px 10px;text-align:center">
              <p style="margin:0;font-size:20px;line-height:1">${medal}</p>
              <p style="margin:6px 0 0;font-size:16px;font-weight:700;color:${BRAND}">${String(b.hour).padStart(2, "0")}h</p>
              <p style="margin:4px 0 0;font-size:12px;color:${MUTED}">${b.orderCount} pedido${b.orderCount === 1 ? "" : "s"}</p>
              <p style="margin:6px 0 0;font-size:13px;font-weight:600;color:${TEXT}">${formatBRL(b.revenue)}</p>
            </td></tr>
          </table>
        </td>`;
    })
    .join("");

  return `
    <p style="margin:16px 0 8px;font-size:13px;font-weight:600;color:#374151">Horários com mais vendas</p>
    <table width="100%" cellpadding="0" cellspacing="0"><tr>${cards}</tr></table>`;
}

function ctaButtonHtml(): string {
  const url = dashboardUrl();
  return `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 0">
      <tr><td align="center">
        <a href="${url}" style="display:inline-block;padding:14px 32px;background:${BRAND};color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600">
          Abrir painel
        </a>
      </td></tr>
    </table>`;
}

function salesDigestFooterHtml(): string {
  return `
              Resumo automático — <a href="${settingsParametrizacoesUrl()}" style="color:${BRAND};text-decoration:none;font-weight:600">Alterar Configuração</a>.<br>
              OrbMetrics · <a href="https://orbmetrics.example" style="color:#9ca3af;text-decoration:none">orbmetrics.example</a>`;
}

export interface MorningDigestEmailParams {
  name: string;
  reportDayLabel: string;
  consolidated: DigestAgg;
  prevDayDelta?: {
    comparisonDayLabel: string;
    revenuePct: string | null;
    ordersPct: string | null;
  };
  accounts: DigestAccountAgg[];
  hourlyBuckets: HourBucket[];
}

export function buildMorningDigestEmail(params: MorningDigestEmailParams): {
  subject: string;
  html: string;
} {
  const inner = `
    <h1 style="margin:0 0 4px;font-size:22px;color:${TEXT};font-weight:700">Olá, ${escapeHtml(params.name)} 👋</h1>
    <p style="margin:0 0 20px;color:${MUTED};font-size:15px;line-height:1.5">
      Resumo de <strong style="color:${TEXT}">${params.reportDayLabel}</strong>
    </p>
    ${heroKpisHtml(params.consolidated)}
    ${comparisonRowHtml(params.prevDayDelta)}
    ${secondaryMetricsHtml(params.consolidated)}
    ${accountBlocksHtml(params.accounts)}
    ${buildHourBarChartHtml(params.hourlyBuckets)}
    ${topHoursHtml(params.hourlyBuckets)}
    ${ctaButtonHtml()}
  `;

  return {
    subject: `📊 Resumo de vendas — ${params.reportDayLabel}`,
    html: wrapOrbmetricsEmail(inner, { footerHtml: salesDigestFooterHtml() }),
  };
}

export interface EveningDigestEmailParams {
  name: string;
  reportDayLabel: string;
  consolidated: DigestAgg;
  accounts: DigestAccountAgg[];
  hourlyBuckets: HourBucket[];
}

export function buildEveningDigestEmail(params: EveningDigestEmailParams): {
  subject: string;
  html: string;
} {
  const inner = `
    <h1 style="margin:0 0 4px;font-size:22px;color:${TEXT};font-weight:700">Olá, ${escapeHtml(params.name)} 👋</h1>
    <p style="margin:0 0 20px;color:${MUTED};font-size:15px;line-height:1.5">
      Seu dia até agora — <strong style="color:${TEXT}">${params.reportDayLabel}</strong>
    </p>
    ${heroKpisHtml(params.consolidated)}
    ${secondaryMetricsHtml(params.consolidated, { includeVisits: false })}
    ${accountBlocksHtml(params.accounts)}
    ${buildHourBarChartHtml(params.hourlyBuckets)}
    ${topHoursHtml(params.hourlyBuckets)}
    ${ctaButtonHtml()}
  `;

  return {
    subject: `📈 Seu dia até agora — ${params.reportDayLabel}`,
    html: wrapOrbmetricsEmail(inner, { footerHtml: salesDigestFooterHtml() }),
  };
}
