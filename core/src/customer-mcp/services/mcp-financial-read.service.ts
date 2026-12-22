import { Injectable } from "@nestjs/common";
import {
  FinancialDreGroup,
  FinancialEntryStatus,
  FinancialEntryType,
} from "@prisma/client";
import { FinancialService } from "../../financial/financial.service";
import { FinancialStatementSnapshotService } from "../../financial/financial-statement-snapshot.service";
import { MCP_CURRENCY } from "../helpers/mcp-currency";
import { dayKey, isCivilDateKey } from "../helpers/mcp-period";
import type { McpCallContext } from "../interfaces/i-mcp-authorization.service";
import {
  McpCoverageStatus,
  McpReadResult,
  McpToolArgsMap,
  McpToolError,
} from "../interfaces/mcp-tool.types";

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY_MS = 86_400_000;
const MAX_ENTRY_PERIOD_DAYS = 366;
const MAX_LIMIT = 50;
const MAX_PAGE = 1000;
const MAX_TEXT = 200;
const CURRENCY_NOTE = "Valores financeiros em BRL (a OrbMetrics opera apenas no Brasil).";

function entryDay(value: string, end: boolean): Date {
  if (!isCivilDateKey(value)) {
    throw new McpToolError("INVALID_ARGUMENTS", "dates must be real yyyy-MM-dd days");
  }
  return new Date(`${value}T${end ? "23:59:59.999" : "00:00:00.000"}Z`);
}

/** Financial reads: the DRE and the entries are independent tools with independent permissions. */
@Injectable()
export class McpFinancialReadService {
  constructor(
    private readonly statements: FinancialStatementSnapshotService,
    private readonly financial: FinancialService,
  ) {}

  async dre(
    context: McpCallContext,
    args: McpToolArgsMap["get_financial_dre"],
    accountIds: string[],
  ): Promise<McpReadResult> {
    if (!MONTH_PATTERN.test(args.month)) {
      throw new McpToolError("INVALID_ARGUMENTS", "month must be yyyy-MM");
    }
    // The tenant-wide DRE also holds owner-level lines, so a restricted connection
    // may only read account-scoped statements of accounts it was authorized for.
    if (!args.marketplaceAccountId && !context.coversAllOwnerAccounts) {
      throw new McpToolError("FORBIDDEN");
    }
    const dre = await this.statements.getStoredMonthlyDre(
      context.ownerId,
      args.month,
      args.marketplaceAccountId ?? null,
    );
    const missing = dre.status === "MISSING";
    const stale = dre.status === "STALE";
    const status: McpCoverageStatus = missing ? "unavailable" : dre.status === "COMPLETE" ? "complete" : "partial";
    return {
      // Missing is never presented as zero: kpis and lines are absent.
      data: missing
        ? { month: args.month, status: "MISSING", kpis: null, lines: [] }
        : { month: args.month, status: dre.status, kpis: dre.kpis, lines: dre.lines },
      resultCount: missing ? 0 : dre.lines.length,
      dataPresent: !missing,
      period: { dateFrom: `${args.month}-01`, dateTo: null, kind: "month" },
      requestedPeriod: { period: null, dateFrom: args.month, dateTo: null },
      currency: MCP_CURRENCY,
      dataThrough: null,
      syncedAt: dre.computedAt ? dre.computedAt.toISOString() : undefined,
      accountsQueried: accountIds.length,
      accountsWithData: missing ? 0 : null,
      coverageStatus: status,
      notes: [
        "A DRE é lida do snapshot mensal já apurado; nenhuma apuração é disparada por esta consulta.",
        ...(missing ? ["Não há snapshot apurado para este mês e escopo."] : []),
        ...(stale ? ["O snapshot está marcado como desatualizado e será reapurado pelos processos normais da OrbMetrics."] : []),
        CURRENCY_NOTE,
      ],
    };
  }

  async entries(
    context: McpCallContext,
    args: McpToolArgsMap["list_financial_entries"],
    accountIds: string[],
    requestedSubset: boolean,
  ): Promise<McpReadResult> {
    const range = this.entryRange(args);
    const limit = Math.min(Math.max(args.limit ?? 20, 1), MAX_LIMIT);
    const page = Math.min(Math.max(args.page ?? 1, 1), MAX_PAGE);
    // Entries without an account belong to the whole business: only a connection that
    // covers every account, with no subset requested, may see them.
    const wholeBusiness = context.coversAllOwnerAccounts && !requestedSubset;
    if (!wholeBusiness && accountIds.length === 0) {
      return {
        data: { entries: [], pagination: { page, limit, total: 0, totalPages: 1 } },
        resultCount: 0,
        period: range.effective,
        requestedPeriod: range.requested,
        currency: MCP_CURRENCY,
        accountsQueried: 0,
        accountsWithData: 0,
        coverageStatus: "unavailable",
        notes: ["Nenhuma conta autorizada está ativa para esta conexão."],
      };
    }
    const result = await this.financial.listEntriesReadOnly(context.ownerId, {
      ...(wholeBusiness ? {} : { accountIds }),
      periodStart: range.start,
      periodEnd: range.end,
      type: args.type ? FinancialEntryType[args.type] : undefined,
      status: args.status ? FinancialEntryStatus[args.status] : undefined,
      dreGroup: args.dreGroup ? FinancialDreGroup[args.dreGroup as keyof typeof FinancialDreGroup] : undefined,
      search: args.search,
      page,
      limit,
    });
    const entries = result.rows.map((row) => ({
      id: row.id,
      competenceDate: dayKey(row.competenceDate),
      cashDate: row.cashDate ? dayKey(row.cashDate) : null,
      dueDate: row.dueDate ? dayKey(row.dueDate) : null,
      type: row.type,
      status: row.status,
      origin: row.origin,
      amount: row.amount,
      category: { name: row.category.name, dreGroup: row.category.dreGroup },
      marketplaceAccountId: row.marketplaceAccountId,
      description: row.description ? row.description.slice(0, MAX_TEXT) : null,
    }));
    return {
      data: { entries, pagination: result.pagination },
      resultCount: entries.length,
      dataPresent: entries.length > 0,
      period: range.effective,
      requestedPeriod: range.requested,
      currency: MCP_CURRENCY,
      accountsQueried: wholeBusiness ? context.accountIds.length : accountIds.length,
      accountsWithData: null,
      coverageStatus: "unknown",
      notes: [
        "Lançamentos são lidos como estão persistidos; recorrências futuras não são geradas por esta consulta.",
        CURRENCY_NOTE,
      ],
    };
  }

  private entryRange(args: McpToolArgsMap["list_financial_entries"]) {
    const start = entryDay(args.dateFrom, false);
    const end = entryDay(args.dateTo, true);
    if (start > end || (end.getTime() - start.getTime()) / DAY_MS > MAX_ENTRY_PERIOD_DAYS) {
      throw new McpToolError("INVALID_ARGUMENTS", "invalid date range");
    }
    return {
      requested: { period: null, dateFrom: args.dateFrom, dateTo: args.dateTo },
      effective: { dateFrom: args.dateFrom, dateTo: args.dateTo, kind: "civil-day-keys" as const },
      start,
      end,
    };
  }
}
