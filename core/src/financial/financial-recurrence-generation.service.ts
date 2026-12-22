import { Injectable } from "@nestjs/common";
import {
  FinancialEntryOrigin,
  FinancialEntryStatus,
} from "@prisma/client";
import type { FinancialRecurrence } from "@prisma/client";
import { endOfMonth } from "date-fns";
import { formatInTimeZone, toZonedTime } from "date-fns-tz";
import type {
  FinancialRecurrenceMaterializationUpdate,
  GeneratedFinancialEntryData,
} from "./interfaces/i-financial.repository";
import { FinancialRepository } from "./financial.repository";
import { FinancialStatementSnapshotService } from "./financial-statement-snapshot.service";

export interface RecurrenceGenerationResult {
  generated: number;
  skipped: number;
  processedRecurrences: number;
  recomputedMonths: string[];
}

@Injectable()
export class FinancialRecurrenceGenerationService {
  constructor(
    private readonly financialRepository: FinancialRepository,
    private readonly statementService: FinancialStatementSnapshotService,
  ) {}

  async generateDue(
    userId: string,
    asOf?: Date,
    timezone = "America/Sao_Paulo",
  ): Promise<RecurrenceGenerationResult> {
    /** Até o fim do mês civil do ancorador (fuso do usuário), para materializar parcelas futuras no mês (ex.: dia 10 com hoje dia 2). */
    const dueAsOf = this.monthEndUtcKey(timezone, asOf ?? new Date());
    const { generated, skipped, processedRecurrences, recomputeKeys } =
      await this.materializeUntil(userId, dueAsOf);

    const recomputedMonths: string[] = [];
    for (const key of recomputeKeys) {
      const [ownerId, accountId, monthKey] = key.split("|");
      await this.statementService.recompute(ownerId, {
        monthKey,
        marketplaceAccountId: accountId || null,
      });
      recomputedMonths.push(monthKey);
    }

    return {
      generated,
      skipped,
      processedRecurrences,
      recomputedMonths: [...new Set(recomputedMonths)].sort(),
    };
  }

  /**
   * Garante parcelas até o fim do mês do `anchor` (materialização leve: marca DRE STALE, sem recomputar).
   * Usado ao listar lançamentos para quem só tem permissão de leitura e para alinhar ao período filtrado.
   */
  async ensureMaterializedThrough(
    userId: string,
    anchor: Date,
    timezone: string,
  ): Promise<void> {
    const dueAsOf = this.monthEndUtcKey(timezone, anchor);
    const { recomputeKeys } = await this.materializeUntil(userId, dueAsOf);
    await this.statementService.markStaleForStatementScopes(recomputeKeys);
  }

  async ensureRecurrenceMaterializedThrough(
    userId: string,
    recurrence: FinancialRecurrence,
    anchor: Date,
    timezone: string,
  ): Promise<void> {
    if (recurrence.userId !== userId || !recurrence.active) return;

    const dueAsOf = this.monthEndUtcKey(timezone, anchor);
    if (recurrence.nextRunAt > dueAsOf) return;

    const { recomputeKeys } = await this.materializeRecurrences(
      [recurrence],
      dueAsOf,
    );
    await this.statementService.markStaleForStatementScopes(recomputeKeys);
  }

  private async materializeUntil(
    userId: string,
    dueAsOf: Date,
  ): Promise<{
    generated: number;
    skipped: number;
    processedRecurrences: number;
    recomputeKeys: Set<string>;
  }> {
    const due = await this.financialRepository.findDueRecurrences(dueAsOf, userId);
    const result = await this.materializeRecurrences(due, dueAsOf);

    return {
      ...result,
      processedRecurrences: due.length,
    };
  }

  private async materializeRecurrences(
    recurrences: FinancialRecurrence[],
    dueAsOf: Date,
  ): Promise<{
    generated: number;
    skipped: number;
    processedRecurrences: number;
    recomputeKeys: Set<string>;
  }> {
    const entryCandidates: GeneratedFinancialEntryData[] = [];
    const recurrenceUpdates: FinancialRecurrenceMaterializationUpdate[] = [];
    let generated = 0;
    const recomputeKeys = new Set<string>();

    for (const recurrence of recurrences) {
      let runAt = recurrence.nextRunAt;
      while (runAt <= dueAsOf && (!recurrence.endDate || runAt <= recurrence.endDate)) {
        entryCandidates.push({
          userId: recurrence.userId,
          marketplaceAccountId: recurrence.marketplaceAccountId,
          categoryId: recurrence.categoryId,
          type: recurrence.type,
          origin: FinancialEntryOrigin.MANUAL,
          competenceDate: runAt,
          cashDate: null,
          dueDate: runAt,
          amount: recurrence.amount,
          status: FinancialEntryStatus.PENDING,
          description: recurrence.description,
          notes: null,
          dedupeKey: `recurrence:${recurrence.id}:${runAt.toISOString().slice(0, 10)}`,
          recurrenceId: recurrence.id,
        });
        recomputeKeys.add(this.recomputeKey(recurrence.userId, recurrence.marketplaceAccountId, runAt));
        recomputeKeys.add(this.recomputeKey(recurrence.userId, null, runAt));
        runAt = this.statementService.nextMonthlyRun(runAt, recurrence.dayOfMonth);
      }

      const stillActive = !recurrence.endDate || runAt <= recurrence.endDate;
      recurrenceUpdates.push({
        id: recurrence.id,
        nextRunAt: runAt,
        active: stillActive,
      });
    }

    generated =
      await this.financialRepository.createGeneratedEntriesIfMissing(entryCandidates);
    await this.financialRepository.updateRecurrenceMaterializationStates(
      recurrenceUpdates,
    );

    return {
      generated,
      skipped: entryCandidates.length - generated,
      processedRecurrences: recurrences.length,
      recomputeKeys,
    };
  }

  private recomputeKey(
    userId: string,
    marketplaceAccountId: string | null,
    date: Date,
  ): string {
    return `${userId}|${marketplaceAccountId ?? ""}|${this.statementService.monthKeyFromDate(date)}`;
  }

  /** Último instante do último dia civil do mês do `anchor` no fuso do usuário (chave yyyy-MM-dd em TZ, fim do dia UTC). */
  private monthEndUtcKey(timezone: string, anchor: Date): Date {
    const z = toZonedTime(anchor, timezone);
    const eom = endOfMonth(z);
    const dateKey = formatInTimeZone(eom, timezone, "yyyy-MM-dd");
    return new Date(`${dateKey}T23:59:59.999Z`);
  }
}
