import { MCP_FRESHNESS_DISCLAIMER, type McpToolName } from "@orbmetrics/core";

export const SERVER_INSTRUCTIONS = [
  "MCP de consulta da OrbMetrics: somente leitura, sobre dados já persistidos.",
  MCP_FRESHNESS_DISCLAIMER,
  "Ao responder, mencione a data de referência (meta.dataThrough ou o período efetivo) e a cobertura (meta.coverage).",
  "Não afirme 'agora', 'ao vivo' ou 'em tempo real' sem evidência específica na resposta.",
  "Publicidade é consolidada até D-1 e o preset 1d significa ontem. Valores ausentes ou null não são zero.",
].join(" ");

const GROUP_HINT = " " + MCP_FRESHNESS_DISCLAIMER;

export const TOOL_DESCRIPTIONS: Record<McpToolName, string> = {
  list_accounts: "Lista as contas de marketplace autorizadas para esta conexão." + GROUP_HINT,
  get_sales_overview:
    "Vendas dos snapshots diários, em BRL, para um período e contas autorizadas: pedidos, unidades, cancelamentos, devoluções, faturamento, devoluções em valor e ticket médio, com cobertura de snapshots. Dia sem snapshot é desconhecido, não zero. Taxas, frete, impostos, CMV estimado (custo cadastrado na apuração, não custo histórico) e lucro de contribuição (sem Ads) aparecem quando todas as linhas do período os conhecem. Gasto com Ads aparece somente se o período termina em D-1 ou antes e todas as contas têm rollup diário de Ads em todos os dias. Lucro após Ads e margens (netProfitAfterAds, netMarginAfterAds, grossProfit, profitMargin) aparecem somente se, além disso, todos os componentes de custo são conhecidos; assim o gasto pode vir sem o lucro. O que não aparece fica ausente e data.unavailableMetrics informa o motivo. Valores presentes na resposta prevalecem sobre qualquer expectativa de indisponibilidade." +
    GROUP_HINT,
  get_sales_trend:
    "Evolução diária das vendas em BRL; dias sem snapshot vêm como 'absent' com valores null. Custos, gasto com Ads e lucro não são fornecidos por dia." + GROUP_HINT,
  get_top_products:
    "Ranking global de produtos por quantidade vendida (padrão), faturamento (BRL) ou lucro de contribuição estimado, sem Ads (máximo 20), somado e ordenado no banco antes do limite. Qualquer candidato com lucro desconhecido torna o ranking de lucro 'indisponível'. O CMV usa o custo cadastrado na apuração (estimativa)." +
    GROUP_HINT,
  get_ads_overview: "Indicadores consolidados de publicidade até D-1; 1d significa ontem." + GROUP_HINT,
  list_ad_campaigns: "Campanhas de publicidade com métricas, paginadas (máximo 20 por página); consolidado até D-1. Custos e lucros derivam do CMV ESTIMADO persistido na apuração (data.costEstimate informa método, base e intervalo do escopo contas × período, não de um único item; custo desconhecido vem null)." + GROUP_HINT,
  get_ad_campaign_detail: "Detalhe de uma campanha de uma conta autorizada; consolidado até D-1. Custos e lucros derivam do CMV ESTIMADO persistido na apuração (data.costEstimate informa método, base e intervalo do escopo contas × período, não de um único item; custo desconhecido vem null)." + GROUP_HINT,
  get_ad_items_performance: "Desempenho dos anúncios com Ads, paginado (máximo 20 por página); consolidado até D-1. Custos e lucros derivam do CMV ESTIMADO persistido na apuração (data.costEstimate informa método, base e intervalo do escopo contas × período, não de um único item; custo desconhecido vem null)." + GROUP_HINT,
  get_financial_dre:
    "DRE mensal já apurada (snapshot); nenhuma apuração é disparada. Exige permissão em financial.dre." + GROUP_HINT,
  list_financial_entries:
    "Lançamentos financeiros do período de competência, paginados (máximo 50). Exige permissão em financial.entries, independente da DRE." +
    GROUP_HINT,
};
