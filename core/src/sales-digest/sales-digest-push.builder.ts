import type { NotificationTone } from "@prisma/client";
import { formatBRL } from "./sales-digest-email.builder";
import type {
  SalesDigestPushCopy,
  SalesDigestReportPayload,
} from "./sales-digest.types";

export function buildSalesDigestPushCopy(
  report: SalesDigestReportPayload,
  tone: NotificationTone,
): SalesDigestPushCopy {
  const revenue = formatBRL(report.consolidated.revenue);
  const contribution = formatBRL(report.consolidated.contributionProfit);
  const margin = `${report.consolidated.contributionMargin.toLocaleString(
    "pt-BR",
    { minimumFractionDigits: 1, maximumFractionDigits: 1 },
  )}%`;
  const delta = report.comparison?.revenuePct
    ? Number.parseFloat(report.comparison.revenuePct.replace("%", ""))
    : null;

  const title = resolveTitle(report, tone, delta);
  return {
    title,
    body:
      `Faturamento ${revenue} · Margem de Contribuição ` +
      `${contribution} (${margin}). ` +
      (tone === "CASUAL"
        ? "Toque pra ver como ficou."
        : "Toque para ver o resumo."),
  };
}

function resolveTitle(
  report: SalesDigestReportPayload,
  tone: NotificationTone,
  revenueDelta: number | null,
): string {
  const { slot, consolidated } = report;
  if (tone === "SERIOUS") {
    if (slot === "EVENING") return "Resumo de vendas do dia";
    if (revenueDelta !== null && revenueDelta >= 5) {
      return "Vendas de ontem ficaram acima do dia anterior";
    }
    if (revenueDelta !== null && revenueDelta <= -5) {
      return "Vendas de ontem ficaram abaixo do dia anterior";
    }
    return "Resumo das vendas de ontem";
  }

  const contributionInCents = Math.round(
    consolidated.contributionProfit * 100,
  );
  const hasSales = consolidated.orders > 0 && consolidated.revenue > 0;

  if (slot === "EVENING") {
    if (!hasSales) return "Opa... ainda não saiu venda hoje 👀";
    if (contributionInCents < 0) {
      return "Vish... até agora o dia tá no prejuízo, hein 😬";
    }
    if (contributionInCents === 0) {
      return "Eita... vendeu, mas o lucro não apareceu 👀";
    }
    return "Boa! Até agora o dia tá dando lucro 😎💰";
  }

  if (!hasSales) return "Ontem não saiu venda por aqui 👀";
  if (contributionInCents < 0) {
    return "Eita... ontem fechou no prejuízo 😬";
  }
  if (contributionInCents === 0) {
    return "Vish... ontem vendeu, mas não sobrou lucro 👀";
  }
  if (revenueDelta !== null && revenueDelta >= 20) {
    return "Olha só... ontem vendeu pra caramba, hein 🚀💰";
  }
  if (revenueDelta !== null && revenueDelta <= -5) {
    return "Ontem deu lucro, mas as vendas deram uma caída 👀";
  }
  return "Boa! Ontem fechou no lucro 😎💰";
}
