import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { BlockList, isIP } from "node:net";

export const META_REGISTRATION_CONTEXT_HEADER = "x-orb-meta-registration";
export type MetaRegistrationOperation = "email-verify" | "oauth-registration";
export type MetaRegistrationRequest = {
  clientIpAddress?: string;
  clientUserAgent?: string;
};

const nonPublicV4 = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10],
  ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) nonPublicV4.addSubnet(address, bits, "ipv4");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const reservedV6 = new BlockList();
reservedV6.addSubnet("2001::", 23, "ipv6");
reservedV6.addSubnet("2001:db8::", 32, "ipv6");

export function publicMetaIp(value: unknown): string | undefined {
  if (typeof value !== "string" || value.includes("%")) return;
  const family = isIP(value);
  if (family === 4 && !nonPublicV4.check(value, "ipv4")) return value;
  if (family === 6 && globalV6.check(value, "ipv6") && !reservedV6.check(value, "ipv6")) return value;
}

export function metaUserAgent(value: unknown): string | undefined {
  if (typeof value === "string" && value.length > 0 && value.length <= 512 && !/[\u0000-\u001f\u007f]/.test(value)) return value;
}

/** Only for the edge-only BFF: nginx appends its observed peer as the last hop. */
export function metaClientIpFromForwardedFor(header: string | null): string | undefined {
  const configured = process.env.META_ATTRIBUTION_TRUSTED_PROXY_CIDRS?.trim();
  if (!configured || !header || header.length > 2048) return;
  const trusted = new BlockList();
  try {
    for (const cidr of configured.split(",")) {
      const parts = cidr.trim().split("/");
      const family = isIP(parts[0]);
      const bits = Number(parts[1]);
      if (parts.length !== 2 || !family || !/^\d+$/.test(parts[1]) || !Number.isInteger(bits) || bits < 1 || bits > (family === 4 ? 32 : 128)) return;
      trusted.addSubnet(parts[0], bits, family === 4 ? "ipv4" : "ipv6");
    }
    const hops = header.split(",").map(hop => hop.trim());
    if (hops.some(hop => !isIP(hop))) return;
    // The observed peer must be an explicitly trusted proxy, not a browser header.
    if (!trusted.check(hops[hops.length - 1], isIP(hops[hops.length - 1]) === 4 ? "ipv4" : "ipv6")) return;
    for (const hop of hops.reverse()) {
      if (!trusted.check(hop, isIP(hop) === 4 ? "ipv4" : "ipv6")) return publicMetaIp(hop);
    }
  } catch {
    // Invalid deployment configuration omits attribution without breaking auth.
    return;
  }
}

function signingKey(): string | undefined {
  const key = process.env.META_ATTRIBUTION_CONTEXT_SECRET;
  return key && Buffer.byteLength(key) >= 32 ? key : undefined;
}

function bodyDigest(body: unknown): string {
  return createHash("sha256").update(JSON.stringify(body ?? null)).digest("hex");
}

/** Auth credentials bind the proof to this request; only their digest crosses in the proof. */
export function signMetaRegistrationContext(
  operation: MetaRegistrationOperation,
  body: unknown,
  context: MetaRegistrationRequest,
  now = Date.now(),
): string | undefined {
  const key = signingKey();
  if (!key) return;
  const clientIpAddress = publicMetaIp(context.clientIpAddress);
  const clientUserAgent = metaUserAgent(context.clientUserAgent);
  if (!clientIpAddress && !clientUserAgent) return;
  const encoded = Buffer.from(JSON.stringify({
    v: 1, at: now, operation, digest: bodyDigest(body), clientIpAddress, clientUserAgent,
  })).toString("base64url");
  return `${encoded}.${createHmac("sha256", key).update(encoded).digest("hex")}`;
}

export function verifyMetaRegistrationContext(
  proof: unknown,
  operation: MetaRegistrationOperation,
  body: unknown,
  now = Date.now(),
): MetaRegistrationRequest | undefined {
  const key = signingKey();
  if (!key || typeof proof !== "string" || proof.length > 4096) return;
  const [encoded, signature, extra] = proof.split(".");
  if (!encoded || extra !== undefined || !/^[a-f0-9]{64}$/.test(signature ?? "")) return;
  const expected = createHmac("sha256", key).update(encoded).digest();
  if (!timingSafeEqual(Buffer.from(signature, "hex"), expected)) return;
  try {
    const value = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!value || value.v !== 1 || value.operation !== operation || !Number.isSafeInteger(value.at) || value.at > now + 30_000 || now - value.at > 120_000 || value.digest !== bodyDigest(body)) return;
    return {
      clientIpAddress: publicMetaIp(value.clientIpAddress),
      clientUserAgent: metaUserAgent(value.clientUserAgent),
    };
  } catch {
    return;
  }
}
