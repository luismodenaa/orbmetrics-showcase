import { Marketplace } from "@prisma/client";
import {
  IsArray,
  IsOptional,
  IsString,
  ArrayMinSize,
} from "class-validator";

export interface AdminOperationalSyncFailureRowDto {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  lastSeenAt: Date;
  marketplaceAccountId: string | null;
  marketplace: Marketplace | null;
  userId: string | null;
  userEmail: string | null;
  sellerName: string | null;
  source: string;
  queueName: string;
  phase: string | null;
  resourceType: string;
  resourceId: string;
  classification: string;
  status: string;
  retryable: boolean;
  isSystemic: boolean;
  attemptCount: number;
  jobId: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  metadata: unknown;
}

export interface AdminOperationalSyncFailuresDto {
  failures: AdminOperationalSyncFailureRowDto[];
  page: number;
  pageSize: number;
  total: number;
  statusSummary: Array<{
    status: string;
    count: number;
  }>;
}

export class AdminOperationalSyncFailureBulkActionDto {
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  ids!: string[];

  @IsOptional()
  @IsString()
  note?: string;
}
