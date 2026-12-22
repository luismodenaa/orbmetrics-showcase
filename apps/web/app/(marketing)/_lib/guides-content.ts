export type GuideCategory = "margem" | "anuncios" | "produtos" | "operacao";

export const GUIDE_CATEGORY_LABELS: Record<GuideCategory, string> = {
  margem: "Margem e lucro",
  anuncios: "Anúncios",
  produtos: "Produtos",
  operacao: "Operação",
};

export type GuideBlock =
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[]; ordered?: boolean }
  | { type: "callout"; title: string; text: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "formula"; label: string; expression: string }
  | {
      type: "orbmetrics";
      title: string;
      bullets: string[];
      screenshot?: { light: string; dark: string };
    };

export type GuideSection = {
  id: string;
  title: string;
  blocks: GuideBlock[];
};

export type Guide = {
  slug: string;
  category: GuideCategory;
  title: string;
  description: string;
  keywords: string[];
  readTimeMin: number;
  publishedAt: string;
  updatedAt: string;
  directAnswer: string;
  sections: GuideSection[];
  faq: { q: string; a: string }[];
  relatedSlugs: string[];
  cta: { headline: string; sub: string };
};

export const GUIDES: Guide[] = [
  {
    slug: "como-calcular-lucro-mercado-livre",
    category: "margem",
    title: "Como calcular lucro e margem real no Mercado Livre",
    description:
      "Aprenda a calcular lucro líquido e margem real no Mercado Livre: fórmula completa com CMV, taxas, frete, impostos e Product Ads. Guia prático para sellers.",
    keywords: [
      "como calcular lucro mercado livre",
      "margem real marketplace",
      "lucro líquido mercado livre",
      "CMV mercado livre",
      "calcular margem vendedor ml",
    ],
    readTimeMin: 8,
    publishedAt: "2026-06-08",
    updatedAt: "2026-06-10",
    directAnswer:
      "Para calcular o lucro real no Mercado Livre, subtraia do faturamento bruto todas as deduções: comissão do marketplace, taxa de frete, CMV (custo do produto), impostos e investimento em Product Ads. O resultado é o lucro líquido — o número que de fato sobra na sua conta.",
    sections: [
      {
        id: "por-que-importa",
        title: "Por que calcular lucro real importa",
        blocks: [
          {
            type: "paragraph",
            text: "Muitos sellers olham só o faturamento e acham que a operação vai bem. O problema é que faturamento alto com margem baixa — ou negativa — é um dos caminhos mais rápidos para queimar caixa sem perceber.",
          },
          {
            type: "paragraph",
            text: "O painel nativo do Mercado Livre mostra vendas e algumas taxas, mas raramente cruza tudo o que impacta o bolso: CMV cadastrado, frete real, impostos e custo de anúncios. Sem essa visão, você escala produto errado, mantém campanha que drena margem e toma decisão no feeling.",
          },
          {
            type: "list",
            items: [
              "Saber se um produto realmente dá lucro depois de todas as deduções",
              "Comparar períodos e entender se a operação melhorou ou piorou",
              "Decidir o que escalar, ajustar preço ou pausar com base em número, não em achismo",
            ],
          },
        ],
      },
      {
        id: "formula",
        title: "A fórmula do lucro real",
        blocks: [
          {
            type: "formula",
            label: "Margem de contribuição",
            expression:
              "Faturamento bruto − Comissão ML − Frete − CMV − Impostos = Margem de contribuição",
          },
          {
            type: "formula",
            label: "Lucro líquido (após ads)",
            expression: "Margem de contribuição − Custo de Product Ads = Lucro líquido",
          },
          {
            type: "paragraph",
            text: "A margem de contribuição mostra quanto sobra antes do investimento em anúncios. O lucro líquido é o que resta depois de pagar tudo — inclusive Product Ads. Esse é o número que deve guiar suas decisões.",
          },
        ],
      },
      {
        id: "passo-a-passo",
        title: "Passo a passo manual",
        blocks: [
          {
            type: "list",
            ordered: true,
            items: [
              "Some o faturamento bruto do período (valor total dos pedidos pagos, antes de qualquer dedução).",
              "Subtraia a comissão do Mercado Livre (varia por categoria e tipo de anúncio — clássico, premium, etc.).",
              "Subtraia os custos de frete que saem do seu bolso (frete grátis, envios parciais, devoluções).",
              "Subtraia o CMV: custo de cada produto vendido multiplicado pela quantidade.",
              "Subtraia os impostos provisionados (Simples, Lucro Presumido ou o regime que você usa).",
              "Subtraia o investimento em Product Ads do mesmo período.",
              "O resultado é seu lucro líquido real.",
            ],
          },
        ],
      },
      {
        id: "exemplo-numerico",
        title: "Exemplo numérico",
        blocks: [
          {
            type: "paragraph",
            text: "Veja um exemplo simplificado de um seller com faturamento de R$ 34.600 em um mês:",
          },
          {
            type: "table",
            headers: ["Item", "Valor"],
            rows: [
              ["Faturamento bruto", "R$ 34.600"],
              ["Comissão Mercado Livre (−13%)", "− R$ 4.498"],
              ["Frete (−)", "− R$ 2.890"],
              ["CMV (−)", "− R$ 12.400"],
              ["Impostos (−)", "− R$ 1.730"],
              ["Margem de contribuição", "R$ 13.082 (37,8%)"],
              ["Product Ads (−)", "− R$ 2.517"],
              ["Lucro líquido", "R$ 10.565 (30,5%)"],
            ],
          },
          {
            type: "callout",
            title: "Atenção",
            text: "Se você calcular só faturamento − CMV, vai achar que a margem é 64%. Na prática, depois de taxas, frete, impostos e ads, ela cai para 30,5%. Essa diferença muda completamente a decisão de escalar ou pausar.",
          },
        ],
      },
      {
        id: "erros-comuns",
        title: "Erros comuns ao calcular lucro",
        blocks: [
          {
            type: "list",
            items: [
              "Usar só o relatório de vendas do ML sem cruzar CMV — o lucro parece maior do que é.",
              "Esquecer frete grátis e devoluções — custos silenciosos que corroem margem.",
              "Não provisionar impostos — o lucro 'no papel' não é o lucro no banco.",
              "Ignorar Product Ads — campanha que vende mas não retorna vira prejuízo disfarçado.",
              "Atualizar planilha uma vez por mês — decisões ficam defasadas.",
            ],
          },
        ],
      },
      {
        id: "orbmetrics",
        title: "Como a OrbMetrics resolve isso",
        blocks: [
          {
            type: "orbmetrics",
            title: "Lucro e margem sem planilha",
            bullets: [
              "Centraliza faturamento, taxas, frete, CMV e impostos em um pipeline de margem visual — você vê cada dedução e o lucro final.",
              "Atualiza automaticamente conforme os pedidos chegam do Mercado Livre — sem exportar CSV nem somar na mão.",
              "Cruza Product Ads no mesmo painel para mostrar margem antes e depois dos anúncios.",
            ],
            screenshot: {
              light: "/lp-hero/img-hero-dark1.png",
              dark: "/lp-hero/img-hero-dark1.png",
            },
          },
        ],
      },
    ],
    faq: [
      {
        q: "Qual a diferença entre margem de contribuição e lucro líquido?",
        a: "Margem de contribuição é o que sobra depois de taxas, frete, CMV e impostos — antes de Product Ads. Lucro líquido é o valor final depois de descontar também o investimento em anúncios.",
      },
      {
        q: "Preciso cadastrar o CMV na OrbMetrics?",
        a: "Sim. O CMV é informado por você na plataforma. Com ele cadastrado, a OrbMetrics cruza automaticamente com as vendas e calcula a margem real por produto e por período.",
      },
      {
        q: "O painel do Mercado Livre já não mostra lucro?",
        a: "O painel nativo mostra vendas e algumas taxas, mas não consolida CMV, impostos, frete e Product Ads em uma leitura de lucro líquido. É por isso que sellers ainda dependem de planilhas.",
      },
      {
        q: "Com que frequência devo calcular minha margem?",
        a: "Idealmente, diariamente ou em tempo real. Quanto mais atualizado o número, mais rápido você identifica produto ou campanha que está drenando resultado.",
      },
    ],
    relatedSlugs: [
      "como-analisar-produtos-que-dao-lucro",
      "como-substituir-planilha-controle-vendas",
    ],
    cta: {
      headline: "Veja seu lucro real sem planilha.",
      sub: "Conecte sua conta do Mercado Livre e acompanhe margem, taxas e custos em um painel atualizado automaticamente.",
    },
  },
  {
    slug: "como-controlar-campanhas-product-ads",
    category: "anuncios",
    title: "Como controlar campanhas de Product Ads no Mercado Livre",
    description:
      "Guia completo para controlar campanhas de Product Ads no Mercado Livre: métricas essenciais, rotina de acompanhamento, erros comuns e como unificar ads com margem real.",
    keywords: [
      "como controlar product ads mercado livre",
      "gestão campanhas mercado livre",
      "product ads mercado livre",
      "acompanhar anúncios ml",
      "métricas product ads",
    ],
    readTimeMin: 9,
    publishedAt: "2026-06-08",
    updatedAt: "2026-06-10",
    directAnswer:
      "Para controlar campanhas de Product Ads no Mercado Livre, acompanhe diariamente investimento, cliques, CTR, conversão e ROI — sempre cruzando o custo de ads com a margem real dos produtos anunciados. Métricas de vaidade sem contexto de lucro levam a queimar verba em campanha que vende mas não retorna.",
    sections: [
      {
        id: "por-que-importa",
        title: "Por que controlar campanhas importa",
        blocks: [
          {
            type: "paragraph",
            text: "Product Ads é uma das alavancas mais poderosas — e mais caras — para um seller no Mercado Livre. Sem controle, é fácil aumentar vendas no topo do funil enquanto a margem some no final.",
          },
          {
            type: "paragraph",
            text: "O painel de ads do ML mostra impressões, cliques e ACOS, mas raramente conecta isso com o lucro real do produto anunciado. Você pode ter campanha com ACOS 'aceitável' que, depois de taxas e CMV, ainda dá prejuízo.",
          },
        ],
      },
      {
        id: "metricas-essenciais",
        title: "Métricas essenciais para acompanhar",
        blocks: [
          {
            type: "table",
            headers: ["Métrica", "O que mede", "Por que importa"],
            rows: [
              ["Investimento (R$)", "Quanto você gastou em ads", "Controle de budget e tendência de gasto"],
              ["Cliques", "Tráfego gerado pelos anúncios", "Volume de interesse — sem clique não há venda"],
              ["CTR (%)", "Cliques ÷ Impressões", "Qualidade do anúncio e relevância do produto"],
              ["Conversão (%)", "Vendas ÷ Cliques", "Eficiência da página de produto e preço"],
              ["ROAS / ROI", "Receita ÷ Investimento em ads", "Retorno financeiro da campanha"],
              ["ACOS (%)", "Investimento ÷ Receita de ads", "Quanto da receita vai para ads"],
            ],
          },
          {
            type: "callout",
            title: "Regra operacional importante",
            text: "Métricas consolidadas de Product Ads no Mercado Livre refletem dias fechados — o dia atual ainda está em consolidação. Para decisões seguras, analise ontem e períodos fechados, não o dia em andamento.",
          },
        ],
      },
      {
        id: "rotina",
        title: "Rotina de controle semanal",
        blocks: [
          {
            type: "list",
            ordered: true,
            items: [
              "Segunda: revise investimento total da semana anterior e compare com a meta de budget.",
              "Terça: ranqueie campanhas por ROI — identifique as 3 melhores e as 3 piores.",
              "Quarta: analise produtos anunciados com margem negativa — pause ou ajuste lance.",
              "Quinta: teste variação de lance nas campanhas com ROI positivo para escalar.",
              "Sexta: exporte ou consolide relatório para comparar com a semana anterior.",
            ],
          },
        ],
      },
      {
        id: "erros-comuns",
        title: "Erros comuns no controle de campanhas",
        blocks: [
          {
            type: "list",
            items: [
              "Olhar só ACOS sem cruzar com margem do produto — ACOS baixo em produto sem margem ainda é prejuízo.",
              "Não pausar campanha com ROI negativo por mais de 7 dias — esperança não paga boleto.",
              "Escalar budget em campanha que converte mas não retorna — volume sem lucro queima caixa.",
              "Decidir no dia corrente — dados de hoje em Product Ads ainda não estão consolidados.",
              "Controlar ads em planilha separada da operação — visão fragmentada gera decisão errada.",
            ],
          },
        ],
      },
      {
        id: "orbmetrics",
        title: "Como a OrbMetrics resolve isso",
        blocks: [
          {
            type: "orbmetrics",
            title: "Campanhas com contexto de negócio",
            bullets: [
              "Unifica métricas de Product Ads (cliques, impressões, CTR, conversão, investimento) com a margem real da operação.",
              "Ranqueia campanhas e anúncios por performance para priorizar o que escalar, corrigir ou pausar.",
              "Opera em regime D-1 para Product Ads — métricas consolidadas de dias fechados, sem ilusão do dia em andamento.",
            ],
            screenshot: {
              light: "/lp-hero/img-hero-dark2.png",
              dark: "/lp-hero/img-hero-dark2.png",
            },
          },
        ],
      },
    ],
    faq: [
      {
        q: "Qual ACOS é considerado bom no Mercado Livre?",
        a: "Depende da margem do produto. Um ACOS de 15% pode ser excelente em produto com margem de 40%, mas devastador em produto com margem de 10%. Sempre cruze ACOS com margem real.",
      },
      {
        q: "Devo pausar campanha com poucos cliques?",
        a: "Não necessariamente. Campanhas novas precisam de período de aprendizado. Avalie após pelo menos 7–14 dias com dados consolidados e volume mínimo de impressões.",
      },
      {
        q: "Product Ads consolida dados do dia atual?",
        a: "Não de forma confiável para decisão. O dia em andamento ainda está sendo processado. Use ontem e períodos fechados para análise operacional.",
      },
      {
        q: "Quantas campanhas devo ter ativas?",
        a: "Menos é mais quando você não tem controle. Comece com campanhas por categoria ou por produto campeão, e só expanda quando tiver ROI positivo comprovado.",
      },
    ],
    relatedSlugs: [
      "glossario-metricas-marketing-marketplace",
      "como-saber-se-anuncios-dao-retorno",
    ],
    cta: {
      headline: "Controle suas campanhas com contexto real.",
      sub: "Veja Product Ads, margem e ROI no mesmo painel — sem alternar entre ferramentas.",
    },
  },
  {
    slug: "como-saber-se-anuncios-dao-retorno",
    category: "anuncios",
    title: "Como saber se seus anúncios estão dando retorno (ROI)",
    description:
      "Aprenda a calcular ROI de Product Ads no Mercado Livre, interpretar ROAS e ACOS com margem real, e identificar campanhas que vendem mas não retornam.",
    keywords: [
      "roi product ads mercado livre",
      "roas mercado livre",
      "retorno anúncios ml",
      "acos mercado livre",
      "anúncio dando prejuízo",
    ],
    readTimeMin: 7,
    publishedAt: "2026-06-08",
    updatedAt: "2026-06-10",
    directAnswer:
      "Para saber se seus anúncios dão retorno, calcule o ROI cruzando a receita gerada pelos ads com o investimento e, principalmente, com a margem real do produto — não só o faturamento bruto. ROI positivo significa que cada real investido em ads retorna mais do que o custo total da venda.",
    sections: [
      {
        id: "roi-vs-metricas-vaidade",
        title: "ROI real vs. métricas de vaidade",
        blocks: [
          {
            type: "paragraph",
            text: "Clicou 500 vezes, converteu 30 vendas, ACOS de 12% — parece ótimo. Mas se o produto tem margem de 8% depois de taxas e frete, você está financiando vendas com prejuízo.",
          },
          {
            type: "paragraph",
            text: "ROI de verdade só existe quando você cruza o retorno dos anúncios com o lucro líquido — não com o faturamento bruto.",
          },
        ],
      },
      {
        id: "formulas",
        title: "Fórmulas de retorno",
        blocks: [
          {
            type: "formula",
            label: "ROAS (Return on Ad Spend)",
            expression: "Receita gerada pelos ads ÷ Investimento em ads",
          },
          {
            type: "formula",
            label: "ACOS (Advertising Cost of Sales)",
            expression: "(Investimento em ads ÷ Receita de ads) × 100",
          },
          {
            type: "formula",
            label: "ROI com margem real",
            expression:
              "(Margem líquida das vendas via ads − Investimento em ads) ÷ Investimento em ads × 100",
          },
          {
            type: "callout",
            title: "Exemplo rápido",
            text: "Investiu R$ 1.000 em ads, gerou R$ 5.000 em vendas (ROAS 5×). Mas a margem líquida dessas vendas é R$ 800 (16%). Resultado: ROI real de −20% — você perdeu R$ 200.",
          },
        ],
      },
      {
        id: "como-avaliar",
        title: "Como avaliar se o anúncio retorna",
        blocks: [
          {
            type: "list",
            ordered: true,
            items: [
              "Identifique as vendas atribuídas aos anúncios no período (preferencialmente dias fechados).",
              "Calcule a margem líquida dessas vendas — não o faturamento.",
              "Subtraia o investimento em ads.",
              "Se o resultado for positivo, o anúncio retorna. Se negativo, pausar ou ajustar.",
              "Compare ROI entre campanhas para realocar budget das piores para as melhores.",
            ],
          },
        ],
      },
      {
        id: "sinais-alerta",
        title: "Sinais de alerta",
        blocks: [
          {
            type: "list",
            items: [
              "ROAS alto mas margem do produto baixa — vende muito, lucra pouco.",
              "Investimento crescente com ROI estável ou caindo — escala sem retorno.",
              "Campanha ativa há mais de 14 dias com ROI negativo — pausar e reavaliar.",
              "CTR baixo (< 0,5%) com investimento alto — anúncio ou produto com problema de relevância.",
            ],
          },
        ],
      },
      {
        id: "orbmetrics",
        title: "Como a OrbMetrics resolve isso",
        blocks: [
          {
            type: "orbmetrics",
            title: "ROI com margem, não só com faturamento",
            bullets: [
              "Ranqueia anúncios e campanhas por ROI real — cruzando investimento em ads com margem líquida da operação.",
              "Mostra quais anúncios estão queimando margem mesmo com boas métricas de vaidade.",
              "Permite comparar campanhas no mesmo período para realocar verba com segurança.",
            ],
            screenshot: {
              light: "/lp-hero/img-hero-dark2.png",
              dark: "/lp-hero/img-hero-dark2.png",
            },
          },
        ],
      },
    ],
    faq: [
      {
        q: "ROAS de quanto é bom?",
        a: "Depende da margem. ROAS 4× em produto com margem de 30% é excelente. ROAS 4× em produto com margem de 10% ainda pode dar prejuízo. Sempre cruze ROAS com margem.",
      },
      {
        q: "Como saber quais vendas vieram de anúncios?",
        a: "O relatório de Product Ads do Mercado Livre atribui vendas por campanha e anúncio. A OrbMetrics consolida isso automaticamente e cruza com a margem do produto.",
      },
      {
        q: "Devo cortar ads se o ROI for levemente negativo?",
        a: "Se o ROI está negativo há mais de uma semana com volume significativo, sim. Se é campanha nova com poucos dados, aguarde consolidação de pelo menos 7 dias fechados.",
      },
      {
        q: "ROI e ACOS são a mesma coisa?",
        a: "Não. ACOS mede quanto da receita vai para ads. ROI mede o retorno financeiro real considerando todos os custos. ACOS baixo não garante lucro.",
      },
    ],
    relatedSlugs: [
      "glossario-metricas-marketing-marketplace",
      "como-analisar-produtos-que-dao-lucro",
    ],
    cta: {
      headline: "Descubra quais anúncios realmente retornam.",
      sub: "Ranqueie campanhas por ROI com margem real — e pare de financiar ads que drenam lucro.",
    },
  },
  {
    slug: "como-substituir-planilha-controle-vendas",
    category: "operacao",
    title: "Como sair das planilhas e controlar vendas no marketplace",
    description:
      "Guia prático para substituir planilhas de controle de vendas no Mercado Livre por um painel automatizado: o que trackear, limites da planilha e como migrar sem perder dados.",
    keywords: [
      "planilha controle vendas mercado livre",
      "substituir planilha marketplace",
      "controle vendas ml",
      "dashboard vendas mercado livre",
      "gestão vendas marketplace",
    ],
    readTimeMin: 7,
    publishedAt: "2026-06-08",
    updatedAt: "2026-06-10",
    directAnswer:
      "Para sair das planilhas e controlar vendas no marketplace, centralize em um painel que puxe dados automaticamente do Mercado Livre — pedidos, taxas, frete, CMV e anúncios — em vez de exportar CSV e somar na mão. O critério é: se você gasta mais de 2 horas por semana atualizando planilha, já passou da hora de automatizar.",
    sections: [
      {
        id: "limite-planilha",
        title: "O limite da planilha",
        blocks: [
          {
            type: "paragraph",
            text: "Planilha funciona no começo. Com 50 pedidos por mês e um SKU, dá conta. Quando a operação cresce — mais produtos, mais contas, Product Ads, promoções — a planilha vira gargalo.",
          },
          {
            type: "list",
            items: [
              "Dados defasados — você decide com informação de ontem ou de semana passada.",
              "Erro humano — fórmula quebrada, CMV desatualizado, taxa errada.",
              "Fragmentação — uma planilha de vendas, outra de ads, outra de estoque.",
              "Tempo perdido — 2 a 5 horas por semana só para manter atualizado.",
              "Sem comparativo — difícil ver tendência e evolução entre períodos.",
            ],
          },
        ],
      },
      {
        id: "o-que-trackear",
        title: "O que um bom controle precisa trackear",
        blocks: [
          {
            type: "table",
            headers: ["Área", "Métricas essenciais"],
            rows: [
              ["Vendas", "Faturamento, pedidos, ticket médio, evolução por período"],
              ["Margem", "CMV, taxas ML, frete, impostos, lucro líquido"],
              ["Produtos", "Ranking por margem e volume, SKUs campeões e drenos"],
              ["Anúncios", "Investimento, ROI, campanhas ativas, ACOS"],
              ["Promoções", "Impacto de cupons e campanhas na margem"],
            ],
          },
        ],
      },
      {
        id: "como-migrar",
        title: "Como migrar da planilha sem trauma",
        blocks: [
          {
            type: "list",
            ordered: true,
            items: [
              "Liste o que sua planilha atual calcula — margem, ads, ranking, promoções.",
              "Cadastre o CMV dos produtos na nova ferramenta (é o único dado que não vem do marketplace).",
              "Conecte sua conta do Mercado Livre — pedidos, taxas e frete entram automaticamente.",
              "Rode em paralelo por 1–2 semanas — compare números da planilha com o painel.",
              "Quando os números baterem, desligue a planilha.",
            ],
          },
        ],
      },
      {
        id: "orbmetrics",
        title: "Como a OrbMetrics resolve isso",
        blocks: [
          {
            type: "orbmetrics",
            title: "Do Excel ao painel em minutos",
            bullets: [
              "Conecta sua conta do Mercado Livre e centraliza vendas, margem, anúncios e produtos — sem exportar nada.",
              "Atualiza automaticamente conforme pedidos chegam — zero manutenção de planilha.",
              "Suporta multi-contas para quem opera mais de uma loja no ML.",
            ],
            screenshot: {
              light: "/lp-hero/img-hero-dark1.png",
              dark: "/lp-hero/img-hero-dark1.png",
            },
          },
        ],
      },
    ],
    faq: [
      {
        q: "Perco meus dados históricos ao migrar?",
        a: "A OrbMetrics faz onboarding com histórico dos últimos dias ao conectar a conta. Para histórico mais longo, mantenha a planilha como referência até acumular dados suficientes no painel.",
      },
      {
        q: "Ainda preciso de planilha para algo?",
        a: "CMV e custos fixos são cadastrados na plataforma. Para projeções financeiras ou fluxo de caixa detalhado, planilha complementar ainda pode fazer sentido — mas não para controle operacional diário.",
      },
      {
        q: "Quanto tempo leva para configurar?",
        a: "Conectar a conta leva poucos minutos. Cadastrar CMV dos produtos é o passo mais trabalhoso — mas é feito uma vez e atualizado conforme necessário.",
      },
      {
        q: "Funciona com mais de uma conta de ML?",
        a: "Sim. A OrbMetrics suporta multi-contas com visão consolidada ou separada por loja.",
      },
    ],
    relatedSlugs: [
      "como-calcular-lucro-mercado-livre",
      "como-analisar-produtos-que-dao-lucro",
    ],
    cta: {
      headline: "Pare de atualizar planilha.",
      sub: "Conecte o Mercado Livre e tenha vendas, margem e anúncios atualizados automaticamente.",
    },
  },
  {
    slug: "como-analisar-produtos-que-dao-lucro",
    category: "produtos",
    title: "Como analisar quais produtos realmente dão lucro",
    description:
      "Aprenda a identificar produtos campeões e drenos de margem no Mercado Livre: ranking por lucro, análise de SKU e como priorizar estoque e anúncios com base em margem real.",
    keywords: [
      "como saber qual produto dá mais lucro ml",
      "produtos mais lucrativos mercado livre",
      "análise de produtos marketplace",
      "ranking produtos margem",
      "sku campeão mercado livre",
    ],
    readTimeMin: 8,
    publishedAt: "2026-06-08",
    updatedAt: "2026-06-10",
    directAnswer:
      "Para saber quais produtos dão mais lucro, ranqueie seus SKUs por margem líquida (não por faturamento) — descontando CMV, taxas, frete, impostos e custo de ads por produto. O produto que mais vende nem sempre é o que mais lucra.",
    sections: [
      {
        id: "faturamento-vs-lucro",
        title: "Faturamento alto não é lucro alto",
        blocks: [
          {
            type: "paragraph",
            text: "O erro mais comum de sellers em crescimento: escalar o produto que mais vende sem verificar se ele mais lucra. Um SKU com 40% do faturamento pode representar apenas 15% do lucro — enquanto um produto menor sustenta a operação.",
          },
          {
            type: "callout",
            title: "Regra prática",
            text: "Sempre ranqueie por margem líquida, não por volume de vendas. O ranking de faturamento engana; o ranking de lucro decide.",
          },
        ],
      },
      {
        id: "como-ranquear",
        title: "Como ranquear produtos por lucro",
        blocks: [
          {
            type: "list",
            ordered: true,
            items: [
              "Para cada SKU, calcule: faturamento − comissão − frete − CMV − impostos − ads = lucro líquido.",
              "Divida o lucro líquido pelo faturamento para obter a margem percentual.",
              "Ordene do maior para o menor lucro absoluto (R$).",
              "Identifique os top 20% que geram 80% do lucro — seus campeões.",
              "Identifique SKUs com margem negativa ou abaixo de 10% — candidatos a pausa ou ajuste de preço.",
            ],
          },
        ],
      },
      {
        id: "exemplo",
        title: "Exemplo: três produtos, três realidades",
        blocks: [
          {
            type: "table",
            headers: ["Produto", "Faturamento", "Margem %", "Lucro R$", "Ranking faturamento", "Ranking lucro"],
            rows: [
              ["Tênis Runner Pro", "R$ 18.200", "22%", "R$ 4.004", "1º", "1º"],
              ["Meia Esportiva Pack", "R$ 12.400", "8%", "R$ 992", "2º", "3º"],
              ["Boné Casual", "R$ 4.000", "35%", "R$ 1.400", "3º", "2º"],
            ],
          },
          {
            type: "paragraph",
            text: "O Tênis lidera faturamento e lucro — escale. O Boné tem menos volume mas margem excelente — vale investir em ads. A Meia vende bem mas quase não lucra — ajuste preço, CMV ou pause.",
          },
        ],
      },
      {
        id: "decisoes",
        title: "Decisões que o ranking permite",
        blocks: [
          {
            type: "list",
            items: [
              "Escalar: produtos com margem alta e volume crescente — mais estoque, mais ads.",
              "Ajustar preço: produtos com volume mas margem baixa — teste aumento de 5–10%.",
              "Pausar ads: produtos anunciados com ROI negativo — pare de financiar prejuízo.",
              "Descontinuar: SKUs com margem negativa persistente — libere estoque e capital.",
            ],
          },
        ],
      },
      {
        id: "orbmetrics",
        title: "Como a OrbMetrics resolve isso",
        blocks: [
          {
            type: "orbmetrics",
            title: "Ranking de produtos por margem real",
            bullets: [
              "Lista todos os SKUs ranqueados por lucro líquido e margem percentual — atualizado automaticamente.",
              "Cruza performance de cada produto com investimento em Product Ads para ver ROI por SKU.",
              "Permite filtrar por período, conta e categoria para decisões contextuais.",
            ],
            screenshot: {
              light: "/lp-hero/img-hero-dark1.png",
              dark: "/lp-hero/img-hero-dark1.png",
            },
          },
        ],
      },
    ],
    faq: [
      {
        q: "Com que frequência devo revisar o ranking de produtos?",
        a: "Semanalmente para operações em crescimento. Quinzenalmente para operações estáveis. Sempre que lançar produto novo ou mudar preço.",
      },
      {
        q: "Produto com margem baixa mas alto volume — devo manter?",
        a: "Depende. Se ele puxa tráfego para outros produtos (efeito vitrine), pode valer a pena. Se é isolado e não lucra, ajuste preço ou descontinue.",
      },
      {
        q: "Como a OrbMetrics calcula margem por produto?",
        a: "Cruza o CMV cadastrado com as vendas reais de cada SKU, descontando taxas, frete e impostos automaticamente. O resultado é margem líquida por produto e por período.",
      },
      {
        q: "Preciso cadastrar CMV de todos os produtos?",
        a: "Sim, para margem precisa. Produtos sem CMV cadastrado aparecem sem margem calculada — incentive o cadastro completo.",
      },
    ],
    relatedSlugs: [
      "como-calcular-lucro-mercado-livre",
      "como-saber-se-anuncios-dao-retorno",
    ],
    cta: {
      headline: "Descubra seus produtos campeões.",
      sub: "Ranqueie SKUs por margem real e decida o que escalar, ajustar ou pausar com clareza.",
    },
  },
  {
    slug: "glossario-metricas-marketing-marketplace",
    category: "anuncios",
    title: "O que é ROAS, ACOS, ROI e outras métricas de marketing",
    description:
      "O que é ROAS? O que é ACOS? O que é ROI, CTR, CPC, CMV e margem de contribuição? Glossário completo das siglas de Product Ads e gestão de marketplace no Mercado Livre, com fórmulas e exemplos.",
    keywords: [
      "o que é ROAS",
      "o que é ACOS",
      "o que é ROI",
      "o que é CTR",
      "o que é CPC",
      "o que é CPM",
      "o que é CMV",
      "o que é TACOS",
      "o que é margem de contribuição",
      "siglas marketing marketplace",
      "métricas product ads mercado livre",
    ],
    readTimeMin: 12,
    publishedAt: "2026-06-10",
    updatedAt: "2026-06-10",
    directAnswer:
      "ROAS é o retorno em receita por real investido em ads. ACOS é a porcentagem da receita gasta em ads. ROI é o lucro real após todos os custos. CTR mede cliques por impressão; CPC é o custo por clique; CMV é o custo do produto vendido. Cada sigla responde uma pergunta diferente — este guia explica uma a uma.",
    sections: [
      {
        id: "introducao",
        title: "Por que sellers buscam 'o que é ROAS, ACOS, ROI…'",
        blocks: [
          {
            type: "paragraph",
            text: "Se você pesquisou o que é ROAS, o que é ACOS ou o que é ROI, provavelmente está tentando entender se seus anúncios no Mercado Livre estão dando retorno de verdade. Essas siglas aparecem em todo painel de Product Ads — mas raramente vêm com explicação clara.",
          },
          {
            type: "paragraph",
            text: "Abaixo, cada métrica tem sua própria seção no formato direto: o que é, como calcular, exemplo prático e quando usar na sua operação.",
          },
        ],
      },
      {
        id: "o-que-e-roas",
        title: "O que é ROAS?",
        blocks: [
          {
            type: "paragraph",
            text: "ROAS (Return on Ad Spend) é a métrica que mostra quantos reais de receita em vendas cada real investido em anúncios gerou. Se você investiu R$ 100 em Product Ads e isso trouxe R$ 500 em vendas atribuídas aos ads, seu ROAS é 5× (ou 500%).",
          },
          {
            type: "formula",
            label: "Fórmula do ROAS",
            expression: "ROAS = Receita gerada pelos ads ÷ Investimento em ads",
          },
          {
            type: "callout",
            title: "Exemplo prático",
            text: "Investimento: R$ 800. Receita via ads: R$ 3.200. ROAS = 3.200 ÷ 800 = 4×. Cada R$ 1 em ads gerou R$ 4 em vendas.",
          },
          {
            type: "paragraph",
            text: "ROAS alto parece ótimo, mas não garante lucro — ele ignora CMV, taxas do marketplace, frete e impostos. Use ROAS para comparar campanhas entre si; use ROI para saber se você realmente ganhou dinheiro.",
          },
        ],
      },
      {
        id: "o-que-e-acos",
        title: "O que é ACOS?",
        blocks: [
          {
            type: "paragraph",
            text: "ACOS (Advertising Cost of Sales) é a porcentagem da receita de vendas que foi gasta em anúncios. Enquanto ROAS mostra quanto você ganhou por real investido, ACOS mostra quanto da receita 'voltou' para pagar ads.",
          },
          {
            type: "formula",
            label: "Fórmula do ACOS",
            expression: "ACOS = (Investimento em ads ÷ Receita de ads) × 100",
          },
          {
            type: "callout",
            title: "Exemplo prático",
            text: "Investimento: R$ 500. Receita via ads: R$ 2.500. ACOS = (500 ÷ 2.500) × 100 = 20%. Ou seja, 20% do faturamento dos ads foi para pagar os próprios anúncios.",
          },
          {
            type: "paragraph",
            text: "ROAS e ACOS são inversos: ROAS 5× = ACOS 20%. ROAS 4× = ACOS 25%. Quanto maior o ROAS, menor o ACOS. ACOS 'bom' depende da margem do produto — um ACOS de 15% é excelente se a margem for 30%, mas devastador se a margem for 10%.",
          },
        ],
      },
      {
        id: "o-que-e-roi",
        title: "O que é ROI?",
        blocks: [
          {
            type: "paragraph",
            text: "ROI (Return on Investment) é o retorno financeiro real de um investimento — depois de descontar todos os custos, não só o valor bruto de vendas. No contexto de Product Ads, ROI cruza o investimento em anúncios com a margem líquida que sobrou na operação.",
          },
          {
            type: "formula",
            label: "Fórmula do ROI (com margem real)",
            expression:
              "ROI = (Margem líquida das vendas via ads − Investimento em ads) ÷ Investimento em ads × 100",
          },
          {
            type: "callout",
            title: "Exemplo prático",
            text: "Investiu R$ 1.000 em ads. Gerou R$ 5.000 em vendas (ROAS 5×). Mas a margem líquida dessas vendas é R$ 800. ROI = (800 − 1.000) ÷ 1.000 × 100 = −20%. ROAS bonito, prejuízo real.",
          },
          {
            type: "paragraph",
            text: "ROI é a métrica que deve decidir se você pausa, escala ou mantém uma campanha. ROAS e ACOS são úteis, mas incompletos sem margem.",
          },
        ],
      },
      {
        id: "o-que-e-tacos",
        title: "O que é TACOS?",
        blocks: [
          {
            type: "paragraph",
            text: "TACOS (Total Advertising Cost of Sales) é a porcentagem do faturamento total da loja — não só das vendas via ads — que foi gasta em anúncios. Mostra o peso de Product Ads na operação como um todo.",
          },
          {
            type: "formula",
            label: "Fórmula do TACOS",
            expression: "TACOS = (Investimento em ads ÷ Faturamento total da loja) × 100",
          },
          {
            type: "paragraph",
            text: "Use TACOS para definir budget mensal de ads e entender se o investimento em publicidade está proporcional ao tamanho da operação. Um TACOS de 8% em loja com margem de 25% é saudável; o mesmo TACOS com margem de 12% pode ser agressivo demais.",
          },
        ],
      },
      {
        id: "o-que-e-ctr",
        title: "O que é CTR?",
        blocks: [
          {
            type: "paragraph",
            text: "CTR (Click-Through Rate), ou taxa de cliques, mede quantas pessoas clicaram no seu anúncio em relação ao total de impressões. É o principal indicador de relevância: título, imagem, preço e posicionamento atraem clique ou não.",
          },
          {
            type: "formula",
            label: "Fórmula do CTR",
            expression: "CTR = (Cliques ÷ Impressões) × 100",
          },
          {
            type: "paragraph",
            text: "CTR abaixo de 0,5% em Product Ads geralmente indica problema de relevância. CTR saudável varia por categoria, mas fica entre 0,5% e 1%+. CTR alto com poucas vendas aponta para problema na página do produto — preço, frete, avaliações ou estoque.",
          },
        ],
      },
      {
        id: "o-que-e-cpc",
        title: "O que é CPC?",
        blocks: [
          {
            type: "paragraph",
            text: "CPC (Cost per Click), ou custo por clique, é quanto você paga em média cada vez que alguém clica no seu anúncio. Depende do lance, da concorrência da categoria e da qualidade do anúncio.",
          },
          {
            type: "formula",
            label: "Fórmula do CPC",
            expression: "CPC = Investimento em ads ÷ Número de cliques",
          },
          {
            type: "callout",
            title: "Exemplo prático",
            text: "Gastou R$ 200 em ads e recebeu 80 cliques. CPC = R$ 2,50 por clique. Se a taxa de conversão é 3%, cada venda via clique custa ~R$ 83 em ads.",
          },
        ],
      },
      {
        id: "o-que-e-cpm",
        title: "O que é CPM?",
        blocks: [
          {
            type: "paragraph",
            text: "CPM (Cost per Mille) é o custo para exibir seu anúncio 1.000 vezes. É mais usado em mídia de awareness; em Product Ads do Mercado Livre, CPC e CTR costumam ser mais acionáveis para o seller.",
          },
          {
            type: "formula",
            label: "Fórmula do CPM",
            expression: "CPM = (Investimento em ads ÷ Impressões) × 1.000",
          },
        ],
      },
      {
        id: "o-que-e-taxa-de-conversao",
        title: "O que é taxa de conversão?",
        blocks: [
          {
            type: "paragraph",
            text: "Taxa de conversão mede quantos cliques no anúncio viraram vendas. Responde: das pessoas que chegaram ao produto pelo ad, quantas compraram?",
          },
          {
            type: "formula",
            label: "Fórmula da taxa de conversão",
            expression: "Taxa de conversão = (Vendas ÷ Cliques) × 100",
          },
          {
            type: "paragraph",
            text: "Em marketplace, taxa de conversão típica fica entre 2% e 8% para produtos bem posicionados. CTR bom com conversão baixa indica que o anúncio atrai, mas a página do produto não fecha a venda.",
          },
        ],
      },
      {
        id: "o-que-e-cmv",
        title: "O que é CMV?",
        blocks: [
          {
            type: "paragraph",
            text: "CMV (Custo da Mercadoria Vendida) é quanto você pagou para adquirir ou produzir cada produto vendido. É o custo direto do SKU — sem ele, nenhum cálculo de margem ou ROI é confiável.",
          },
          {
            type: "formula",
            label: "Fórmula do CMV no período",
            expression: "CMV total = Custo unitário de cada SKU × Quantidade vendida",
          },
          {
            type: "callout",
            title: "Dado que só você tem",
            text: "O Mercado Livre sabe quanto você vendeu e quanto cobrou de taxa. O custo do produto vem do seu cadastro. Ferramentas como a OrbMetrics cruzam CMV com vendas automaticamente para calcular margem real.",
          },
        ],
      },
      {
        id: "o-que-e-margem-de-contribuicao",
        title: "O que é margem de contribuição?",
        blocks: [
          {
            type: "paragraph",
            text: "Margem de contribuição é o que sobra de cada venda depois de descontar CMV, taxas do marketplace, frete e impostos — antes de Product Ads e custos fixos. Mostra se o produto 'paga' a operação por si só.",
          },
          {
            type: "formula",
            label: "Fórmula da margem de contribuição",
            expression:
              "Margem de contribuição = Faturamento − CMV − Taxas ML − Frete − Impostos",
          },
        ],
      },
      {
        id: "o-que-e-margem-liquida",
        title: "O que é margem líquida?",
        blocks: [
          {
            type: "paragraph",
            text: "Margem líquida é o lucro final — o que realmente sobra depois de todos os custos variáveis do pedido, incluindo Product Ads. É o número que deve guiar decisões de escalar, pausar ou ajustar preço.",
          },
          {
            type: "formula",
            label: "Fórmula da margem líquida",
            expression: "Margem líquida = Margem de contribuição − Product Ads − outros custos",
          },
        ],
      },
      {
        id: "quando-usar",
        title: "Qual métrica usar em cada decisão",
        blocks: [
          {
            type: "table",
            headers: ["Decisão", "Métrica certa", "Métrica errada (armadilha)"],
            rows: [
              ["Pausar ou manter campanha", "ROI com margem real", "Só ROAS ou ACOS"],
              ["Ajustar lance do anúncio", "CPC + taxa de conversão", "Só impressões"],
              ["Melhorar criativo do anúncio", "CTR", "Só investimento total"],
              ["Escalar produto", "Margem líquida + volume", "Só faturamento"],
              ["Definir budget mensal de ads", "TACOS + ROI por campanha", "Só ROAS isolado"],
              ["Precificar produto", "Margem de contribuição", "Só ticket médio"],
            ],
          },
        ],
      },
      {
        id: "erros-comuns",
        title: "Erros comuns com siglas",
        blocks: [
          {
            type: "list",
            items: [
              "Celebrar ROAS alto sem verificar margem do produto — vende muito, lucra pouco.",
              "Comparar ACOS entre categorias diferentes — margens distintas exigem ACOS distintos.",
              "Usar ROI e ROAS como sinônimos — ROAS ignora CMV, taxas e frete.",
              "Olhar CTR sem contexto de CPC — clique barato que não converte não serve.",
              "Confundir margem bruta com margem líquida — a diferença pode ser 20+ pontos percentuais.",
              "Decidir com dados do dia corrente em Product Ads — use dias fechados (D-1).",
            ],
          },
        ],
      },
      {
        id: "orbmetrics",
        title: "Como a OrbMetrics organiza essas métricas",
        blocks: [
          {
            type: "orbmetrics",
            title: "Todas as siglas no mesmo contexto",
            bullets: [
              "Exibe ROAS, ACOS, CTR, CPC e investimento de Product Ads lado a lado com margem real da operação.",
              "Ranqueia campanhas e produtos por ROI — não só por métricas de vaidade.",
              "Opera em D-1 para ads: métricas consolidadas de dias fechados, sem ruído do dia em andamento.",
            ],
            screenshot: {
              light: "/lp-hero/img-hero-dark2.png",
              dark: "/lp-hero/img-hero-dark2.png",
            },
          },
        ],
      },
    ],
    faq: [
      {
        q: "O que é ROAS?",
        a: "ROAS (Return on Ad Spend) é quantos reais de receita em vendas cada real investido em anúncios gerou. Fórmula: receita de ads ÷ investimento em ads. ROAS 4× significa R$ 4 em vendas para cada R$ 1 em ads.",
      },
      {
        q: "O que é ACOS?",
        a: "ACOS (Advertising Cost of Sales) é a porcentagem da receita de vendas gasta em anúncios. Fórmula: (investimento em ads ÷ receita de ads) × 100. ACOS 20% significa que 20% do faturamento dos ads foi para pagar publicidade.",
      },
      {
        q: "O que é ROI?",
        a: "ROI (Return on Investment) é o retorno financeiro real após todos os custos — CMV, taxas, frete, impostos e ads. Diferente do ROAS, o ROI considera se você realmente lucrou, não só quanto vendeu.",
      },
      {
        q: "O que é CTR?",
        a: "CTR (Click-Through Rate) é a taxa de cliques: quantas pessoas clicaram no anúncio em relação às impressões. Fórmula: (cliques ÷ impressões) × 100. Mede a relevância do anúncio.",
      },
      {
        q: "Qual a diferença entre ROAS e ROI?",
        a: "ROAS compara receita de ads com investimento em ads. ROI considera o lucro real depois de todos os custos. ROAS pode ser alto e ROI negativo se a margem do produto for baixa.",
      },
      {
        q: "O que é CMV?",
        a: "CMV (Custo da Mercadoria Vendida) é o custo de compra ou produção de cada produto vendido. Sem CMV cadastrado, não é possível calcular margem ou ROI com precisão.",
      },
    ],
    relatedSlugs: [
      "como-saber-se-anuncios-dao-retorno",
      "como-controlar-campanhas-product-ads",
    ],
    cta: {
      headline: "Pare de decifrar siglas na mão.",
      sub: "Veja ROAS, ACOS, ROI e margem real no mesmo painel — com as métricas certas para cada decisão.",
    },
  },
];

export function getGuideBySlug(slug: string): Guide | undefined {
  return GUIDES.find((g) => g.slug === slug);
}

export function getGuidesByCategory(category: GuideCategory | "all"): Guide[] {
  if (category === "all") return GUIDES;
  return GUIDES.filter((g) => g.category === category);
}

export function getAllGuideSlugs(): string[] {
  return GUIDES.map((g) => g.slug);
}

export function getRelatedGuides(slugs: string[]): Guide[] {
  return slugs
    .map((slug) => getGuideBySlug(slug))
    .filter((g): g is Guide => g !== undefined);
}

/** Roadmap editorial — próximos guias com alto potencial de busca orgânica. */
export const PLANNED_GUIDES: Array<{
  slug: string;
  title: string;
  category: GuideCategory;
  targetKeywords: string[];
}> = [
  {
    slug: "como-funciona-product-ads-mercado-livre",
    title: "Como funciona Product Ads no Mercado Livre",
    category: "anuncios",
    targetKeywords: [
      "como funciona product ads mercado livre",
      "product ads mercado livre tutorial",
    ],
  },
  {
    slug: "taxas-mercado-livre-quanto-cobra",
    title: "Taxas do Mercado Livre: quanto o ML cobra do seller",
    category: "margem",
    targetKeywords: [
      "taxas mercado livre",
      "quanto mercado livre cobra",
      "comissão mercado livre",
    ],
  },
  {
    slug: "como-precificar-produto-mercado-livre-com-margem",
    title: "Como precificar produto no Mercado Livre com margem",
    category: "produtos",
    targetKeywords: [
      "como precificar produto mercado livre",
      "precificação marketplace margem",
    ],
  },
];
