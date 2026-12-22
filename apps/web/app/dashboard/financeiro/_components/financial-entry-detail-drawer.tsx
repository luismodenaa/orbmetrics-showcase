"use client";

import { Drawer, DrawerContent } from "@/components/ui/drawer";
import type { FinancialEntry } from "@/lib/types/financial";
import { ENTRY_ORIGIN_LABELS, formatBRL, formatDate, OriginBadge, StatusBadge, TypeBadge } from "./financial-format";

export function FinancialEntryDetailDrawer({
  entry,
  onClose,
}: {
  entry: FinancialEntry | null;
  onClose: () => void;
}) {
  return (
    <Drawer open={Boolean(entry)} onOpenChange={(open) => !open && onClose()}>
      {entry ? (
        <DrawerContent
          title={entry.description ?? entry.category.name}
          description={`${entry.category.name} · competência ${formatDate(entry.competenceDate)}`}
        >
          <div className="space-y-6">
            <div className="flex flex-wrap gap-2">
              <TypeBadge type={entry.type} />
              <StatusBadge status={entry.status} />
              <OriginBadge origin={entry.origin} />
            </div>
            <div className="rounded-xl border border-border bg-background p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Valor</p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{formatBRL(entry.amount)}</p>
            </div>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Detail label="Competência" value={formatDate(entry.competenceDate)} />
              <Detail label="Vencimento" value={formatDate(entry.dueDate)} />
              <Detail label="Pagamento" value={formatDate(entry.cashDate)} />
              <Detail label="Origem" value={ENTRY_ORIGIN_LABELS[entry.origin]} />
              <Detail label="Conta" value={entry.marketplaceAccountId ? "Conta vinculada" : "Geral"} />
              <Detail label="Recorrência" value={entry.recurrenceId ? "Parcela recorrente" : "Lançamento pontual"} />
            </dl>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Observações</p>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-foreground">{entry.notes ?? "Sem observações."}</p>
            </div>
          </div>
        </DrawerContent>
      ) : null}
    </Drawer>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-foreground">{value}</dd>
    </div>
  );
}
