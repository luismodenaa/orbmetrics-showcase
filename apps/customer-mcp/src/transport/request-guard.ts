import { Request } from "express";

const BEARER_PREFIX = "Bearer ";

export interface RequestGuardOptions {
  allowedHosts: readonly string[];
  allowedOrigins: readonly string[];
}

function hostName(value: string): string {
  const withoutPort = value.startsWith("[") ? value.slice(0, value.indexOf("]") + 1) : value.split(":")[0];
  return withoutPort.toLowerCase();
}

/** Host must be allow-listed; browser Origins are refused unless explicitly allowed. */
export function isAcceptedOrigin(req: Request, options: RequestGuardOptions): boolean {
  const host = req.headers.host;
  if (typeof host !== "string" || !options.allowedHosts.includes(hostName(host))) {
    return false;
  }
  const origin = req.headers.origin;
  return origin === undefined || (typeof origin === "string" && options.allowedOrigins.includes(origin));
}

/** Extracts the bearer credential without validating it; never logged. */
export function bearerToken(req: Request): string | null {
  const authorization = req.headers.authorization;
  if (typeof authorization !== "string" || !authorization.startsWith(BEARER_PREFIX)) {
    return null;
  }
  const token = authorization.slice(BEARER_PREFIX.length).trim();
  return token.length > 0 && token.length <= 128 ? token : null;
}
