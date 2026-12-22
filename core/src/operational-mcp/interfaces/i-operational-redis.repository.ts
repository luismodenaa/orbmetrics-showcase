export const OPERATIONAL_REDIS_REPOSITORY = Symbol("OperationalRedisRepository");

export interface IOperationalRedisRepository {
  ping(now?: Date): Promise<
    | {
        observedAt: string;
        source: string;
        status: "unavailable";
        facts: string[];
        hypotheses: string[];
        nextSteps: string[];
        data: {
          reason: "REDIS_NOT_CONFIGURED" | "REDIS_UNAVAILABLE";
        };
      }
    | {
        observedAt: string;
        source: string;
        status: "healthy";
        facts: string[];
        hypotheses: string[];
        nextSteps: string[];
        data: {
          check: "PING_ONLY";
        };
      }
  >;
  queueStates(
    queueName?: string,
    now?: Date,
  ): Promise<
    | {
        observedAt: string;
        source: string;
        status: "unavailable";
        facts: string[];
        hypotheses: string[];
        nextSteps: string[];
        data: {
          reason: "REDIS_NOT_CONFIGURED" | "REDIS_UNAVAILABLE";
        };
      }
    | {
        observedAt: string;
        source: string;
        status: "unknown";
        facts: string[];
        hypotheses: string[];
        nextSteps: string[];
        data: {
          queues: {
            oldestWaitingAt: string;
            oldestWaitingAgeMs: number;
            waiting: number;
            prioritized: number;
            active: number;
            delayed: number;
            failed: number;
            queueName: string;
          }[];
          truncated: boolean;
          backlogTrend: {
            status: "unavailable";
            reason: "NO_HISTORY";
          };
        };
      }
  >;
}
