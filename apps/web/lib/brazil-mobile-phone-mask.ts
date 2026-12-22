const BR_COUNTRY_DIGITS = "55";

/** Comprimento máximo do valor exibido: `(11) 9 9900-0000`. */
export const BR_MOBILE_PHONE_MASK_MAX_CHARS = 16;

function extractUpTo11BrazilMobileDigits(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith(BR_COUNTRY_DIGITS) && digits.length > 11) {
    digits = digits.slice(BR_COUNTRY_DIGITS.length);
  }
  return digits.slice(0, 11);
}

/** Máscara progressiva para celular BR: `(DD) 9 XXXX-XXXX` (11 dígitos). */
export function maskBrazilMobilePhone(raw: string): string {
  const digits = extractUpTo11BrazilMobileDigits(raw);
  if (digits.length === 0) return "";
  if (digits.length === 1) return `(${digits}`;
  if (digits.length === 2) return `(${digits})`;

  const ddd = digits.slice(0, 2);
  const rest = digits.slice(2);
  let out = `(${ddd}) ${rest[0]}`;
  if (rest.length === 1) return out;

  const tail = rest.slice(1);
  out += ` ${tail.slice(0, 4)}`;
  if (tail.length <= 4) return out;

  out += `-${tail.slice(4, 8)}`;
  return out;
}
