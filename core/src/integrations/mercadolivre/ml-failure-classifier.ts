import axios from "axios";
import {
  OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS,
  type OperationalSyncFailureClassification,
} from "../../operational-sync-failures/operational-sync-failure.types";

export const ML_NOT_FOUND_HTTP_STATUSES = new Set([404, 410]);
export const ML_AUTH_HTTP_STATUSES = new Set([401, 403]);
export const ML_VALIDATION_HTTP_STATUSES = new Set([
  400,
  405,
  406,
  409,
  411,
  412,
  413,
  415,
  422,
  423,
  424,
  428,
  431,
  451,
]);
export const ML_TRANSIENT_HTTP_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

const ML_TRANSIENT_MESSAGE_PATTERNS = [
  "could not resolve host",
  "internal_server_error",
  "econnreset",
  "etimedout",
  "socket hang up",
  "network error",
  "temporarily unavailable",
  "service unavailable",
  "gateway timeout",
  "bad gateway",
  "oops! something went wrong",
  "request timeout",
  "timeout",
  "proxy error",
  "ext connection not found",
  "internal capacity constraints",
  "try again shortly",
];

const ML_SELLER_LIGHTNING_OFFERS_UNAVAILABLE_MESSAGE =
  "seller lightning offers are not available in open platform";

export type MlFailureCategory =
  | "not_found"
  | "auth"
  | "validation"
  | "transient"
  | "provider_contract";

export interface MlFailureSignals {
  statusCode?: number | null;
  errorMessage?: string | null;
  responseBody?: unknown;
}

export interface MlFailureResolution {
  statusCode?: number | null;
  errorMessage: string;
  category: MlFailureCategory;
  classification: OperationalSyncFailureClassification;
  retryable: boolean;
}

export function extractMlFailureSignals(
  error: unknown,
  visited = new Set<object>(),
  depth = 0,
): MlFailureSignals {
  if (error && typeof error === "object") {
    if (visited.has(error) || depth >= 8) {
      return { statusCode: null, errorMessage: "Erro encadeado inválido" };
    }
    visited.add(error);
  }
  if (axios.isAxiosError(error)) {
    const statusCode = error.response?.status ?? null;
    const body = error.response?.data;
    const errorMessage =
      typeof body === "string"
        ? body
        : body
          ? JSON.stringify(body)
          : error.message;
    return { statusCode, errorMessage, responseBody: body };
  }

  const cause = extractCause(error);
  if (cause !== undefined && cause !== error) {
    return extractMlFailureSignals(cause, visited, depth + 1);
  }

  const responseLike = extractResponseLike(error);
  if (responseLike) {
    const body = responseLike.data;
    const errorMessage =
      typeof body === "string"
        ? body
        : body
          ? JSON.stringify(body)
          : extractMessage(error);
    return {
      statusCode: responseLike.status,
      errorMessage,
      responseBody: body,
    };
  }

  if (error instanceof Error) {
    return { statusCode: null, errorMessage: error.message };
  }

  try {
    return { statusCode: null, errorMessage: String(error) };
  } catch {
    return { statusCode: null, errorMessage: "Erro desconhecido" };
  }
}

function extractCause(error: unknown): unknown {
  if (!error || typeof error !== "object") return undefined;
  try {
    return Reflect.get(error, "cause");
  } catch {
    return undefined;
  }
}

export function classifyMlFailure(signals: MlFailureSignals): MlFailureResolution {
  const statusCode = signals.statusCode ?? null;
  const rawErrorMessage = (signals.errorMessage ?? "").trim() || "Erro desconhecido";
  const errorMessage = normalizeMlFailureMessage(
    rawErrorMessage,
    signals.responseBody,
  );
  const lower = `${rawErrorMessage} ${errorMessage}`.toLowerCase();
  const matchesTransientMessage = ML_TRANSIENT_MESSAGE_PATTERNS.some((pattern) =>
    lower.includes(pattern),
  );

  let category: MlFailureCategory;
  let classification: OperationalSyncFailureClassification;
  let retryable = false;

  if (statusCode !== null && ML_NOT_FOUND_HTTP_STATUSES.has(statusCode)) {
    category = "not_found";
    classification = OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.NOT_FOUND;
  } else if (statusCode !== null && ML_AUTH_HTTP_STATUSES.has(statusCode)) {
    category = "auth";
    classification = OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.AUTH_TERMINAL;
  } else if (
    (statusCode !== null && ML_TRANSIENT_HTTP_STATUSES.has(statusCode)) ||
    matchesTransientMessage
  ) {
    category = "transient";
    classification = OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.TRANSIENT_PROVIDER;
    retryable = true;
  } else if (statusCode !== null && ML_VALIDATION_HTTP_STATUSES.has(statusCode)) {
    category = "validation";
    classification = OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.VALIDATION_PROVIDER;
  } else {
    category = "provider_contract";
    classification = OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.PROVIDER_CONTRACT;
  }

  return {
    statusCode,
    errorMessage,
    category,
    classification,
    retryable,
  };
}

export function classifyMlFailureFromUnknown(error: unknown): MlFailureResolution {
  return classifyMlFailure(extractMlFailureSignals(error));
}

export function isMlSellerLightningOfferUnavailable(error: unknown): boolean {
  const signals = extractMlFailureSignals(error);
  return (
    signals.statusCode === 404 &&
    (signals.errorMessage ?? "")
      .toLowerCase()
      .includes(ML_SELLER_LIGHTNING_OFFERS_UNAVAILABLE_MESSAGE)
  );
}

function normalizeMlFailureMessage(
  rawErrorMessage: string,
  responseBody: unknown,
): string {
  const parsedBody = parseJsonObject(rawErrorMessage);
  const bodies = [responseBody, parsedBody].filter(
    (body): body is Record<string, unknown> => isRecord(body),
  );
  const causes = bodies.flatMap((body) => extractCauses(body));
  const text = [
    rawErrorMessage,
    ...bodies.map((body) => extractBodyMessage(body)),
    ...causes.map((cause) => extractCauseMessage(cause)),
    ...causes.map((cause) => extractCauseCode(cause)),
  ]
    .filter((part): part is string => Boolean(part))
    .join(" ");

  const knownMessages = buildKnownMarketplaceMessages(text, causes);
  if (knownMessages.length > 0) {
    return knownMessages.join(" ");
  }

  for (const body of bodies) {
    const message = extractBodyMessage(body);
    if (message) return message;
  }

  return rawErrorMessage;
}

function buildKnownMarketplaceMessages(
  text: string,
  causes: Array<Record<string, unknown>>,
): string[] {
  const lower = text.toLowerCase();
  const codes = new Set(
    causes
      .map((cause) => extractCauseCode(cause))
      .filter((code): code is string => Boolean(code))
      .map((code) => code.toUpperCase()),
  );
  const messages: string[] = [];

  const hasSignal = (code: string, pattern: string) =>
    codes.has(code) ||
    lower.includes(code.toLowerCase()) ||
    lower.includes(pattern.toLowerCase());

  if (
    hasSignal(
      "FINAL_PRICE_TOO_HIGH_LOYALTY",
      "Final Price with Loyalty cannot be greater",
    )
  ) {
    messages.push(
      "O preço promocional com fidelidade precisa ser menor que o preço promocional principal. Ajuste ou remova o preço com fidelidade antes de tentar novamente.",
    );
  }

  if (
    hasSignal(
      "MINIMUM_DISCOUNT_PERCENT",
      "Discount final Price must be more than 5 Percent",
    )
  ) {
    messages.push(
      "O Mercado Livre exige desconto maior que 5%. Ajuste o preço promocional para ficar abaixo do limite aceito pelo marketplace.",
    );
  }

  if (
    hasSignal(
      "ERROR_CREDIBILITY_DISCOUNTED_PRICE",
      "discounted price is not credible",
    )
  ) {
    messages.push(
      "O Mercado Livre rejeitou o preço promocional porque considera que esse desconto não é crível para o anúncio. Use a sugestão do marketplace ou ajuste o preço antes de tentar novamente.",
    );
  }

  if (lower.includes("maximum period cannot exceed the allowed")) {
    messages.push(
      "O Mercado Livre permite campanhas do vendedor por no máximo 1 mês. Ajuste a data de fim e tente novamente.",
    );
  }

  return Array.from(new Set(messages));
}

function extractResponseLike(error: unknown): {
  status: number | null;
  data: unknown;
} | null {
  if (!isRecord(error)) return null;

  if (
    typeof error.getStatus === "function" &&
    typeof error.getResponse === "function"
  ) {
    const status = error.getStatus();
    return {
      status: typeof status === "number" ? status : null,
      data: error.getResponse(),
    };
  }

  if (!isRecord(error.response)) return null;
  const status =
    typeof error.response.status === "number" ? error.response.status : null;
  return { status, data: error.response.data };
}

function extractMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (isRecord(error) && typeof error.message === "string") return error.message;
  return String(error);
}

function parseJsonObject(value: string): Record<string, unknown> | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function extractCauses(body: Record<string, unknown>): Array<Record<string, unknown>> {
  const cause = body.cause ?? body.causes;
  if (!Array.isArray(cause)) return [];
  return cause.filter((entry): entry is Record<string, unknown> =>
    isRecord(entry),
  );
}

function extractBodyMessage(body: Record<string, unknown>): string | null {
  return typeof body.message === "string" && body.message.trim()
    ? body.message.trim()
    : null;
}

function extractCauseCode(cause: Record<string, unknown>): string | null {
  const code = cause.error_code ?? cause.code ?? cause.error;
  return typeof code === "string" && code.trim() ? code.trim() : null;
}

function extractCauseMessage(cause: Record<string, unknown>): string | null {
  const message = cause.error_message ?? cause.message;
  return typeof message === "string" && message.trim()
    ? message.trim()
    : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
