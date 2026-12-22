"use client";

import { FileText, Loader2, Percent, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export type TaxRegime = "SIMPLES_NACIONAL" | "LUCRO_PRESUMIDO" | "LUCRO_REAL";

export interface TaxConfigForm {
  taxRegime: TaxRegime;
  taxRatePercent: string;
  taxConfigNotes: string;
  taxIrpjPercent: string;
  taxCsllPercent: string;
  taxPisPercent: string;
  taxCofinsPercent: string;
  taxIcmsPercent: string;
  taxIssPercent: string;
}

export const TAX_REGIMES: Array<{
  id: TaxRegime;
  label: string;
  description: string;
}> = [
  {
    id: "SIMPLES_NACIONAL",
    label: "Simples Nacional",
    description: "DAS unificado. Informe a alíquota efetiva da sua faixa.",
  },
  {
    id: "LUCRO_PRESUMIDO",
    label: "Lucro Presumido",
    description:
      "Regime cumulativo: PIS 0,65% e COFINS 3%. IRPJ e CSLL calculados sobre margem presumida da receita.",
  },
  {
    id: "LUCRO_REAL",
    label: "Lucro Real",
    description:
      "Regime não cumulativo: PIS 1,65% e COFINS 7,60% com crédito sobre compras e despesas.",
  },
];

export function getTaxRegimeMeta(taxRegime: TaxRegime | null) {
  if (!taxRegime) return null;
  return TAX_REGIMES.find((option) => option.id === taxRegime) ?? null;
}

export function formatPercent(value: number | null): string | null {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  return `${value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

export function formatConfigDate(value: string | null): string {
  if (!value) return "Ainda não configurado";
  return new Date(value).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function usesTaxBreakdown(taxRegime: TaxRegime): boolean {
  return taxRegime === "LUCRO_PRESUMIDO" || taxRegime === "LUCRO_REAL";
}

export function parsePercentInput(value: string): number {
  const normalized = value.replace(",", ".").trim();
  if (!normalized) return 0;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function getBreakdownTotal(form: TaxConfigForm): number {
  return [
    form.taxIrpjPercent,
    form.taxCsllPercent,
    form.taxPisPercent,
    form.taxCofinsPercent,
    form.taxIcmsPercent,
    form.taxIssPercent,
  ].reduce((sum, current) => sum + parsePercentInput(current), 0);
}

function getTaxBreakdownFields(
  taxRegime: TaxRegime,
): Array<[keyof TaxConfigForm, string, string]> {
  if (taxRegime === "LUCRO_PRESUMIDO") {
    return [
      ["taxIrpjPercent", "IRPJ (%)", "Ex: 1,20"],
      ["taxCsllPercent", "CSLL (%)", "Ex: 1,08"],
      ["taxPisPercent", "PIS (%)", "Ex: 0,65"],
      ["taxCofinsPercent", "COFINS (%)", "Ex: 3,00"],
      ["taxIcmsPercent", "ICMS (%)", "Ex: 0,00"],
      ["taxIssPercent", "ISS (%)", "Ex: 0,00"],
    ];
  }
  return [
    ["taxIrpjPercent", "IRPJ (%)", "Ex: 1,50"],
    ["taxCsllPercent", "CSLL (%)", "Ex: 1,08"],
    ["taxPisPercent", "PIS (%)", "Ex: 1,65"],
    ["taxCofinsPercent", "COFINS (%)", "Ex: 7,60"],
    ["taxIcmsPercent", "ICMS (%)", "Ex: 0,00"],
    ["taxIssPercent", "ISS (%)", "Ex: 0,00"],
  ];
}

interface TaxConfigDrawerProps {
  open: boolean;
  accountName: string;
  marketplaceName: string;
  form: TaxConfigForm;
  pendingTaxSetup: boolean;
  taxConfiguredAt: string | null;
  saving: boolean;
  error?: string | null;
  onChange: (patch: Partial<TaxConfigForm>) => void;
  onSave: () => void;
  onClose: () => void;
}

export function TaxConfigDrawer({
  open,
  accountName,
  marketplaceName,
  form,
  pendingTaxSetup,
  taxConfiguredAt,
  saving,
  error,
  onChange,
  onSave,
  onClose,
}: TaxConfigDrawerProps) {
  if (!open) return null;

  const finalRate = usesTaxBreakdown(form.taxRegime)
    ? getBreakdownTotal(form)
    : parsePercentInput(form.taxRatePercent);

  return (
    <Drawer open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DrawerContent
        title={
          pendingTaxSetup
            ? "Configurar imposto para iniciar importação"
            : "Configuração fiscal"
        }
        description={`${accountName} · ${marketplaceName}`}
      >
        <div className="space-y-5">
          <div className="rounded-xl border border-border/60 bg-muted/40 px-4 py-3">
            <p className="text-xs leading-relaxed text-muted-foreground">
              {pendingTaxSetup
                ? "Esta conta já foi conectada, mas a importação inicial só começa depois que você salvar a configuração fiscal."
                : "A nova alíquota será considerada apenas em pedidos com data posterior a esta configuração. Pedidos anteriores preservam a alíquota vigente na época."}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">
              Regime tributário
            </p>
            <div className="grid gap-2">
              {TAX_REGIMES.map((regime) => {
                const selected = form.taxRegime === regime.id;
                return (
                  <button
                    key={regime.id}
                    type="button"
                    onClick={() => onChange({ taxRegime: regime.id })}
                    className={cn(
                      "rounded-xl border px-3.5 py-3 text-left transition-colors",
                      selected
                        ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                        : "border-border bg-background hover:bg-muted",
                    )}
                  >
                    <p className="text-sm font-medium text-foreground">
                      {regime.label}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                      {regime.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {usesTaxBreakdown(form.taxRegime) ? (
            <div className="space-y-3">
              {form.taxRegime === "LUCRO_REAL" && (
                <div className="rounded-xl border border-primary/20 bg-primary/10 px-4 py-3">
                  <p className="text-xs leading-relaxed text-foreground">
                    <strong>PIS e COFINS</strong> são não cumulativos (nominais:
                    1,65% e 7,60%), mas geram créditos sobre compras, frete e
                    outras entradas. Informe os percentuais{" "}
                    <strong>já descontados os créditos</strong>. Para{" "}
                    <strong>IRPJ e CSLL</strong>, informe o percentual efetivo
                    sobre a receita com base no lucro real apurado pela sua
                    contabilidade.
                  </p>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {getTaxBreakdownFields(form.taxRegime).map(
                  ([field, label, placeholder]) => (
                    <div key={field} className="space-y-2">
                      <Label htmlFor={`${field}-drawer`}>{label}</Label>
                      <Input
                        id={`${field}-drawer`}
                        inputMode="decimal"
                        placeholder={placeholder}
                        value={form[field]}
                        onChange={(event) =>
                          onChange({ [field]: event.target.value })
                        }
                      />
                    </div>
                  ),
                )}
              </div>
              <div className="rounded-xl border border-border/60 bg-background px-4 py-3">
                <p className="text-xs font-medium text-foreground">
                  Alíquota total calculada
                </p>
                <p className="text-lg font-semibold text-foreground mt-1">
                  {formatPercent(getBreakdownTotal(form)) ?? "0,00%"}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Soma da composição tributária desta conta.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="tax-rate-drawer">Alíquota efetiva (%)</Label>
              <Input
                id="tax-rate-drawer"
                inputMode="decimal"
                placeholder="Ex: 4,00"
                value={form.taxRatePercent}
                onChange={(event) =>
                  onChange({ taxRatePercent: event.target.value })
                }
              />
              <p className="text-xs text-muted-foreground">
                Informe a taxa final aplicada ao lucro desta conta.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="tax-notes-drawer">Observações da conta</Label>
            <textarea
              id="tax-notes-drawer"
              className="min-h-24 w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              placeholder="Ex: Alíquota validada com a contabilidade em abril/2026."
              value={form.taxConfigNotes}
              onChange={(event) =>
                onChange({ taxConfigNotes: event.target.value })
              }
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-border/60 bg-background px-4 py-3">
              <p className="text-xs text-muted-foreground">
                Regime selecionado
              </p>
              <p className="text-sm font-medium text-foreground mt-1">
                {getTaxRegimeMeta(form.taxRegime)?.label ?? "Não definido"}
              </p>
              <p className="text-xs text-muted-foreground mt-3">
                Alíquota final
              </p>
              <p className="text-lg font-semibold text-foreground mt-1">
                {formatPercent(finalRate) ?? "0,00%"}
              </p>
            </div>
            <div className="rounded-xl border border-border/60 bg-background px-4 py-3">
              <p className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-muted-foreground" />
                Última revisão fiscal
              </p>
              <p className="text-xs text-muted-foreground mt-2">
                {formatConfigDate(taxConfiguredAt)}
              </p>
            </div>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              className="min-h-11 sm:min-h-9"
              onClick={onClose}
              disabled={saving}
            >
              Cancelar
            </Button>
            <Button
              className="min-h-11 sm:min-h-9"
              disabled={saving}
              onClick={onSave}
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : pendingTaxSetup ? (
                <Percent className="w-3.5 h-3.5" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {pendingTaxSetup
                ? "Salvar e iniciar importação"
                : "Salvar impostos"}
            </Button>
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
