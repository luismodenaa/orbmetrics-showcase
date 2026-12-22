import { Type } from "class-transformer";
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from "class-validator";
import { Marketplace } from "@prisma/client";

class AdminPaginatedQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize = 50;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

export class AdminSyncEventsQueryDto extends AdminPaginatedQueryDto {
  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;

  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsEnum(Marketplace)
  marketplace?: Marketplace;

  @IsOptional()
  @IsString()
  queueName?: string;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  phase?: string;

  @IsOptional()
  @IsString()
  eventType?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  jobId?: string;
}

export class AdminAuditEventsQueryDto extends AdminPaginatedQueryDto {
  @IsOptional()
  @IsString()
  actorUserId?: string;

  @IsOptional()
  @IsString()
  action?: string;

  @IsOptional()
  @IsString()
  targetType?: string;

  @IsOptional()
  @IsString()
  targetId?: string;

  @IsOptional()
  @IsString()
  outcome?: string;

  @IsOptional()
  @IsString()
  source?: string;
}

export class AdminWorkerJobExecutionsQueryDto extends AdminPaginatedQueryDto {
  @IsOptional()
  @IsString()
  queueName?: string;

  @IsOptional()
  @IsString()
  jobId?: string;

  @IsOptional()
  @IsString()
  jobName?: string;

  @IsOptional()
  @IsString()
  marketplaceAccountId?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  phase?: string;
}

export type AdminAuditEventsDto = {
  events: Array<{
    id: string;
    operationId: string;
    sequence: number;
    actorType: string;
    actorUserId: string | null;
    actorRole: string | null;
    action: string;
    targetType: string;
    targetId: string | null;
    outcome: string;
    reason: string | null;
    requestId: string | null;
    traceId: string | null;
    source: string;
    requestedChange: unknown;
    beforeState: unknown;
    afterState: unknown;
    metadata: unknown;
    integrityHash: string;
    integrityKeyId: string | null;
    integrityStatus: "valid" | "invalid" | "unverified";
    occurredAt: Date;
    expiresAt: Date;
  }>;
  page: number;
  pageSize: number;
  total: number;
  outcomeSummary: Array<{ outcome: string; count: number }>;
};

export type AdminWorkerJobExecutionsDto = {
  executions: Array<{
    id: string;
    queueName: string;
    jobId: string;
    jobName: string;
    attempt: number;
    status: string;
    marketplaceAccountId: string | null;
    marketplace: Marketplace | null;
    source: string | null;
    phase: string | null;
    workerInstanceId: string | null;
    serviceVersion: string | null;
    traceId: string | null;
    errorType: string | null;
    errorMessage: string | null;
    errorStack: string | null;
    metadata: unknown;
    startedAt: Date;
    finishedAt: Date | null;
    durationMs: number | null;
  }>;
  page: number;
  pageSize: number;
  total: number;
  statusSummary: Array<{ status: string; count: number }>;
};
