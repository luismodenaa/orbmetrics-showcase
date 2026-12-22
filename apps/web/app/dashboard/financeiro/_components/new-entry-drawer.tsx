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
import { createFinancialEntry, updateFinancialEntry } from "@/lib/api/financial";
import { useAuthStore } from "@/store/auth.store";
import type {
  FinancialCategory,
  FinancialEntry,
  FinancialEntryStatus,
  FinancialEntryType,
} from "@/lib/types/financial";
import {
  ENTRY_STATUS_LABELS,
  ENTRY_TYPE_LABELS,
  fieldControlClassName,
  toDateInputValueInTimezone,
} from "./financial-format";

const schema = z.object({
  type: z.enum(["REVENUE", "EXPENSE", "WITHDRAWAL", "ADJUSTMENT"]),
  categoryId: z.string().min(1, "Selecione uma categoria"),
  description: z.string().max(160).optional(),
  competenceDate: z.string().min(10, "Informe a data de competência"),
  cashDate: z.string().optional(),
  dueDate: z.string().optional(),
  amount: z.coerce.number().min(0.01, "Informe um valor maior que zero"),
  status: z.enum(["PENDING", "PAID", "CANCELLED"]),
  notes: z.string().max(1000).optional(),
});

type FormInput = z.input<typeof schema>;
type FormValues = z.output<typeof schema>;

interface NewEntryDrawerProps {
  open: boolean;
  categories: FinancialCategory[];
  editEntry?: FinancialEntry | null;
  defaultMarketplaceAccountId?: string;
  onClose: () => void;
  onSaved: () => void;
}

const typeOptions: FinancialEntryType[] = ["EXPENSE", "REVENUE", "WITHDRAWAL", "ADJUSTMENT"];
const statusOptions: FinancialEntryStatus[] = ["PENDING", "PAID", "CANCELLED"];

function defaultFormValues(today: string): FormInput {
  return {
    type: "EXPENSE",
    categoryId: "",
    competenceDate: today,
    dueDate: today,
    cashDate: "",
    status: "PENDING",
    amount: 0,
    description: "",
    notes: "",
  };
}

export function NewEntryDrawer({
  open,
  categories,
  editEntry = null,
  defaultMarketplaceAccountId,
  onClose,
  onSaved,
}: NewEntryDrawerProps) {
  const timezone = useAuthStore((state) => state.user?.timezone) ?? "America/Sao_Paulo";
  const today = toDateInputValueInTimezone(new Date(), timezone);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, undefined, FormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultFormValues(today),
  });

  const type = watch("type");
  const categoryId = watch("categoryId");
  const compatibleCategories = useMemo(() => {
    const expected = type === "REVENUE" ? "REVENUE" : "EXPENSE";
    return categories.filter(
      (category) =>
        (category.active || category.id === editEntry?.categoryId) &&
        category.type === expected,
    );
  }, [categories, editEntry?.categoryId, type]);

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    if (editEntry) {
      reset({
        type: editEntry.type,
        categoryId: editEntry.categoryId,
        description: editEntry.description ?? "",
        competenceDate: editEntry.competenceDate.slice(0, 10),
        cashDate: editEntry.cashDate?.slice(0, 10) ?? "",
        dueDate: editEntry.dueDate?.slice(0, 10) ?? "",
        amount: editEntry.amount,
        status: editEntry.status,
        notes: editEntry.notes ?? "",
      });
      return;
    }
    reset(defaultFormValues(today));
  }, [editEntry, open, reset, today]);

  useEffect(() => {
    if (!open || compatibleCategories.length === 0) return;
    if (!compatibleCategories.some((category) => category.id === categoryId)) {
      setValue("categoryId", compatibleCategories[0].id);
    }
  }, [categoryId, compatibleCategories, open, setValue]);

  async function onSubmit(values: FormValues) {
    setSubmitError(null);
    const body: Record<string, unknown> = {
      type: values.type,
      categoryId: values.categoryId,
      competenceDate: values.competenceDate,
      amount: values.amount,
      status: values.status,
      cashDate: values.cashDate?.trim() || null,
      dueDate: values.dueDate?.trim() || null,
      description: values.description?.trim() || null,
      notes: values.notes?.trim() || null,
    };

    try {
      if (editEntry) {
        await updateFinancialEntry(editEntry.id, body);
      } else {
        await createFinancialEntry({
          ...body,
          marketplaceAccountId: defaultMarketplaceAccountId || undefined,
        });
      }
      onSaved();
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Erro ao salvar lançamento");
    }
  }

  return (
    <Drawer open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      {open ? (
        <DrawerContent
          title={editEntry ? "Editar lançamento" : "Novo lançamento"}
          description={
            editEntry
              ? "Altere os dados desta ocorrência sem modificar a regra recorrente de origem."
              : "Registre uma movimentação pontual por competência."
          }
        >
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tipo" error={errors.type?.message}>
                <select {...register("type")} className={fieldControlClassName}>
                  {typeOptions.map((option) => (
                    <option key={option} value={option}>{ENTRY_TYPE_LABELS[option]}</option>
                  ))}
                </select>
              </Field>
              <Field label="Categoria" error={errors.categoryId?.message}>
                <select {...register("categoryId")} className={fieldControlClassName}>
                  {compatibleCategories.map((category) => (
                    <option key={category.id} value={category.id}>{category.name}</option>
                  ))}
                </select>
              </Field>
            </div>

            <Field label="Descrição" error={errors.description?.message}>
              <Input {...register("description")} placeholder="Ex: Aluguel do escritório" />
            </Field>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Competência" error={errors.competenceDate?.message}>
                <Input type="date" {...register("competenceDate")} />
              </Field>
              <Field label="Pagamento" error={errors.cashDate?.message}>
                <Input type="date" {...register("cashDate")} />
              </Field>
              <Field label="Vencimento" error={errors.dueDate?.message}>
                <Input type="date" {...register("dueDate")} />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Valor" error={errors.amount?.message}>
                <Input type="number" min="0.01" step="0.01" {...register("amount")} />
              </Field>
              <Field label="Status" error={errors.status?.message}>
                <select {...register("status")} className={fieldControlClassName}>
                  {statusOptions.map((option) => (
                    <option key={option} value={option}>{ENTRY_STATUS_LABELS[option]}</option>
                  ))}
                </select>
              </Field>
            </div>

            <Field label="Observações" error={errors.notes?.message}>
              <textarea
                {...register("notes")}
                rows={4}
                placeholder="Detalhes opcionais"
                className="min-h-24 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </Field>

            {defaultMarketplaceAccountId && !editEntry ? (
              <p className="rounded-lg border border-primary/20 bg-primary/8 px-3 py-2 text-xs text-muted-foreground">
                O lançamento será associado à conta selecionada nos filtros.
              </p>
            ) : null}
            {submitError ? <p role="alert" className="text-sm text-destructive">{submitError}</p> : null}

            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
                Cancelar
              </Button>
              <Button type="submit" disabled={isSubmitting || compatibleCategories.length === 0}>
                {isSubmitting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                {editEntry ? "Salvar alterações" : "Salvar lançamento"}
              </Button>
            </div>
          </form>
        </DrawerContent>
      ) : null}
    </Drawer>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
      {children}
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
