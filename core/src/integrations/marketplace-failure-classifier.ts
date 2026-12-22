import { Marketplace } from "@prisma/client";
import axios from "axios";
import {
  OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS,
  type OperationalSyncFailureClassification,
} from "../operational-sync-failures/operational-sync-failure.types";
import {
  classifyMlFailure,
  classifyMlFailureFromUnknown,
  extractMlFailureSignals,
  type MlFailureResolution,
  type MlFailureSignals,
} from "./mercadolivre/ml-failure-classifier";
import {
  MarketplaceAccountActionRequiredError,
  MARKETPLACE_ACCOUNT_ACTION_REQUIRED_REASONS,
} from "./base/marketplace-account-action-required.error";

export type MarketplaceFailureCategory =
  | "not_found"
  | "auth"
  | "account_action_required"
  | "validation"
  | "transient"
  | "provider_contract";

export interface MarketplaceFailureResolution {
  statusCode?: number | null;
  errorMessage: string;
  category: MarketplaceFailureCategory;
  classification:
    | OperationalSyncFailureClassification
    | "account_action_required";
  retryable: boolean;
  accountActionReason?:
    | typeof MARKETPLACE_ACCOUNT_ACTION_REQUIRED_REASONS.SHOPEE_SELLER_REGISTRATION_REQUIRED
    | null;
}

export function classifyMarketplaceFailure(
  marketplace: Marketplace,
  signals: MlFailureSignals,
): MarketplaceFailureResolution {
  if (marketplace === Marketplace.SHOPEE) {
    return classifyShopeeFailure(signals);
  }

  return normalizeMlResolution(classifyMlFailure(signals));
}

export function classifyMarketplaceFailureFromUnknown(
  marketplace: Marketplace,
  error: unknown,
): MarketplaceFailureResolution {
  if (marketplace === Marketplace.SHOPEE) {
    return classifyShopeeFailure(extractShopeeFailureSignals(error));
  }

  return normalizeMlResolution(classifyMlFailureFromUnknown(error));
}

export function extractMarketplaceFailureSignals(error: unknown): MlFailureSignals {
  return extractMlFailureSignals(error);
}

function normalizeMlResolution(
  resolution: MlFailureResolution,
): MarketplaceFailureResolution {
  return {
    statusCode: resolution.statusCode,
    errorMessage: resolution.errorMessage,
    category: resolution.category,
    classification: resolution.classification,
    retryable: resolution.retryable,
  };
}

function classifyShopeeFailure(signals: MlFailureSignals): MarketplaceFailureResolution {
  const statusCode = signals.statusCode ?? null;
  const rawErrorMessage = (signals.errorMessage ?? "").trim() || "Erro desconhecido";
  const responseText = stringifyResponse(signals.responseBody);
  const lower = `${rawErrorMessage} ${responseText}`.toLowerCase();

  const shopeeErrorCode = extractShopeeErrorCode(signals.responseBody);
  const errorCodeLower = shopeeErrorCode?.toLowerCase() ?? "";

  if (
    errorCodeLower === "error_kyc_auth" ||
    lower.includes("error_kyc_auth")
  ) {
    return {
      statusCode,
      errorMessage: rawErrorMessage,
      category: "account_action_required",
      classification: "account_action_required",
      retryable: false,
      accountActionReason:
        MARKETPLACE_ACCOUNT_ACTION_REQUIRED_REASONS.SHOPEE_SELLER_REGISTRATION_REQUIRED,
    };
  }

  const isRateLimit =
    statusCode === 429 ||
    errorCodeLower === "error_rate_limit" ||
    errorCodeLower === "error_limit" ||
    lower.includes("error_rate_limit") ||
    lower.includes("error_limit") ||
    lower.includes("too many requests");

  const isAuth =
    statusCode === 401 ||
    statusCode === 403 ||
    [
      "error_auth",
      "error_api_permission",
      "error_partner_key_expired",
      "source_ip_undeclared",
    ].includes(errorCodeLower) ||
    lower.includes("invalid token") ||
    lower.includes("permission") ||
    lower.includes("unauthorized");

  const isTransient =
    isRateLimit ||
    [408, 425, 500, 502, 503, 504].includes(statusCode ?? 0) ||
    [
      "timeout",
      "network error",
      "econnreset",
      "etimedout",
      "service unavailable",
      "bad gateway",
      "gateway timeout",
    ].some((pattern) => lower.includes(pattern));

  if (statusCode === 404) {
    return buildShopeeResolution(
      statusCode,
      rawErrorMessage,
      "not_found",
      OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.NOT_FOUND,
      false,
    );
  }

  if (isAuth) {
    return buildShopeeResolution(
      statusCode,
      rawErrorMessage,
      "auth",
      OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.AUTH_TERMINAL,
      false,
    );
  }

  if (isTransient) {
    return buildShopeeResolution(
      statusCode,
      rawErrorMessage,
      "transient",
      OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.TRANSIENT_PROVIDER,
      true,
    );
  }

  if (statusCode !== null && statusCode >= 400 && statusCode < 500) {
    return buildShopeeResolution(
      statusCode,
      rawErrorMessage,
      "validation",
      OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.VALIDATION_PROVIDER,
      false,
    );
  }

  return buildShopeeResolution(
    statusCode,
    rawErrorMessage,
    "provider_contract",
    OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS.PROVIDER_CONTRACT,
    false,
  );
}

function buildShopeeResolution(
  statusCode: number | null,
  errorMessage: string,
  category: MarketplaceFailureCategory,
  classification: OperationalSyncFailureClassification,
  retryable: boolean,
): MarketplaceFailureResolution {
  return {
    statusCode,
    errorMessage,
    category,
    classification,
    retryable,
  };
}

function extractShopeeFailureSignals(error: unknown): MlFailureSignals {
  if (error instanceof MarketplaceAccountActionRequiredError) {
    return {
      statusCode: null,
      errorMessage: error.message,
      responseBody: { error: error.providerCode },
    };
  }

  if (axios.isAxiosError(error)) {
    const body = error.response?.data;
    return {
      statusCode: error.response?.status ?? null,
      errorMessage:
        typeof body === "string"
          ? body
          : body
            ? JSON.stringify(body)
            : error.message,
      responseBody: body,
    };
  }

  return extractMlFailureSignals(error);
}

function extractShopeeErrorCode(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const value = (body as Record<string, unknown>).error;
  return typeof value === "string" ? value : null;
}

function stringifyResponse(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
