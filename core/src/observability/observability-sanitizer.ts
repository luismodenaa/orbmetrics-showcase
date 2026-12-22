import { Prisma } from "@prisma/client";

const MAX_TEXT_CHARS = 4_000;
const MAX_JSON_CHARS = 20_000;
const MAX_DEPTH = 8;
const MAX_ARRAY_ITEMS = 100;
const REDACTED_VALUE = "[REDACTED]";

const SENSITIVE_KEY_PATTERN =
  /(authorization|\bauth\b|cookie|password|passphrase|secret|token|access[_-]?token|refresh[_-]?token|client[_-]?secret|api[_-]?key|private[_-]?key|signature|endpoint|p256dh|vapid|email|phone|requestip|ipaddress|xforwardedfor|xrealip|cpf|cnpj|tax[_-]?id|document|address|buyer(?:name|nickname|email)|first[_-]?name|last[_-]?name|full[_-]?name)/i;

const SENSITIVE_TEXT_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]"],
  [
    /([?&](?:access_token|refresh_token|token|api_key|apikey|client_secret)=)[^&#\s]+/gi,
    "$1[REDACTED]",
  ],
  [
    /(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s/]+@/gi,
    "$1[REDACTED]@",
  ],
  [
    /("(?:access_token|refresh_token|token|password|secret|client_secret|endpoint|p256dh|auth|vapid_private_key)"\s*:\s*")[^"]*"/gi,
    '$1[REDACTED]"',
  ],
  [
    /(\b(?:access[_-]?token|refresh[_-]?token|token|password|secret|client[_-]?secret|api[_-]?key|private[_-]?key|endpoint|p256dh|auth|vapid_private_key)=)[^\s,;]+/gi,
    "$1[REDACTED]",
  ],
  [
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    "[REDACTED_EMAIL]",
  ],
  [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, "[REDACTED_CPF]"],
  [/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, "[REDACTED_CNPJ]"],
  [
    /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
    "[REDACTED_IP]",
  ],
];

export function sanitizeObservabilityText(
  value: string,
  maxChars = MAX_TEXT_CHARS,
): string {
  let sanitized = value;
  for (const [pattern, replacement] of SENSITIVE_TEXT_PATTERNS) {
    sanitized = sanitized.replace(pattern, replacement);
  }

  return sanitized.length > maxChars
    ? `${sanitized.slice(0, maxChars)}...[truncated]`
    : sanitized;
}

export function toSanitizedJson(
  value: unknown,
  maxChars = MAX_JSON_CHARS,
): Prisma.InputJsonValue | undefined {
  const normalized = normalizeValue(value, new WeakSet<object>(), 0);
  if (normalized === undefined) {
    return undefined;
  }

  const serialized = JSON.stringify(normalized);
  if (serialized.length <= maxChars) {
    return normalized;
  }

  return {
    truncated: true,
    originalLength: serialized.length,
    preview: sanitizeObservabilityText(serialized, maxChars),
  } satisfies Prisma.InputJsonObject;
}

function normalizeValue(
  value: unknown,
  seen: WeakSet<object>,
  depth: number,
): Prisma.InputJsonValue | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === "string") return sanitizeObservabilityText(value);
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === "boolean") return value;
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "symbol" || typeof value === "function") {
    return String(value);
  }
  if (depth >= MAX_DEPTH) return "[MaxDepth]";

  if (value instanceof Date) return value.toISOString();
  if (value instanceof URL) return sanitizeObservabilityText(value.toString());
  if (value instanceof URLSearchParams) {
    return normalizeValue(Object.fromEntries(value.entries()), seen, depth + 1);
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeObservabilityText(value.message),
      stack: value.stack ? sanitizeObservabilityText(value.stack, 12_000) : null,
    } satisfies Prisma.InputJsonObject;
  }
  if (Buffer.isBuffer(value)) return `<Buffer ${value.length} bytes>`;

  if (Array.isArray(value)) {
    const values = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((entry) => normalizeValue(entry, seen, depth + 1) ?? null);
    if (value.length > MAX_ARRAY_ITEMS) {
      values.push(`[${value.length - MAX_ARRAY_ITEMS} more items]`);
    }
    return values;
  }

  if (typeof value === "object") {
    if (seen.has(value)) return "[Circular]";
    seen.add(value);

    const result: Record<string, Prisma.InputJsonValue> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      result[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? REDACTED_VALUE
        : normalizeValue(entry, seen, depth + 1) ?? null;
    }
    return result as Prisma.InputJsonObject;
  }

  return sanitizeObservabilityText(String(value));
}
