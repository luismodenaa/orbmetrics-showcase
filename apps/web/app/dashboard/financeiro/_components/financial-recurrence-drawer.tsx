"use client";

import { useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createFinancialRecurrence, updateFinancialRecurrence } from "@/lib/api/financial";
import type { FinancialCategory, FinancialEntryType, FinancialRecurrence } from "@/lib/types/financial";
import { ENTRY_TYPE_LABELS, fieldControlClassName } from "./financial-format";

const recurrenceSchema = z.object({
  type: z.enum(["REVENUE", "EXPENSE", "WITHDRAWAL", "ADJUSTMENT"]),
  categoryId: z.string().min(1, "Selecione uma categoria"),
  description: z.string().trim().min(1, "Informe uma descrição").max(160),
  amount: z.coerce.number().min(0.01, "Informe um valor maior que zero"),
  dayOfMonth: z.coerce.number().int().min(1).max(31),
  startDate: z.string().min(10, "Informe a data inicial"),
  endDate: z.string().optional(),
});

type RecurrenceInput = z.input<typeof recurrenceSchema>;
type RecurrenceValues = z.output<typeof recurrenceSchema>;

const typeOptions: FinancialEntryType[] = ["EXPENSE", "REVENUE", "WITHDRAWAL", "ADJUSTMENT"];

function defaults(today: string): RecurrenceInput {
  return {
    type: "EXPENSE",
    categoryId: "",
    description: "",
    amount: 0,
    dayOfMonth: Number(today.slice(8, 10)),
    startDate: today,
    endDate: "",
  };
}

export function FinancialRecurrenceDrawer({
  open,
  recurrence,
  categories,
  marketplaceAccountId,
  today,
  onClose,
  onSaved,
}: {
  open: boolean;
  recurrence: FinancialRecurrence | null;
  categories: FinancialCategory[];
  marketplaceAccountId?: string;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<RecurrenceInput, undefined, RecurrenceValues>({
    resolver: zodResolver(recurrenceSchema),
    defaultValues: defaults(today),
  });

  const type = watch("type");
  const categoryId = watch("categoryId");
  const compatibleCategories = useMemo(() => {
    const expected = type === "REVENUE" ? "REVENUE" : "EXPENSE";
    return categories.filter(
      (category) =>
        (category.active || category.id === recurrence?.categoryId) &&
        category.type === expected,
    );
  }, [categories, recurrence?.categoryId, type]);

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    if (recurrence) {
      reset({
        type: recurrence.type,
        categoryId: recurrence.categoryId,
        description: recurrence.description,
        amount: recurrence.amount,
        dayOfMonth: recurrence.dayOfMonth,
        startDate: recurrence.startDate.slice(0, 10),
        endDate: recurrence.endDate?.slice(0, 10) ?? "",
      });
      return;
    }
    reset(defaults(today));
  }, [open, recurrence, reset, today]);

  useEffect(() => {
    if (!open || compatibleCategories.length === 0) return;
    if (!compatibleCategories.some((category) => category.id === categoryId)) {
      setValue("categoryId", compatibleCategories[0].id);
    }
  }, [categoryId, compatibleCategories, open, setValue]);

  async function submit(values: RecurrenceValues) {
    setSubmitError(null);
    const body: Record<string, unknown> = {
      type: values.type,
      categoryId: values.categoryId,
      description: values.description,
      amount: values.amount,
      dayOfMonth: values.dayOfMonth,
      startDate: values.startDate,
      endDate: values.endDate?.trim() || null,
      frequency: "MONTHLY",
    };
    try {
      if (recurrence) {
        await updateFinancialRecurrence(recurrence.id, body);
      } else {
        await createFinancialRecurrence({
          ...body,
          marketplaceAccountId: marketplaceAccountId || undefined,
          active: true,
        });
      }
      onSaved();
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Erro ao salvar recorrência");
    }
  }

  return (
    <Drawer open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      {open ? (
        <DrawerContent
          title={recurrence ? "Editar recorrência" : "Nova recorrência"}
          description="Defina a regra mensal. Ocorrências já geradas não serão alteradas."
        >
          <form onSubmit={handleSubmit(submit)} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tipo" error={errors.type?.message}>
                <select {...register("type")} className={fieldControlClassName}>
                  {typeOptions.map((option) => <option key={option} value={option}>{ENTRY_TYPE_LABELS[option]}</option>)}
                </select>
              </Field>
              <Field label="Categoria" error={errors.categoryId?.message}>
                <select {...register("categoryId")} className={fieldControlClassName}>
                  {compatibleCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </Field>
            </div>

            <Field label="Descrição" error={errors.description?.message}>
              <Input {...register("description")} placeholder="Ex: Aluguel do escritório" autoFocus />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Valor mensal" error={errors.amount?.message}>
                <Input type="number" min="0.01" step="0.01" {...register("amount")} />
              </Field>
              <Field label="Dia do mês" error={errors.dayOfMonth?.message}>
                <Input type="number" min="1" max="31" {...register("dayOfMonth")} />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Início" error={errors.startDate?.message}>
                <Input type="date" {...register("startDate")} />
              </Field>
              <Field label="Encerrar em (opcional)" error={errors.endDate?.message}>
                <Input type="date" {...register("endDate")} />
              </Field>
            </div>

            <p className="rounded-lg border border-primary/20 bg-primary/8 px-3 py-2 text-xs text-muted-foreground">
              {marketplaceAccountId || recurrence?.marketplaceAccountId
                ? "A regra fica vinculada à conta selecionada."
                : "A regra será geral e não ficará vinculada a uma conta específica."}
            </p>
            {submitError ? <p role="alert" className="text-sm text-destructive">{submitError}</p> : null}

            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>Cancelar</Button>
              <Button type="submit" disabled={isSubmitting || compatibleCategories.length === 0}>
                {isSubmitting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                {recurrence ? "Salvar alterações" : "Criar recorrência"}
              </Button>
            </div>
          </form>
        </DrawerContent>
      ) : null}
    </Drawer>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
