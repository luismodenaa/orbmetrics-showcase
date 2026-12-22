import { Injectable } from "@nestjs/common";
import { OperationalSyncFailure } from "@prisma/client";
import { OperationalSyncFailureRepository } from "./operational-sync-failure.repository";
import {
  OperationalSyncFailureAdminFilters,
  UpsertOperationalSyncFailureInput,
} from "./operational-sync-failure.types";

@Injectable()
export class OperationalSyncFailureService {
  constructor(private readonly repository: OperationalSyncFailureRepository) {}

  upsert(input: UpsertOperationalSyncFailureInput): Promise<OperationalSyncFailure> {
    return this.repository.upsert(input);
  }

  findByIds(ids: string[]): Promise<OperationalSyncFailure[]> {
    return this.repository.findByIds(ids);
  }

  findForAdmin(filters: OperationalSyncFailureAdminFilters, page = 1, pageSize = 50) {
    return this.repository.findForAdmin(filters, page, pageSize);
  }

  countForAdmin(filters: OperationalSyncFailureAdminFilters): Promise<number> {
    return this.repository.countForAdmin(filters);
  }

  summarizeForAdmin(filters: OperationalSyncFailureAdminFilters) {
    return this.repository.summarizeForAdmin(filters);
  }

  markRetrying(ids: string[], userId?: string | null) {
    return this.repository.updateManyStatus(ids, "retrying_manual", {
      resolvedByUserId: userId,
      resolutionNote: "Reprocessamento manual solicitado",
    });
  }

  markResolved(ids: string[], userId?: string | null, note?: string | null) {
    return this.repository.updateManyStatus(ids, "resolved", {
      resolvedByUserId: userId,
      resolutionNote: note ?? "Falha resolvida",
    });
  }

  markResolvedByResources(input: {
    marketplaceAccountId: string;
    queueName: string;
    phase?: string | null;
    classification?: string;
    resourceType: string;
    resourceIds: string[];
    resolutionNote: string;
  }) {
    return this.repository.markResolvedByResources(input);
  }

  markIgnored(ids: string[], userId?: string | null, note?: string | null) {
    return this.repository.updateManyStatus(ids, "ignored", {
      resolvedByUserId: userId,
      resolutionNote: note ?? "Falha ignorada manualmente",
    });
  }

  markDiscarded(ids: string[], userId?: string | null, note?: string | null) {
    return this.repository.updateManyStatus(ids, "discarded", {
      resolvedByUserId: userId,
      resolutionNote: note ?? "Falha removida da fila manual",
    });
  }
}
