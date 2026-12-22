export const OPERATIONAL_MCP_REPOSITORY = Symbol("OperationalMcpRepository");

export interface IOperationalMcpRepository {
  recentHeartbeats(
    from: Date,
    to: Date,
  ): Promise<
    {
      status: string;
      serviceVersion: string;
      serviceName: string;
      lastHeartbeatAt: Date;
    }[]
  >;
  accounts(
    filter: {
      userId?: string;
      marketplaceAccountId?: string;
    },
    period?: {
      from: Date;
      to: Date;
    },
  ): Promise<
    {
      id: string;
      marketplace: import("@prisma/client").Marketplace;
      isActive: boolean;
      billingSuspendedAt: Date;
      syncStatus: string;
      lastSyncAt: Date;
      tokenStatus: string;
      actionRequiredReason: "SHOPEE_SELLER_REGISTRATION_REQUIRED";
      onboardingState: {
        status: string;
        currentPhase: string;
        lastCheckpointAt: Date;
      };
      operationalSyncFailures: {
        queueName: string;
        status: string;
        phase: string;
        classification: string;
        lastSeenAt: Date;
      }[];
    }[]
  >;
}
