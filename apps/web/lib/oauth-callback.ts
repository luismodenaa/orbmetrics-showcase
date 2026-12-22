import axios from "axios";

export type OAuthCallbackFailure = {
  axiosCode?: string;
  upstreamStatus?: number;
};

const DEFAULT_PRODUCTION_APP_ORIGIN = "https://orbmetrics.example";

export function buildPublicAppUrl(
  path: string,
  requestOrigin: string,
  configuredFrontendUrl = process.env.FRONTEND_URL,
  nodeEnv = process.env.NODE_ENV,
): URL {
  const configured = configuredFrontendUrl?.trim();
  if (configured) {
    const url = new URL(configured);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("FRONTEND_URL deve usar HTTP ou HTTPS");
    }
    if (nodeEnv !== "production" || !isLocalHostname(url.hostname)) {
      return new URL(path, `${url.origin}/`);
    }
  }

  if (nodeEnv === "production") {
    return new URL(path, `${DEFAULT_PRODUCTION_APP_ORIGIN}/`);
  }

  return new URL(path, requestOrigin);
}

function isLocalHostname(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "0.0.0.0" ||
    hostname === "::1" ||
    hostname.startsWith("127.")
  );
}

export function describeOAuthCallbackFailure(
  error: unknown,
): OAuthCallbackFailure {
  if (!axios.isAxiosError(error)) return {};

  return {
    ...(typeof error.code === "string" ? { axiosCode: error.code } : {}),
    ...(typeof error.response?.status === "number"
      ? { upstreamStatus: error.response.status }
      : {}),
  };
}
