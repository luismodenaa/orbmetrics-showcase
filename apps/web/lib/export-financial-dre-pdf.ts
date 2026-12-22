import type { DreLine, DreResponse } from "@/lib/types/financial";

const MONTH_ABBR_PT = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
] as const;

/** Ex.: `2026-04` → `abr de 2026` */
export function formatDreMonthKeyForPdf(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return monthKey;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return monthKey;
  return `${MONTH_ABBR_PT[month - 1]} de ${year}`;
}

function flattenLines(lines: DreLine[]): DreLine[] {
  return lines.flatMap((line) => [line, ...(line.children ?? [])]);
}

export async function exportFinancialDrePdf(options: {
  periodKey: string;
  periodLabel?: string;
  data: DreResponse;
}): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF({ orientation: "p", unit: "mm", format: "a4" });

  doc.setFontSize(14);
  doc.text("DRE — Demonstrativo de Resultado", 14, 16);
  doc.setFontSize(10);
  doc.setTextColor(80, 80, 80);
  doc.text(
    `Período de referência: ${options.periodLabel ?? formatDreMonthKeyForPdf(options.periodKey)}`,
    14,
    24,
  );
  const generatedAt = new Date().toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
  doc.text(`Gerado em: ${generatedAt}`, 14, 30);
  doc.setTextColor(0, 0, 0);

  const lines = flattenLines(options.data.lines);
  const body = lines.map((line) => {
    const pad = "  ".repeat(Math.min(line.level, 4));
    return [
      `${pad}${line.label}`,
      (line.amount ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
      `${(line.percentOfRevenue ?? 0).toFixed(1)}%`,
    ];
  });

  autoTable(doc, {
    startY: 36,
    head: [["Descrição", "Total", "% receita"]],
    body,
    styles: { fontSize: 8, cellPadding: 1.5 },
    headStyles: { fillColor: [55, 55, 55], fontStyle: "bold" },
    columnStyles: {
      0: { cellWidth: 95 },
      1: { halign: "right", cellWidth: 45 },
      2: { halign: "right", cellWidth: 30 },
    },
  });

  const k = options.data.kpis;
  const docExt = doc as { lastAutoTable?: { finalY: number } };
  const nextY = (docExt.lastAutoTable?.finalY ?? 200) + 8;
  doc.setFontSize(9);
  doc.text(
    `Receita líquida: ${k.netRevenue.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} | Lucro líquido: ${k.netProfit.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`,
    14,
    Math.min(nextY, 285),
  );

  doc.save(`dre-${options.periodKey}.pdf`);
}
