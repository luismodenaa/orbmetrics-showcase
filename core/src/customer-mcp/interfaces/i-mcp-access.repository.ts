import type { OrderQuotaUsage } from "../../billing/billing-order-quota";
import type {
  McpAccountSummary,
  McpIdentity,
  McpSubscriptionFacts,
} from "./mcp-access.types";

export const MCP_ACCESS_REPOSITORY = Symbol("MCP_ACCESS_REPOSITORY");

/** Read-only facts that are re-read on every authorization. */
export interface IMcpAccessRepository {
  findSubscription(ownerId: string): Promise<McpSubscriptionFacts | null>;
  findFreePlanAvailable(): Promise<boolean>;
  /** Measured monthly order usage of the owner (read-only; the process never writes the quota tables). */
  findOrderUsage(ownerId: string, periodKey: string): Promise<OrderQuotaUsage>;
  findIdentity(userId: string): Promise<McpIdentity | null>;
  /** Accounts that belong to `ownerId`, optionally restricted to `ids`. */
  findAccounts(ownerId: string, ids?: string[]): Promise<McpAccountSummary[]>;
  /** Active accounts of the tenant, used to tell whether a connection covers all of them. */
  countActiveAccounts(ownerId: string): Promise<number>;
}
