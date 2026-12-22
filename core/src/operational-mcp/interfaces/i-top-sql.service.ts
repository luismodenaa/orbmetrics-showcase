export const TOP_SQL_SERVICE = Symbol("TopSqlService");

export interface ITopSqlService {
  topSql(input: unknown, now?: Date): Promise<Record<string, unknown>>;
}
