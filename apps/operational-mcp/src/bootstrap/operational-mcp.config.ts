import { authenticateOperationalMcp } from "@orbmetrics/core/operational-mcp/helpers/request-policy";
import { OperationalCredential } from "../transport/operational-http-options";
import { isValidCredentialId } from "../transport/request-authentication";

const DEFAULT_PORT = "3344";
const MIN_PORT = 1024;
const MAX_PORT = 65535;

export interface OperationalMcpConfig {
  port: number;
  auditPath: string;
}

/** The credential is read again on every request so rotation never needs a stale snapshot. */
export function readCredentialFromEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): OperationalCredential {
  return {
    id: env.OPERATIONAL_MCP_CREDENTIAL_ID ?? "",
    secret: env.OPERATIONAL_MCP_SECRET ?? "",
  };
}

/** Validates the credential and port before any database, audit file or Nest context exists. */
export function readOperationalMcpConfig(
  env: NodeJS.ProcessEnv = process.env,
): OperationalMcpConfig {
  const credential = readCredentialFromEnvironment(env);
  if (
    !authenticateOperationalMcp(credential.secret, credential.secret) ||
    !isValidCredentialId(credential.id)
  ) {
    throw new Error("Operational credential is required");
  }

  const port = Number(env.OPERATIONAL_MCP_PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    throw new Error("Invalid operational MCP port");
  }

  return { port, auditPath: env.OPERATIONAL_MCP_AUDIT_PATH ?? "" };
}
