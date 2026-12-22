export const OPERATIONAL_MCP_SERVICE = Symbol("OperationalMcpService");

export interface IOperationalMcpService {
  systemHealth(now?: Date): Promise<Record<string, unknown>>;
  accountDiagnostic(input: unknown, now?: Date): Promise<Record<string, unknown>>;
}
