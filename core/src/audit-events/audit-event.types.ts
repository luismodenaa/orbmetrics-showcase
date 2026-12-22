import { Prisma } from "@prisma/client";

export type AuditActorType = "admin" | "system";
export type AuditOutcome = "attempted" | "succeeded" | "failed";
export type AuditIntegrityStatus = "valid" | "invalid" | "unverified";

export type AuditActor = {
  type: AuditActorType;
  userId?: string | null;
  role?: string | null;
};

export type RecordAuditEventInput = {
  id?: string;
  operationId?: string;
  sequence?: number;
  actor: AuditActor;
  action: string;
  targetType: string;
  targetId?: string | null;
  outcome: AuditOutcome;
  reason?: string | null;
  requestId?: string | null;
  traceId?: string | null;
  source: string;
  requestedChange?: unknown;
  beforeState?: unknown;
  afterState?: unknown;
  metadata?: unknown;
  occurredAt?: Date;
};

export type PersistAuditEventInput = {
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
  requestedChange?: Prisma.InputJsonValue;
  beforeState?: Prisma.InputJsonValue;
  afterState?: Prisma.InputJsonValue;
  metadata?: Prisma.InputJsonValue;
  integrityHash: string;
  integrityKeyId?: string | null;
  occurredAt: Date;
  expiresAt: Date;
};

export type AuditEventJobPayload = Omit<RecordAuditEventInput, "occurredAt"> & {
  id: string;
  operationId: string;
  sequence: number;
  occurredAt: string;
};

export type AuditEventAdminFilters = {
  actorUserId?: string;
  action?: string;
  targetType?: string;
  targetId?: string;
  outcome?: string;
  source?: string;
  from?: Date;
  to?: Date;
};
