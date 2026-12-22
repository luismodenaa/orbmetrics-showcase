import { FreshnessDomain, FreshnessFilter, IncidentFilter } from "./incident-freshness.types";

export const INCIDENT_FRESHNESS_REPOSITORY = Symbol("IncidentFreshnessRepository");

export interface IIncidentFreshnessRepository {
  incidentEvidence(filter: IncidentFilter): Promise<{
    jobs: {
      id: string;
      queueName: string;
      status: string;
      marketplaceAccountId: string;
      marketplace: import("@prisma/client").Marketplace;
      source: string;
      phase: string;
      serviceVersion: string;
      startedAt: Date;
    }[];
    syncEvents: {
      id: string;
      queueName: string;
      status: string;
      marketplaceAccountId: string;
      marketplace: import("@prisma/client").Marketplace;
      source: string;
      phase: string;
      createdAt: Date;
      eventType: string;
    }[];
    failures: {
      id: string;
      queueName: string;
      status: string;
      marketplaceAccountId: string;
      marketplace: import("@prisma/client").Marketplace;
      source: string;
      phase: string;
      createdAt: Date;
      classification: string;
      attemptCount: number;
      firstSeenAt: Date;
      lastSeenAt: Date;
    }[];
  }>;
  snapshotRows(
    domain: FreshnessDomain,
    filter: FreshnessFilter,
  ): Promise<
    {
      marketplaceAccountId: string;
      marketplace: import("@prisma/client").Marketplace;
      updatedAt: Date;
      date: Date;
    }[]
  >;
}
