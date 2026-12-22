export const TOP_SQL_REPOSITORY = Symbol("TopSqlRepository");

export interface ITopSqlRepository {
  captures(
    from: Date,
    to: Date,
  ): Promise<{
    first: {
      capturedAt: Date;
      statsResetAt: Date;
      sourceKey: string;
      dealloc: bigint;
      truncated: boolean;
      metrics: {
        queryId: string;
        calls: bigint;
        totalExecMs: number;
        sharedRead: bigint;
        sharedHit: bigint;
      }[];
    };
    last: {
      capturedAt: Date;
      statsResetAt: Date;
      sourceKey: string;
      dealloc: bigint;
      truncated: boolean;
      metrics: {
        queryId: string;
        calls: bigint;
        totalExecMs: number;
        sharedRead: bigint;
        sharedHit: bigint;
      }[];
    };
  }>;
  sample(now: Date): Promise<boolean>;
}
