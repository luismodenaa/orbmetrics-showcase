export const TAX_REGIMES = [
  "SIMPLES_NACIONAL",
  "LUCRO_PRESUMIDO",
  "LUCRO_REAL",
] as const;

export type TaxRegime = (typeof TAX_REGIMES)[number];
