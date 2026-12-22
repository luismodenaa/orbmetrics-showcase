import { Request } from "express";
import { authenticateOperationalMcp } from "@orbmetrics/core/operational-mcp/helpers/request-policy";
import { OperationalCredential } from "./operational-http-options";

const CREDENTIAL_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const LOOPBACK_HOST_PATTERN = /^(?:127\.0\.0\.1|localhost)(?::[0-9]{1,5})?$/;
const BEARER_PREFIX = "Bearer ";

export function isValidCredentialId(id: string): boolean {
  return CREDENTIAL_ID_PATTERN.test(id);
}

/**
 * Runs before any body parsing: a loopback Host, no browser Origin and a Bearer
 * key matching the current credential are all required.
 */
export function isAuthorizedRequest(req: Request, current: OperationalCredential): boolean {
  const authorization = req.headers.authorization;
  return (
    isValidCredentialId(current.id) &&
    LOOPBACK_HOST_PATTERN.test(req.headers.host ?? "") &&
    !req.headers.origin &&
    typeof authorization === "string" &&
    authorization.startsWith(BEARER_PREFIX) &&
    authenticateOperationalMcp(authorization.slice(BEARER_PREFIX.length), current.secret)
  );
}
