import { isIP } from "node:net";

const DEFAULT_PORT = "3345";
const DEFAULT_BIND = "127.0.0.1";
const MIN_PORT = 1024;
const MAX_PORT = 65535;

export interface CustomerMcpConfig {
  port: number;
  bindAddress: string;
  allowedHosts: string[];
  allowedOrigins: string[];
  trustedProxyCidrs: string[];
}

function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

/** Validates process configuration before any database or network resource is opened. */
export function readCustomerMcpConfig(env: NodeJS.ProcessEnv = process.env): CustomerMcpConfig {
  const port = Number(env.CUSTOMER_MCP_PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    throw new Error("Invalid customer MCP port");
  }
  const allowedHosts = list(env.CUSTOMER_MCP_ALLOWED_HOSTS);
  if (allowedHosts.length === 0) {
    throw new Error("CUSTOMER_MCP_ALLOWED_HOSTS is required");
  }
  if (!env.CUSTOMER_MCP_DATABASE_URL) {
    throw new Error("CUSTOMER_MCP_DATABASE_URL is required");
  }
  const trustedProxySetting = env.CUSTOMER_MCP_TRUSTED_PROXY_CIDRS?.trim() ?? "";
  const trustedProxyCidrs = trustedProxySetting
    ? trustedProxySetting.split(",").map((cidr) => cidr.trim().toLowerCase())
    : [];
  for (const cidr of trustedProxyCidrs) {
    const [address, prefixText, ...extra] = cidr.split("/");
    const ipVersion = isIP(address);
    const prefix = prefixText === undefined ? (ipVersion === 4 ? 32 : 128) : Number(prefixText);
    const maxPrefix = ipVersion === 4 ? 32 : 128;
    const minimumPrefix = ipVersion === 4 ? 24 : 64;
    if (
      ipVersion === 0 ||
      cidr.length === 0 ||
      extra.length > 0 ||
      !Number.isInteger(prefix) ||
      prefix < minimumPrefix ||
      prefix > maxPrefix
    ) {
      throw new Error("Invalid CUSTOMER_MCP_TRUSTED_PROXY_CIDRS; use bounded IPs or CIDRs (/24 IPv4, /64 IPv6 or narrower)");
    }
  }
  return {
    port,
    bindAddress: env.CUSTOMER_MCP_BIND_ADDRESS?.trim() || DEFAULT_BIND,
    allowedHosts,
    allowedOrigins: list(env.CUSTOMER_MCP_ALLOWED_ORIGINS),
    trustedProxyCidrs,
  };
}
