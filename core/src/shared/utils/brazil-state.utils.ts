export const BRAZIL_STATE_CODES = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
] as const;

export type BrazilStateCode = (typeof BRAZIL_STATE_CODES)[number];

const STATE_CODE_SET = new Set<string>(BRAZIL_STATE_CODES);

const STATE_NAMES: Record<string, BrazilStateCode> = {
  acre: "AC",
  alagoas: "AL",
  amapa: "AP",
  amazonas: "AM",
  bahia: "BA",
  ceara: "CE",
  "distrito federal": "DF",
  "espirito santo": "ES",
  goias: "GO",
  maranhao: "MA",
  "mato grosso": "MT",
  "mato grosso do sul": "MS",
  "minas gerais": "MG",
  para: "PA",
  paraiba: "PB",
  parana: "PR",
  pernambuco: "PE",
  piaui: "PI",
  "rio de janeiro": "RJ",
  "rio grande do norte": "RN",
  "rio grande do sul": "RS",
  rondonia: "RO",
  roraima: "RR",
  "santa catarina": "SC",
  "sao paulo": "SP",
  sergipe: "SE",
  tocantins: "TO",
};

function normalizeStateValue(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/^br[-_\s]+/i, "")
    .replace(/\s+/g, " ");
}

export function normalizeBrazilStateCode(
  ...candidates: Array<string | null | undefined>
): BrazilStateCode | null {
  for (const candidate of candidates) {
    if (!candidate?.trim()) continue;
    const normalized = normalizeStateValue(candidate);
    const upper = normalized.toUpperCase();
    if (STATE_CODE_SET.has(upper)) return upper as BrazilStateCode;

    const byName = STATE_NAMES[normalized];
    if (byName) return byName;
  }

  return null;
}
