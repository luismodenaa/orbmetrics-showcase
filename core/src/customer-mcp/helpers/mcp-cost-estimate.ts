import type { McpCostEstimateWindow } from "../interfaces/i-mcp-sales-snapshot.repository";

export interface McpCostEstimateMetadata {
  /**
   * What the bases, interval, counts and `complete` below cover: ALL effective authorized accounts x the queried
   * period, which can include items and campaigns outside the returned page or detail. Never one item/campaign/page.
   */
  coverageScope: "EFFECTIVE_ACCOUNTS_X_PERIOD";
  /** Always an estimate: never the realized or historical cost of the sale. */
  method: "ESTIMATED_FROM_REGISTERED_UNIT_COST_AT_COMPUTATION";
  /** Bases actually present in the rows; empty means unknown. */
  cmvBasis: string[];
  basisStatus: "known" | "partial" | "unknown";
  cmvComputedAtFrom: string | null;
  cmvComputedAtTo: string | null;
  rowsConsidered: number;
  rowsWithEstimate: number;
  rowsWithoutEstimate: number;
  /**
   * Exact counts over the same universe (rowsConsidered), each measured on its own. They are NOT additive:
   * the aggregate cannot tell whether the rows without a basis are the rows without an instant, so no joint
   * count is reported.
   */
  rowsWithoutBasis: number;
  rowsWithoutInstant: number;
  /** True only when every row has the estimate, its basis and its instant. */
  complete: boolean;
}

/**
 * Describes the estimates behind a cost-derived value. A legacy row (null basis or instant) is reported as
 * unknown, never inferred from updatedAt or today, and a window built from some rows is flagged incomplete.
 */
export function describeCostEstimate(window: McpCostEstimateWindow): McpCostEstimateMetadata {
  const rowsWithoutEstimate = window.rows - window.withEstimate;
  const rowsWithoutBasis = window.rows - window.withBasis;
  const rowsWithoutInstant = window.rows - window.withComputedAt;
  const basisStatus = window.withBasis === 0 ? "unknown" : window.withBasis === window.rows ? "known" : "partial";
  return {
    coverageScope: "EFFECTIVE_ACCOUNTS_X_PERIOD",
    method: "ESTIMATED_FROM_REGISTERED_UNIT_COST_AT_COMPUTATION",
    cmvBasis: window.bases,
    basisStatus,
    cmvComputedAtFrom: window.computedAtFrom?.toISOString() ?? null,
    cmvComputedAtTo: window.computedAtTo?.toISOString() ?? null,
    rowsConsidered: window.rows,
    rowsWithEstimate: window.withEstimate,
    rowsWithoutEstimate,
    rowsWithoutBasis,
    rowsWithoutInstant,
    complete: window.rows > 0 && rowsWithoutEstimate === 0 && rowsWithoutBasis === 0 && rowsWithoutInstant === 0,
  };
}

/** Always sent with the estimate, with or without rows: the universe the metadata describes. */
const SCOPE_SENTENCE =
  "Abrangência: base, intervalo, contagens e complete valem para TODAS as contas autorizadas efetivas × o período consultado, e podem incluir outros itens e campanhas fora desta página ou deste detalhe; não provam a janela nem a completude de um único item, campanha ou página. complete refere-se à estimativa, base e instante das linhas desse universo, não a todos os dias de Ads.";

export function costEstimateNote(metadata: McpCostEstimateMetadata): string {
  const base =
    "Custos de produto e lucros de Ads com unidades vendidas derivam do CMV ESTIMADO persistido na apuração (custo unitário cadastrado naquele momento), não do custo realizado nem histórico; custo desconhecido vem null e um item sem unidades vendidas tem custo de produto 0 comprovado, sem depender dessa estimativa.";
  if (metadata.rowsConsidered === 0) {
    return `${base} ${SCOPE_SENTENCE} Nenhuma apuração de custo encontrada no escopo: base e data da estimativa desconhecidas. Isso não prova que não houve vendas e não altera os valores devolvidos: unidades sem estimativa ficam null e itens sem unidades mantêm custo 0.`;
  }
  const window =
    metadata.cmvComputedAtFrom === null
      ? "instante da apuração desconhecido"
      : `apurações de ${metadata.cmvComputedAtFrom} a ${metadata.cmvComputedAtTo}`;
  const gaps = metadata.complete
    ? ""
    : ` Cobertura parcial (contagens independentes sobre ${metadata.rowsConsidered} linha(s); uma mesma linha pode estar em mais de uma): ${metadata.rowsWithoutEstimate} sem estimativa, ${metadata.rowsWithoutBasis} sem base e ${metadata.rowsWithoutInstant} sem instante da apuração; a base e o intervalo cobrem apenas as linhas que os comprovam.`;
  return `${base} ${SCOPE_SENTENCE} Base ${metadata.basisStatus === "unknown" ? "desconhecida" : metadata.cmvBasis.join(", ")}; ${window}.${gaps}`;
}
