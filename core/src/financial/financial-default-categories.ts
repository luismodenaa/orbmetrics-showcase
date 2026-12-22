import { FinancialCategoryType, FinancialDreGroup } from "@prisma/client";

export interface DefaultFinancialCategory {
  name: string;
  type: FinancialCategoryType;
  dreGroup: FinancialDreGroup;
  sortOrder: number;
}

export const DEFAULT_FINANCIAL_CATEGORIES: DefaultFinancialCategory[] = [
  { name: "Vendas", type: FinancialCategoryType.REVENUE, dreGroup: FinancialDreGroup.REVENUE, sortOrder: 10 },
  { name: "Outras Receitas", type: FinancialCategoryType.REVENUE, dreGroup: FinancialDreGroup.OTHER, sortOrder: 20 },
  { name: "Água e Saneamento", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 100 },
  { name: "Aluguel", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 110 },
  { name: "Combustível e Transporte", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 120 },
  { name: "Consultoria e Assessoria", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 130 },
  { name: "Depreciação e Amortização", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 140 },
  { name: "Embalagens e Materiais", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.VARIABLE_COST, sortOrder: 150 },
  { name: "Encargos Sociais (INSS/FGTS)", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 160 },
  { name: "Energia Elétrica", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 170 },
  { name: "Frete e Logística", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.VARIABLE_COST, sortOrder: 180 },
  { name: "Honorários Contábeis", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 190 },
  { name: "Honorários Jurídicos", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 200 },
  { name: "Hospedagem e Infraestrutura", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 210 },
  { name: "IOF e Tarifas Bancárias", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.FINANCIAL_EXPENSE, sortOrder: 220 },
  { name: "Manutenção e Reparos", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 230 },
  { name: "Marketing e Publicidade (Google / Meta)", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 240 },
  { name: "Material de Escritório", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 250 },
  { name: "Outras Despesas Operacionais", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 260 },
  { name: "Plano de Saúde", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 270 },
  { name: "Retirada de Lucro", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.WITHDRAWAL, sortOrder: 280 },
  { name: "Seguros", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 290 },
  { name: "Serviços de Limpeza", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 300 },
  { name: "Sistemas e Software", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 310 },
  { name: "Telefone e Internet", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 320 },
  { name: "Treinamento e Capacitação", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 330 },
  { name: "Vale Transporte", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 340 },
  { name: "Viagens e Representação", type: FinancialCategoryType.EXPENSE, dreGroup: FinancialDreGroup.OPERATING_EXPENSE, sortOrder: 350 },
];
