import type { MetricTooltipProps } from "@/components/ui/metric-tooltip";

export const METRIC_TOOLTIPS = {
  revenue: {
    title: "Faturamento Total",
    description:
      "Soma do valor de todos os pedidos pagos no período. Representa a receita bruta antes de qualquer desconto ou custo.",
    formula: "Σ valor de cada pedido com status pago",
    source: "Pedidos com status pago no período selecionado",
    tip: "Pedidos cancelados ou em disputa não entram neste cálculo.",
  },

  orders: {
    title: "Total de Pedidos",
    description:
      "Quantidade de pedidos confirmados e pagos no período. Pedidos cancelados são contados separadamente.",
    formula: "Contagem de pedidos com status pago",
    source: "Pedidos com status pago no período selecionado",
    tip: "O número em vermelho no card Por Marketplace mostra os cancelados.",
  },

  soldUnits: {
    title: "Unidades Vendidas",
    description:
      "Soma da quantidade de itens vendidos em todos os pedidos do período. Equivalente ao indicador de unidades vendidas do marketplace.",
    formula: "Σ quantidade de itens por pedido pago",
    source: "Campo quantity de cada item nos pedidos pagos",
    tip: "Pedidos com múltiplos itens ou packs somam todas as unidades. Use esta métrica para acompanhar volume de estoque.",
  },

  avgTicket: {
    title: "Ticket Médio",
    description:
      "Valor médio gasto por pedido no período. Quanto maior o ticket médio, mais eficiente é cada venda.",
    formula: "Faturamento Total ÷ Total de Pedidos",
    source: "Calculado a partir dos pedidos pagos",
    tip: "Aumentar o ticket médio com kits ou combos é mais eficiente do que aumentar o volume de pedidos.",
  },

  fees: {
    title: "Taxas do Marketplace",
    description:
      "Taxa cobrada pelo marketplace por cada venda no período (sale_fee por item). Não inclui frete.",
    formula: "Σ sale_fee de cada item vendido nos pedidos aprovados",
    source: "Campo sale_fee em cada order_item da API do marketplace",
    tip: "Anúncios Gold Pro têm taxa maior (até 16%), mas geralmente convertem melhor.",
  },

  shippingCosts: {
    title: "Fretes / Custos Logísticos",
    description:
      "Custo logístico real do vendedor contabilizado no período. Quando um mesmo envio agrupa vários pedidos, o valor total do frete é dividido entre eles conforme a participação de cada um na receita dos itens.",
    formula: "Σ frete alocado por pedido pago no período",
    source: "Custo de frete da integração, rateado pela receita dos itens quando há envio compartilhado",
    tip: "No mesmo pacote ou checkout com vários pedidos, cada um exibe só sua parte do frete — não é duplicado em cada linha.",
  },

  cmv: {
    title: "CMV — Custo da Mercadoria Vendida",
    description:
      "Custo total dos produtos vendidos no período, calculado com base no custo unitário cadastrado em cada anúncio.",
    formula: "Σ (custo unitário × unidades vendidas por produto)",
    source: "Custo cadastrado na tela de Produtos × unidades vendidas no período",
    tip: "Produtos sem custo cadastrado não entram no cálculo. Acesse Produtos para preencher o custo e obter o CMV completo.",
  },

  taxes: {
    title: "Imposto da Conta",
    description:
      "Carga tributária calculada a partir da configuração fiscal da conta conectada, respeitando a alíquota vigente na data de cada pedido.",
    formula: "Σ (valor do pedido × alíquota vigente da conta)",
    source: "Histórico fiscal configurado na conta conectada",
    tip: "Esse valor não usa taxesAmount do marketplace. Alterações valem apenas para pedidos posteriores à configuração.",
  },

  adSpend: {
    title: "Gastos com Publicidade",
    description:
      "Total investido em campanhas de publicidade do marketplace no período.",
    formula: "Σ custo diário de todas as campanhas ativas",
    source: "API de publicidade do marketplace — campo cost por dia",
    tip: "Dados de publicidade têm 1 dia de atraso — o valor de hoje aparece amanhã.",
  },

  adsOrbScore: {
    title: "ORB Score",
    description:
      "Nota de 0 a 100 sobre a saúde das campanhas ativas no período. Penaliza campanhas fora da meta, próximas do limite, sem meta configurada e investimento sem receita. Bonifica oportunidades de escala (prontas para escalar e subinvestidas).",
    formula:
      "100 − (fora×40 + próximas×15 + sem meta×10 + gasto s/ receita×20) + bônus (até +10)",
    tip: "Níveis: Elite ≥90 · Forte ≥75 · Atenção ≥60 · Crítico <60. Configure metas para aumentar a precisão.",
  },

  grossProfit: {
    title: "Lucro Bruto",
    description:
      "O que sobrou após descontar todos os custos do faturamento bruto do período.",
    formula: "Faturamento − Taxas do Marketplace − Fretes − Ads − CMV − Imposto da Conta",
    source: "Calculado a partir dos dados do período",
    tip: "CMV só entra no cálculo para produtos com custo cadastrado. Preencha na tela de Produtos para maior precisão.",
  },

  contributionProfit: {
    title: "Margem de Contribuição",
    description:
      "Margem sem investimento em Ads. Mostra quanto a operação contribuiu depois de taxas, fretes, CMV e imposto da conta.",
    formula:
      "Faturamento − Taxas do Marketplace − Fretes − CMV − Imposto da Conta",
    source: "Calculado a partir dos dados consolidados do período",
    tip: "Compare este valor com o lucro após Ads para medir o peso da publicidade sobre a rentabilidade.",
  },

  netProfitAfterAds: {
    title: "Margem após Ads",
    description:
      "Resultado líquido final do período após descontar taxas do marketplace, fretes, CMV, imposto da conta e também os gastos com Ads.",
    formula:
      "Faturamento − Taxas do Marketplace − Fretes − Ads − CMV − Imposto da Conta",
    source: "Calculado a partir dos dados consolidados do período",
    tip: "Quando a distância para o lucro após contribuição cresce, a mídia está consumindo mais margem da operação.",
  },

  profitMargin: {
    title: "Margem de Lucro",
    description:
      "Percentual do faturamento que se converte em lucro após os custos operacionais. Quanto maior, mais rentável é o negócio.",
    formula: "Lucro Bruto ÷ Faturamento × 100",
    source: "Calculado a partir dos dados do período",
    tip: "Margem acima de 20% é considerada saudável para e-commerce. Abaixo de 10% merece atenção.",
  },

  conversionRate: {
    title: "Conversão Global",
    description:
      "Percentual de visitas que viram venda no período. Indica a eficiência da conta em transformar tráfego em pedidos pagos.",
    formula: "Total de Vendas ÷ Total de Visitas × 100",
    source: "Visitas via API do marketplace + pedidos pagos",
    tip: "Conversão alta indica anúncios eficientes. Conversão baixa pode sinalizar problema de preço, título, imagem ou oferta.",
  },

  visits: {
    title: "Visitas",
    description:
      "Volume total de acessos aos anúncios no período selecionado, somando as visitas diárias por item. Ajuda a ver se queda de faturamento ou conversão vem de falta de tráfego.",
    formula: "Σ visitas por anúncio e dia no período",
    source: "Snapshots de performance por item (dados do marketplace)",
    tip: "Se o número for zero ou muito baixo, a conta pode ainda não ter sincronizado visitas ou o marketplace pode não expor essa métrica. Compare com a conversão global.",
  },

  revenueChart: {
    title: "Vendas por Dia",
    description:
      "Evolução diária do faturamento no período. Cada ponto representa a soma dos pedidos pagos naquele dia.",
    formula: "Σ valor dos pedidos pagos por dia",
    source: "Snapshots diárias de faturamento",
    tip: "Picos e vales ajudam a identificar dias da semana com mais movimento ou o impacto de promoções.",
  },

  profitChart: {
    title: "Lucro por Dia",
    description:
      "Evolução diária do lucro bruto, calculado descontando taxas do marketplace, fretes, CMV e ads do faturamento.",
    formula: "Faturamento − Taxas do Marketplace − Fretes − CMV − Ads − Imposto da Conta",
    source: "Taxas e fretes reais dos pedidos; CMV e ads distribuídos proporcionalmente à receita do dia",
    tip: "Os valores por dia são aproximados — custos do período são distribuídos pela proporção da receita de cada dia.",
  },

  topItems: {
    title: "Top 10 Anúncios",
    description:
      "Os 10 anúncios que mais geraram faturamento no período, ordenados por receita total.",
    formula:
      "Ranking por faturamento = Σ (quantidade vendida × preço unitário)",
    source: "Snapshots de performance de itens no período",
    tip: "A coluna Margem mostra o percentual de lucro de cada produto. Verde = margem acima de 20%.",
  },

  marketplaceBreakdown: {
    title: "Breakdown por Marketplace",
    description:
      "Distribuição do faturamento entre os marketplaces conectados. A barra mostra a proporção de cada um em relação ao total.",
    formula: "Faturamento por marketplace ÷ Faturamento total × 100",
    source: "Snapshots separadas por marketplace",
    tip: "Conecte mais marketplaces em Configurações para visualizar a performance consolidada.",
  },

  financialRevenue: {
    title: "Margem de Contribuição",
    description:
      "Resultado disponível da operação no período: margem após Ads do marketplace somada às receitas manuais positivas.",
    formula:
      "Faturamento bruto − taxas − fretes − impostos − CMV − Ads + receitas manuais",
    source: "Snapshots, custos dos pedidos e lançamentos financeiros do período",
    tip: "Vendas não viram lançamentos manuais na tabela para evitar duplicidade contábil.",
  },

  financialExpenses: {
    title: "Despesas Financeiras",
    description:
      "Soma dos lançamentos manuais/importados de despesa e retirada no período.",
    formula: "Σ despesas + retiradas confirmadas ou pendentes filtradas",
    source: "Lançamentos financeiros do usuário",
  },

  financialBalance: {
    title: "Saldo do Período",
    description:
      "Resultado financeiro do período considerando margem após Ads, receitas manuais, despesas e ajustes.",
    formula: "Margem marketplace após Ads + receitas manuais − despesas + ajustes",
    source: "Snapshots, custos dos pedidos e lançamentos financeiros",
  },

  financialEntriesCount: {
    title: "Lançamentos",
    description:
      "Quantidade de lançamentos manuais/importados retornados pelos filtros atuais.",
    formula: "Contagem dos lançamentos filtrados",
    source: "Lançamentos financeiros",
  },

  dreGrossRevenue: {
    title: "Faturamento Bruto",
    description:
      "Valor total vendido no período antes de taxas, fretes, impostos, custos, Ads e despesas.",
    formula: "Σ faturamento bruto das vendas consolidadas",
    source: "FinancialStatementSnapshot",
  },

  dreContributionMargin: {
    title: "Margem de Contribuição",
    description:
      "Resultado após descontar custos variáveis, taxas, frete, ads, CMV, impostos e outras despesas variáveis.",
    formula: "Receita líquida − custos variáveis",
    source: "FinancialStatementSnapshot",
  },

  dreOperationalExpenses: {
    title: "Despesas Operacionais",
    description:
      "Despesas manuais/importadas classificadas no grupo operacional da DRE.",
    formula: "Σ lançamentos financeiros do grupo operacional",
    source: "FinancialEntry consolidado no snapshot da DRE",
  },

  dreNetProfit: {
    title: "Lucro Líquido",
    description:
      "Resultado final após custos variáveis, despesas operacionais, despesas financeiras e ajustes.",
    formula: "Margem de contribuição − despesas + outras receitas + ajustes",
    source: "FinancialStatementSnapshot",
  },

  delta: {
    title: "Variação vs período anterior",
    description:
      "Compara o valor atual com o mesmo intervalo de tempo imediatamente anterior.",
    formula: "(Valor atual − Valor anterior) ÷ Valor anterior × 100",
    source: "Calculado automaticamente ao selecionar o período",
    tip: "Selecionando '30d': compara os últimos 30 dias com os 30 dias anteriores a eles.",
  },

  orderListTotal: {
    title: "Pedidos Confirmados",
    description:
      "Quantidade de pedidos confirmados no período e escopo selecionados.",
    formula: "Σ orders dos snapshots de receita",
    source: "Daily/Weekly/MonthlyRevenueSnapshot",
  },

  orderListCancelled: {
    title: "Pedidos Cancelados",
    description:
      "Quantidade de pedidos cancelados no período e escopo selecionados.",
    formula: "Σ cancelledOrders dos snapshots de receita",
    source: "Daily/Weekly/MonthlyRevenueSnapshot",
  },

  orderListRefunded: {
    title: "Pedidos Devolvidos",
    description:
      "Quantidade de pedidos com devolução registrada no pós-venda do marketplace.",
    formula: "Σ returnedOrders dos snapshots de receita",
    source: "Daily/Weekly/MonthlyRevenueSnapshot alimentado por claims/returns",
  },

  orderListGrossRevenue: {
    title: "Faturamento Bruto",
    description:
      "Soma do faturamento bruto consolidado no período e escopo selecionados.",
    formula: "Σ revenue dos snapshots de receita",
    source: "Daily/Weekly/MonthlyRevenueSnapshot",
  },

  orderListContributionMargin: {
    title: "Margem de Contribuição",
    description:
      "Margem sem investimento em Ads.",
    formula: "Receita − taxas − fretes − CMV − imposto da conta",
    source: "Snapshots de receita e performance de itens + Query Object de custos",
  },

  salesAnalysisProducts: {
    title: "Produtos Vendidos",
    description:
      "Quantidade de produtos distintos que realmente tiveram venda no período selecionado.",
    formula: "Contagem de anúncios com unidades vendidas > 0 no período",
    source: "Snapshots diários de performance de itens filtrados pelos controles da tela",
  },

  salesAnalysisVolume: {
    title: "Unidades e Produtos Vendidos",
    description:
      "Mostra o volume total vendido no período filtrado e, abaixo, quantos produtos distintos participaram dessas vendas.",
    formula:
      "Principal: Σ soldQty dos produtos vendidos | Secundário: contagem de anúncios com unidades vendidas > 0",
    source: "Snapshots diários de performance de itens filtrados pelos controles da tela",
    tip: "Use esse card para separar volume total vendido da quantidade de produtos distintos que giraram no período.",
  },

  salesAnalysisRevenue: {
    title: "Faturamento dos Produtos Vendidos",
    description:
      "Receita somada apenas dos produtos que tiveram vendas no período e passaram pelos filtros atuais.",
    formula: "Σ faturamento dos produtos vendidos retornados na análise",
    source: "Snapshots de performance de itens no período selecionado",
  },

  salesAnalysisUnits: {
    title: "Unidades Vendidas",
    description:
      "Total de unidades vendidas pelos produtos listados na análise para o período e filtros atuais.",
    formula: "Σ soldQty dos produtos vendidos retornados na análise",
    source: "Snapshots de performance de itens no período selecionado",
  },

  salesAnalysisMargin: {
    title: "Margem Média Após Ads",
    description:
      "Margem média ponderada pelo faturamento dos produtos vendidos no período atual depois de descontar Ads, taxas, fretes, CMV e imposto da conta.",
    formula:
      "(Faturamento − Taxas do Marketplace − Fretes − Ads − CMV − Imposto da Conta) ÷ Faturamento × 100",
    source:
      "Snapshots de itens + custos cadastrados + fees/fretes dos pedidos + Ads + histórico fiscal da conta",
    tip: "Produtos sem custo cadastrado podem inflar a margem. Preencha o custo em Produtos para maior precisão.",
  },

  salesAnalysisContributionMargin: {
    title: "Margem Média de Contribuição",
    description:
      "Margem média ponderada pelo faturamento dos produtos vendidos no período atual sem descontar o custo de Ads, para separar a contribuição operacional da eficiência de mídia.",
    formula:
      "(Faturamento − Taxas do Marketplace − Fretes − CMV − Imposto da Conta) ÷ Faturamento × 100",
    source:
      "Snapshots de itens + custos cadastrados + fees/fretes dos pedidos + histórico fiscal da conta",
    tip: "Use essa visão para entender a contribuição do produto antes da pressão de publicidade. A diferença para a margem após Ads mostra o peso da mídia no período.",
  },

  salesAnalysisProfit: {
    title: "Lucro Líquido dos Produtos Vendidos",
    description:
      "Total que sobrou no período filtrado após descontar taxas do marketplace, fretes, CMV, imposto da conta e gastos com Ads dos produtos vendidos.",
    formula:
      "Faturamento − Taxas do Marketplace − Fretes − Ads − CMV − Imposto da Conta",
    source:
      "Snapshots de itens + custos cadastrados + fees/fretes dos pedidos + Ads + histórico fiscal da conta",
    tip: "Esse valor acompanha os mesmos filtros da tela. Se não houver custo, imposto ou Ads para os itens filtrados, esses abatimentos ficam zerados no período.",
  },

  // ── Colunas da tabela Top Itens ──────────────────────────────────
  itemRevenue: {
    title: "Faturamento do Anúncio",
    description:
      "Soma do valor de todas as vendas deste anúncio no período selecionado.",
    formula: "Σ (quantidade vendida × preço unitário) por anúncio",
    source: "Snapshots de performance de itens no período",
    tip: "O faturamento bruto não desconta tarifas. Confira a coluna Margem para a rentabilidade real.",
  },

  itemMargin: {
    title: "Margem do Anúncio",
    description:
      "Percentual do faturamento deste anúncio que se converte em lucro após taxas do marketplace, frete, Ads, CMV e imposto da conta.",
    formula:
      "(Faturamento − Taxas do Marketplace − Frete − Custo do Produto − Gastos com Ads − Imposto da Conta) ÷ Faturamento × 100",
    source:
      "Snapshots de itens + custos cadastrados + fees/fretes dos pedidos + Ads + histórico fiscal da conta",
    tip: "Verde = margem ≥ 20%. Amarelo = entre 10% e 20%. Vermelho = abaixo de 10%. Produtos sem custo cadastrado mostram margem superestimada.",
  },

  itemVisits: {
    title: "Visitas",
    description:
      "Número de visitantes únicos que visualizaram este anúncio no período.",
    formula: "Σ visitas diárias ao anúncio no período",
    source: "API de visitas do marketplace — campo visits por item",
    tip: "Dados de visitas têm 1 dia de atraso. Use esta métrica para identificar anúncios com alto tráfego mas baixa conversão.",
  },

  itemAdSpend: {
    title: "Gasto com Ads no Anúncio",
    description:
      "Total investido em publicidade (Product Ads) especificamente neste anúncio no período.",
    formula: "Σ custo diário de campanhas para este item no período",
    source: "API de Product Ads — custo por item por dia",
    tip: "Dados de publicidade têm 1 dia de atraso. Anúncios com ROAS baixo talvez precisem de revisão na estratégia de bid.",
  },

  itemRoas: {
    title: "ROAS do Anúncio",
    description:
      "Retorno sobre o investimento em publicidade: quantos reais de faturamento cada real investido em Ads gerou para este anúncio.",
    formula: "Faturamento do Anúncio ÷ Gasto com Ads",
    source: "Calculado a partir de faturamento e gasto com ads por item",
    tip: "ROAS acima de 4x geralmente indica campanha eficiente. Abaixo de 2x merece revisão de bid ou segmentação.",
  },

  productListTotal: {
    title: "Total de produtos",
    description:
      "Quantidade de anúncios listados com os filtros atuais.",
    formula: "Contagem de itens no catálogo OrbMetrics após aplicar os filtros",
    source: "Itens sincronizados do marketplace para a sua conta",
    tip: "O padrão da lista é mostrar apenas anúncios ativos. Use o seletor de situação para ver pausados ou todos.",
  },

  productListWithoutSku: {
    title: "Sem SKU",
    description:
      "Anúncios no recorte atual que ainda não têm SKU preenchido.",
    formula: "Contagem de itens com campo sku vazio no recorte (sem filtros de texto/custo)",
    source: "Campo sku preenchido na OrbMetrics ou vindo do marketplace quando disponível",
    tip: "Preencha o SKU na tabela para facilitar o controle de estoque e custos.",
  },

  productListWithoutCost: {
    title: "Sem custo",
    description:
      "Anúncios no recorte atual sem custo unitário cadastrado. Sem custo, o CMV e a margem ficam incompletos nas análises.",
    formula: "Contagem de itens com custo nulo no recorte (sem filtros de texto/custo)",
    source: "Custo cadastrado manualmente ou importado na tela de Produtos",
    tip: "Use o filtro Sem custos ou a exportação dedicada para priorizar o preenchimento.",
  },

  promotionRevenue: {
    title: "Receita atribuída",
    description:
      "Faturamento dos pedidos com desconto de promoção atribuído às campanhas no período.",
    formula: "Σ receita dos itens com atribuição de promoção",
    source: "Snapshots diários de performance por campanha",
    tip: "Inclui apenas vendas com desconto vinculado a uma campanha rastreada.",
  },

  promotionContributionMargin: {
    title: "Margem de contribuição",
    description:
      "Mostra quanto a operação contribuiu depois de taxas, fretes, CMV e imposto da conta.",
    formula: "Receita atribuída − CMV − taxas − frete − impostos",
    source: "Snapshots diários de performance por campanha",
    tip: "O percentual abaixo mostra a margem sobre a receita atribuída no período.",
  },

  promotionDiscountEfficiency: {
    title: "Eficiência do desconto",
    description:
      "Quanto de margem de contribuição cada real de desconto total gerou no período.",
    formula: "Margem de contribuição ÷ desconto total (vendedor + ML)",
    source: "Snapshots diários de performance por campanha",
    tip: "Valores acima de 1x indicam que o desconto gerou mais margem do que custou.",
  },

  promotionMeliSubsidy: {
    title: "Co-Participação Marketplace",
    description:
      "Valor e percentual do desconto bancados pelo marketplace nas vendas atribuídas às campanhas.",
    formula: "Σ desconto financiado pelo marketplace ÷ desconto total",
    source: "Sinal de funding do pedido e snapshots de performance",
    tip: "O percentual indica a fatia da co-participação sobre o desconto total do período.",
  },

  promotionSellerDiscount: {
    title: "Desconto do vendedor",
    description:
      "Valor total de desconto financiado pelo vendedor nas vendas atribuídas às campanhas.",
    formula: "Σ desconto financiado pelo vendedor nos itens atribuídos",
    source: "Sinal de funding do pedido e snapshots de performance",
    tip: "Compare com o subsídio ML para entender quem bancou a promoção.",
  },

  promotionCampaignsWithSales: {
    title: "Campanhas com vendas",
    description:
      "Quantidade de campanhas que registraram pelo menos uma venda atribuída no período.",
    formula: "Contagem de campanhas com receita > 0",
    source: "Snapshots diários de performance por campanha",
    tip: "Campanhas ativas sem vendas podem precisar de revisão de preço ou estoque.",
  },

  promotionCampaignsWithoutSales: {
    title: "Campanhas sem vendas",
    description:
      "Campanhas elegíveis no recorte que não registraram vendas atribuídas no período.",
    formula: "Contagem de campanhas com receita = 0",
    source: "Snapshots diários de performance por campanha",
    tip: "Inclui campanhas ativas ou recentes sem conversão no intervalo selecionado.",
  },

  promotionOverviewEvolution: {
    title: "Evolução atribuída",
    description:
      "Série diária de receita, margem de contribuição e unidades das vendas com desconto atribuído a campanhas no período.",
    formula:
      "Por dia: Σ receita atribuída, Σ margem de contribuição e Σ unidades atribuídas",
    source: "Snapshots diários de performance por campanha",
    tip: "Receita e margem usam o eixo esquerdo em R$; unidades usam o eixo direito.",
  },

  promotionOverviewByOrigin: {
    title: "Comparativo por origem",
    description:
      "Distribuição da performance atribuída entre campanhas criadas pelo vendedor e campanhas promovidas pelo marketplace.",
    formula:
      "Por origem: receita, margem de contribuição, campanhas e unidades atribuídas",
    source: "Snapshots diários de performance por campanha",
    tip: "A barra compara a receita relativa de cada origem no período selecionado.",
  },

  promotionOverviewProfitRanking: {
    title: "Ranking por lucro",
    description:
      "Campanhas com maior margem de contribuição atribuída no período, ordenadas do maior para o menor lucro.",
    formula: "Ranking por margem de contribuição atribuída por campanha",
    source: "Snapshots diários de performance por campanha",
    tip: "Clique em uma campanha para abrir o detalhe. A barra mostra o lucro relativo à campanha líder.",
  },

  promotionOverviewLowMargin: {
    title: "Margem baixa",
    description:
      "Produtos com maior volume vendido no período cuja margem de contribuição atribuída ficou abaixo do patamar saudável.",
    formula: "Produtos ordenados por unidades vendidas com menor margem de contribuição",
    source: "Snapshots diários de performance por produto em campanha",
    tip: "Use esta lista para revisar preço promocional, custo ou participação em campanhas agressivas.",
  },
} satisfies Record<string, MetricTooltipProps>;
