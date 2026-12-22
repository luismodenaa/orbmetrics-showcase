import { AuditEvent } from "@prisma/client";
import {
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { AuditIntegrityStatus } from "./audit-event.types";

const MINIMUM_HMAC_KEY_BYTES = 32;

type AuditIntegrityKey = {
  id: string;
  secret: string;
};

type AuditIntegrityKeyring = {
  current: AuditIntegrityKey | null;
  byId: Map<string, string>;
};

export function assertAuditIntegrityConfiguration(
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (env.NODE_ENV !== "production") return;

  const key = env.AUDIT_LOG_HMAC_KEY?.trim();
  if (!key) {
    throw new Error(
      "AUDIT_LOG_HMAC_KEY é obrigatório em produção para assinar AuditEvent",
    );
  }
  if (Buffer.byteLength(key, "utf8") < MINIMUM_HMAC_KEY_BYTES) {
    throw new Error(
      `AUDIT_LOG_HMAC_KEY deve ter ao menos ${MINIMUM_HMAC_KEY_BYTES} bytes`,
    );
  }
}

export function signAuditEvent(
  value: unknown,
  env: NodeJS.ProcessEnv = process.env,
): { integrityHash: string; integrityKeyId: string | null } {
  const keyring = readAuditIntegrityKeyring(env);
  if (!keyring.current) {
    return {
      integrityHash: "unverified:no-hmac-key",
      integrityKeyId: null,
    };
  }

  return {
    integrityHash: `hmac-sha256:${createHmac("sha256", keyring.current.secret)
      .update(stableStringify(value))
      .digest("hex")}`,
    integrityKeyId: keyring.current.id,
  };
}

export function verifyAuditEventIntegrity(
  event: AuditEvent,
  env: NodeJS.ProcessEnv = process.env,
): AuditIntegrityStatus {
  if (
    !event.integrityKeyId ||
    !event.integrityHash.startsWith("hmac-sha256:")
  ) {
    return "unverified";
  }

  const secret = readAuditIntegrityKeyring(env).byId.get(event.integrityKeyId);
  if (!secret) return "unverified";

  const expected = createHmac("sha256", secret)
    .update(stableStringify(auditEventIntegrityPayload(event)))
    .digest();
  const actualHex = event.integrityHash.slice("hmac-sha256:".length);
  if (!/^[a-f0-9]{64}$/i.test(actualHex)) return "invalid";
  const actual = Buffer.from(actualHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected)
    ? "valid"
    : "invalid";
}

export function auditEventIntegrityPayload(
  event: {
    id: string;
    operationId: string;
    sequence: number;
    actorType: string;
    actorUserId?: string | null;
    actorRole?: string | null;
    action: string;
    targetType: string;
    targetId?: string | null;
    outcome: string;
    reason?: string | null;
    requestId?: string | null;
    traceId?: string | null;
    source: string;
    requestedChange?: unknown;
    beforeState?: unknown;
    afterState?: unknown;
    metadata?: unknown;
    occurredAt: Date;
    expiresAt: Date;
  },
): Record<string, unknown> {
  return {
    id: event.id,
    operationId: event.operationId,
    sequence: event.sequence,
    actorType: event.actorType,
    actorUserId: event.actorUserId ?? null,
    actorRole: event.actorRole ?? null,
    action: event.action,
    targetType: event.targetType,
    targetId: event.targetId ?? null,
    outcome: event.outcome,
    reason: event.reason ?? null,
    requestId: event.requestId ?? null,
    traceId: event.traceId ?? null,
    source: event.source,
    requestedChange: event.requestedChange ?? null,
    beforeState: event.beforeState ?? null,
    afterState: event.afterState ?? null,
    metadata: event.metadata ?? null,
    occurredAt: event.occurredAt,
    expiresAt: event.expiresAt,
  };
}

function readAuditIntegrityKeyring(
  env: NodeJS.ProcessEnv,
): AuditIntegrityKeyring {
  const currentSecret = env.AUDIT_LOG_HMAC_KEY?.trim() || null;
  const current = currentSecret
    ? {
        id:
          env.AUDIT_LOG_HMAC_KEY_ID?.trim() ||
          deriveKeyId(currentSecret),
        secret: currentSecret,
      }
    : null;
  const byId = new Map<string, string>();
  if (current) byId.set(current.id, current.secret);

  for (const entry of (env.AUDIT_LOG_HMAC_PREVIOUS_KEYS ?? "").split(",")) {
    const separator = entry.indexOf("=");
    if (separator <= 0) continue;
    const id = entry.slice(0, separator).trim();
    const secret = entry.slice(separator + 1).trim();
    if (id && secret && !byId.has(id)) byId.set(id, secret);
  }

  return { current, byId };
}

function deriveKeyId(secret: string): string {
  return `key-${createHash("sha256").update(secret).digest("hex").slice(0, 12)}`;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? '"[undefined]"';
  }
  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }

  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}
