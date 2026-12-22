"use client";

import { useRef, useState, useEffect } from "react";
import { Download, Upload, Loader2, HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ProductFilters } from "@/lib/types/products";
import * as XLSX from "xlsx";
import { importProductCosts } from "../_lib/import-product-costs";

interface Props {
  filters: ProductFilters;
  onImportDone: () => void;
  canImport: boolean;
}

export function CsvActions({ filters, onImportDone, canImport }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const helpRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    processed: number;
    total: number;
  } | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);

  useEffect(() => {
    if (!infoOpen) return;
    function handleClick(e: MouseEvent) {
      if (
        helpRef.current &&
        !helpRef.current.contains(e.target as Node) &&
        btnRef.current &&
        !btnRef.current.contains(e.target as Node)
      ) {
        setInfoOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [infoOpen]);

  function buildExportParams() {
    const params = new URLSearchParams();
    if (filters.search) params.set("search", filters.search);
    if (filters.minCost) params.set("minCost", filters.minCost);
    if (filters.maxCost) params.set("maxCost", filters.maxCost);
    if (filters.noCost) params.set("noCost", "true");
    if (filters.marketplace) params.set("marketplace", filters.marketplace);
    if (filters.companyId) params.set("companyId", filters.companyId);
    if (filters.marketplaceAccountId) {
      params.set("marketplaceAccountId", filters.marketplaceAccountId);
    }
    if (filters.listingStatus) {
      params.set("listingStatus", filters.listingStatus);
    }
    const qs = params.toString();
    return `/api/items/export-xlsx${qs ? `?${qs}` : ""}`;
  }

  function handleExport() {
    const link = document.createElement("a");
    link.href = buildExportParams();
    link.download = "produtos.xlsx";
    link.click();
  }

  function handleExportNoCost() {
    const params = new URLSearchParams();
    if (filters.search) params.set("search", filters.search);
    if (filters.marketplace) params.set("marketplace", filters.marketplace);
    if (filters.companyId) params.set("companyId", filters.companyId);
    if (filters.marketplaceAccountId) {
      params.set("marketplaceAccountId", filters.marketplaceAccountId);
    }
    if (filters.listingStatus) {
      params.set("listingStatus", filters.listingStatus);
    }
    params.set("noCost", "true");

    const link = document.createElement("a");
    link.href = `/api/items/export-xlsx?${params.toString()}`;
    link.download = "produtos-sem-custo.xlsx";
    link.click();
  }

  function parseXlsx(buffer: ArrayBuffer) {
    const workbook = XLSX.read(buffer, { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];

    const rows = XLSX.utils.sheet_to_json(sheet, {
      defval: "",
      raw: false,
    }) as Record<string, unknown>[];

    return rows.flatMap((row) => {
      const externalId = String(row["externalId"] ?? row["A"] ?? "").trim();
      const marketplace = String(row["marketplace"] ?? row["B"] ?? "").trim();
      const marketplaceAccountId = String(
        row["marketplaceAccountId"] ?? row["C"] ?? "",
      ).trim();
      const externalVariationId = String(
        row["externalVariationId"] ?? row["D"] ?? "",
      ).trim();

      if (!externalId || !marketplace) return [];

      const custo = String(row["custo"] ?? "").trim();
      if (custo === "") return [];
      const cost = parseFloat(custo.replace(",", "."));
      if (Number.isNaN(cost) || cost < 0) return [];

      return [
        {
          externalId,
          marketplace,
          marketplaceAccountId,
          ...(externalVariationId ? { externalVariationId } : {}),
          cost,
        },
      ];
    });
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportError(null);
    setImportSuccess(false);
    setImporting(true);

    try {
      const buffer = await file.arrayBuffer();
      const items = parseXlsx(buffer);

      if (items.length === 0) {
        setImportError(
          "Nenhuma linha com custo para importar. Preencha a coluna custo (R$) nas linhas que deseja atualizar.",
        );
        return;
      }

      if (items.some((item) => !String(item.marketplaceAccountId ?? "").trim())) {
        setImportError(
          "A planilha precisa conter a coluna oculta de conta conectada. Exporte um arquivo novo antes de importar.",
        );
        return;
      }

      setImportProgress({ processed: 0, total: items.length });
      const result = await importProductCosts(items, (processed) => {
        setImportProgress({ processed, total: items.length });
      });

      if (result.error) {
        // O lote que falhou pode ter gravado parte das linhas antes do erro.
        onImportDone();
        setImportError(
          result.processedCount > 0
            ? `Pelo menos ${result.processedCount} de ${items.length} linhas foram confirmadas. ${result.error} Reenvie a planilha para concluir.`
            : result.error,
        );
        return;
      }

      setImportSuccess(true);
      setTimeout(() => setImportSuccess(false), 4000);
      onImportDone();
    } catch {
      setImportError("Erro ao ler o arquivo.");
    } finally {
      setImporting(false);
      setImportProgress(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col items-end gap-1.5 sm:shrink-0">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="outline"
          size="sm"
          className="cursor-pointer gap-1.5"
          onClick={handleExport}
        >
          <Download className="h-3.5 w-3.5" />
          Exportar planilha
        </Button>

        <Button
          variant="outline"
          size="sm"
          className="cursor-pointer gap-1.5 text-amber-600 border-amber-300 hover:bg-amber-50 hover:text-amber-700 dark:hover:bg-amber-950/30"
          onClick={handleExportNoCost}
        >
          <Download className="h-3.5 w-3.5" />
          Exportar sem custo
        </Button>

        {canImport ? (
          <>
            <Button
              variant="outline"
              size="sm"
              className="cursor-pointer gap-1.5"
              disabled={importing}
              onClick={() => fileRef.current?.click()}
            >
              {importing ? (
                <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              Importar planilha
            </Button>

            <div className="relative">
              <button
                ref={btnRef}
                type="button"
                onClick={() => setInfoOpen((v) => !v)}
                className={cn(
                  "flex h-9 w-9 cursor-pointer items-center justify-center rounded-md border border-border transition-colors",
                  infoOpen
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
                aria-label="Como funciona?"
              >
                <HelpCircle className="h-4 w-4" />
              </button>

              {infoOpen && (
                <div
                  ref={helpRef}
                  className="absolute right-0 top-full z-50 mt-2 w-72 space-y-2 rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground shadow-lg"
                >
                  <p className="text-sm font-medium text-foreground">Como funciona?</p>
                  <ol className="list-inside list-decimal space-y-1.5 leading-relaxed">
                    <li>
                      <strong className="text-foreground">Exportar planilha</strong> baixa o Excel
                      do recorte atual. <strong className="text-amber-600">Exportar sem custo</strong>{" "}
                      baixa só linhas sem custo cadastrado.
                    </li>
                    <li>
                      Na importação, preencha só a coluna <strong className="text-foreground">custo</strong>{" "}
                      (R$) nas linhas a atualizar. Colunas como <strong className="text-foreground">sku</strong>{" "}
                      e nome do produto vêm na exportação apenas como referência —{" "}
                      <strong className="text-foreground">a planilha não altera SKU</strong>.
                    </li>
                    <li>
                      Salve e use <strong className="text-foreground">Importar planilha</strong>.
                    </li>
                  </ol>
                  <p className="text-[11px] text-muted-foreground/60">
                    Células vazias não apagam valores já cadastrados.
                  </p>
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>

      {canImport && importProgress && (
        <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
          Importando {importProgress.processed} de {importProgress.total} linhas...
        </p>
      )}
      {canImport && importError && (
        <p className="max-w-[calc(100vw-2rem)] text-right text-xs text-destructive sm:max-w-sm" role="alert">
          {importError}
        </p>
      )}
      {canImport && importSuccess && (
        <p className="text-xs text-success" role="status">Planilha importada com sucesso!</p>
      )}

      {canImport ? (
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={handleFileChange}
        />
      ) : null}
    </div>
  );
}
