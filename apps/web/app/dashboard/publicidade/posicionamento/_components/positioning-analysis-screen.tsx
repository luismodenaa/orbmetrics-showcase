"use client";

import {
  FormEvent,
  KeyboardEvent,
  MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Clock3,
  Crosshair,
  History,
  Loader2,
  Search,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/app/dashboard/_components/page-header";
import { DataFreshness } from "@/app/dashboard/_components/data-freshness";
import { MetricStrip } from "@/app/dashboard/_components/metric-strip";
import { capturePosthogEvent } from "@/lib/analytics-vendors";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";
import { getAvailableMarketplacesForFeature } from "@/lib/marketplace-product-availability";
import { GlobalFilterBar } from "@/app/dashboard/_components/global-filter-bar";
import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tooltip } from "@/components/ui/tooltip";
import {
  deletePositioningAnalysisHistoryEntry,
  getPositioningAnalysisHistory,
  getPositioningAnalysisStatus,
  openPositioningAnalysisStream,
  startPositioningAnalysis,
} from "@/lib/api/positioning";
import type {
  PositioningAnalysisHistoryEntry,
  PositioningAnalysisState,
  PositioningListingRow,
  PositioningSearchResponse,
} from "@/lib/types/positioning";

function formatListingType(value: string | null): string {
  if (!value) return "Tipo não informado";
  return value;
}

function formatPrice(value: number | null, currencyId?: string | null): string {
  if (value == null) return "Preço indisponível";
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: currencyId || "BRL",
  });
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function isTerminalState(state: PositioningAnalysisState | null): boolean {
  return state?.status === "completed" || state?.status === "failed";
}

function isTerminalHistoryEntry(
  entry: PositioningAnalysisHistoryEntry,
): boolean {
  return entry.status === "completed" || entry.status === "failed";
}

function historyStatusLabel(entry: PositioningAnalysisHistoryEntry): string {
  if (entry.status === "completed") return "Concluída";
  if (entry.status === "failed") return "Não concluída";
  return "Em andamento";
}

function sortHistoryItems(
  items: PositioningAnalysisHistoryEntry[],
): PositioningAnalysisHistoryEntry[] {
  return [...items].sort((a, b) => {
    const aIsActive = !isTerminalHistoryEntry(a);
    const bIsActive = !isTerminalHistoryEntry(b);
    if (aIsActive !== bIsActive) return aIsActive ? -1 : 1;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

function historyEntryFromState(
  state: PositioningAnalysisState,
): PositioningAnalysisHistoryEntry {
  return {
    requestId: state.requestId,
    marketplaceAccountId: state.marketplaceAccountId,
    sellerName: state.sellerName,
    query: state.query,
    status: state.status,
    progress: state.progress,
    message: state.message,
    createdAt: state.createdAt,
    updatedAt: state.updatedAt,
    completedAt: state.status === "completed" ? state.updatedAt : null,
    bestPosition: state.response?.summary.bestPosition ?? null,
    ownFoundCount: state.response?.summary.ownFoundCount ?? null,
    searchedResults: state.response?.searchedResults ?? null,
    maxResultsScanned: state.response?.maxResultsScanned ?? null,
    response: state.response ?? null,
    error: state.error ?? null,
  };
}

function stateFromHistoryEntry(
  entry: PositioningAnalysisHistoryEntry,
): PositioningAnalysisState {
  return {
    requestId: entry.requestId,
    jobId: null,
    userId: "",
    requestedByUserId: "",
    marketplaceAccountId: entry.marketplaceAccountId,
    marketplace: entry.response?.marketplace ?? "MERCADO_LIVRE",
    sellerName: entry.sellerName,
    query: entry.query,
    status: entry.status,
    progress: entry.progress,
    message: entry.message,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    response: entry.response ?? null,
    error: entry.error ?? null,
  };
}

function readErrorMessage(error: unknown): string {
  const payload = (error as { payload?: unknown } | null)?.payload;
  if (
    payload &&
    typeof payload === "object" &&
    "message" in payload &&
    typeof (payload as { message?: unknown }).message === "string"
  ) {
    return (payload as { message: string }).message;
  }

  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    typeof (payload as { error?: unknown }).error === "string"
  ) {
    return (payload as { error: string }).error;
  }

  return "Não foi possível consultar o posicionamento agora.";
}

function ResultRow({
  row,
  highlight,
}: {
  row: PositioningListingRow;
  highlight?: "own" | "competitor";
}) {
  return (
    <div className="flex gap-3 rounded-xl border border-border bg-card p-3">
      <ProductThumbnail
        src={row.thumbnail}
        alt={row.title}
        size={64}
        className="h-16 w-16 rounded-lg"
      />

      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="line-clamp-2 text-sm font-semibold text-foreground">
              {row.title}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{row.itemId}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {highlight === "own" ? (
              <Badge variant="default">Seu anúncio</Badge>
            ) : null}
            {highlight === "competitor" ? (
              <Badge variant="secondary">Concorrente</Badge>
            ) : null}
            <Badge variant="outline">
              Página {row.page} · Posição {row.position}
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{formatPrice(row.price, row.currencyId)}</span>
          <span>•</span>
          <span>{formatListingType(row.listingTypeLabel)}</span>
          <span>•</span>
          <span>{row.pagePosition}º na página</span>
        </div>

        {row.permalink ? (
          <a
            href={row.permalink}
            target="_blank"
            rel="noreferrer"
            className="inline-flex text-xs font-medium text-primary hover:underline"
          >
            Ver anúncio no marketplace
          </a>
        ) : null}
      </div>
    </div>
  );
}

function HistoryCard({
  items,
  isLoading,
  isStarting,
  open,
  onOpenChange,
  onSelect,
  onDelete,
  deletingRequestIds,
}: {
  items: PositioningAnalysisHistoryEntry[];
  isLoading: boolean;
  isStarting: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (entry: PositioningAnalysisHistoryEntry) => void;
  onDelete: (entry: PositioningAnalysisHistoryEntry) => void;
  deletingRequestIds: Set<string>;
}) {
  return (
    <details
      open={open}
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
      className="rounded-xl border border-border bg-card"
    >
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5">
        <span className="flex items-center gap-2 text-base font-semibold text-foreground">
          <History className="h-4 w-4 text-muted-foreground" />
          Últimas consultas
        </span>
        <span className="text-xs text-muted-foreground">
          {items.length.toLocaleString("pt-BR")} salvas
        </span>
      </summary>
      <div className="space-y-2 border-t border-border p-4 sm:p-5">
        {isStarting ? (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-3 rounded-xl border border-primary/20 bg-primary/8 px-4 py-4 text-sm text-foreground"
          >
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" aria-hidden="true" />
            <div>
              <p className="font-medium">Iniciando análise de posicionamento…</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Preparando a consulta e reservando o processamento.
              </p>
            </div>
          </div>
        ) : null}
        {isLoading ? (
          <div className="flex items-center gap-2 rounded-xl border border-dashed border-border bg-muted/30 px-4 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Carregando consultas recentes...
          </div>
        ) : items.length > 0 ? (
          items.map((entry) => {
            const isActive = !isTerminalHistoryEntry(entry);
            const isFailed = entry.status === "failed";
            const progress = Math.max(
              0,
              Math.min(100, Math.round(entry.progress)),
            );
            const isDeleting = deletingRequestIds.has(entry.requestId);
            const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
              if (!isActive) return;
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              onSelect(entry);
            };
            const handleDelete = (event: MouseEvent<HTMLButtonElement>) => {
              event.stopPropagation();
              onDelete(entry);
            };
            const itemContent = (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {isActive ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                      ) : null}
                      {isFailed ? (
                        <AlertCircle className="h-3.5 w-3.5 text-destructive" />
                      ) : null}
                      <p className="line-clamp-1 text-sm font-semibold text-foreground">
                        {entry.query}
                      </p>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {entry.sellerName || "Conta Mercado Livre"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock3 className="h-3.5 w-3.5" />
                    {formatDateTime(entry.completedAt ?? entry.updatedAt)}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Badge
                    variant={isActive ? "default" : "outline"}
                    className={
                      isFailed ? "border-destructive/30 text-destructive" : ""
                    }
                  >
                    {historyStatusLabel(entry)}
                  </Badge>
                  {isActive ? (
                    <Badge variant="outline">{progress}%</Badge>
                  ) : null}
                  {entry.status === "completed" ? (
                    <>
                      <Badge variant="outline">
                        Melhor posição {entry.bestPosition ?? "-"}
                      </Badge>
                      <Badge variant="secondary">
                        Seus anúncios {entry.ownFoundCount ?? 0}
                      </Badge>
                      <Badge variant="outline">
                        {entry.searchedResults ?? 0}/
                        {entry.maxResultsScanned ?? 0} analisados
                      </Badge>
                    </>
                  ) : null}
                  {entry.status === "completed" && entry.response ? (
                    <Button
                      type="button"
                      size="sm"
                      className="ml-auto h-8"
                      onClick={() => onSelect(entry)}
                      disabled={isDeleting}
                    >
                      <Search className="h-3.5 w-3.5" />
                      Verificar
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    className={
                      entry.status === "completed" && entry.response
                        ? "text-muted-foreground hover:text-destructive"
                        : "ml-auto text-muted-foreground hover:text-destructive"
                    }
                    aria-label="Excluir consulta"
                    title="Excluir consulta"
                    onClick={handleDelete}
                    disabled={isDeleting}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>

                {isActive ? (
                  <div className="mt-3 space-y-2">
                    <p className="text-xs text-muted-foreground">
                      {entry.message}
                    </p>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary transition-all duration-500"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                ) : null}

                {isFailed ? (
                  <p className="mt-3 text-xs text-muted-foreground">
                    {entry.error || entry.message}
                  </p>
                ) : null}
              </>
            );

            return (
              <div
                key={entry.requestId}
                role={isActive ? "button" : undefined}
                tabIndex={isActive ? 0 : undefined}
                onClick={isActive ? () => onSelect(entry) : undefined}
                onKeyDown={handleKeyDown}
                className={
                  isActive
                    ? "w-full rounded-xl border border-border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-ring"
                    : "w-full rounded-xl border border-border bg-card px-4 py-3 text-left"
                }
              >
                {itemContent}
              </div>
            );
          })
        ) : (
          <div className="rounded-xl border border-dashed border-border bg-muted/30 px-4 py-6 text-sm text-muted-foreground">
            Nenhuma consulta recente ainda.
          </div>
        )}
      </div>
    </details>
  );
}

export function PositioningAnalysisScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const marketplace = "MERCADO_LIVRE";
  const marketplaceAccountId =
    searchParams.get("marketplaceAccountId") ?? undefined;
  const queryFromUrl = searchParams.get("q") ?? "";
  const requestIdFromUrl = searchParams.get("requestId") ?? "";

  const [query, setQuery] = useState(queryFromUrl);
  const [analysisState, setAnalysisState] =
    useState<PositioningAnalysisState | null>(null);
  const [result, setResult] = useState<PositioningSearchResponse | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyItems, setHistoryItems] = useState<
    PositioningAnalysisHistoryEntry[]
  >([]);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [deletingHistoryIds, setDeletingHistoryIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [hasLoadedHistory, setHasLoadedHistory] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const eventSourceRef = useRef<EventSource | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const autoResumeAttemptedRef = useRef(false);

  const closeStream = useCallback(() => {
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
  }, []);

  const loadHistory = useCallback(async (signal?: AbortSignal) => {
    setIsHistoryLoading(true);
    try {
      const history = await getPositioningAnalysisHistory(signal);
      setHistoryItems(sortHistoryItems(history.items));
    } catch (err) {
      if ((err as Error | null)?.name !== "AbortError") {
        setHistoryItems([]);
      }
    } finally {
      if (!signal?.aborted) {
        setIsHistoryLoading(false);
        setHasLoadedHistory(true);
      }
    }
  }, []);

  const applyState = useCallback(
    (
      state: PositioningAnalysisState,
      options: { showResultOnResponse?: boolean } = {},
    ) => {
      const showResultOnResponse = options.showResultOnResponse ?? true;
      setAnalysisState(state);
      if (!isTerminalState(state)) setHistoryOpen(true);
      if (state.response && showResultOnResponse) setResult(state.response);
      setHistoryItems((current) =>
        sortHistoryItems([
          historyEntryFromState(state),
          ...current.filter((item) => item.requestId !== state.requestId),
        ]).slice(0, 10),
      );
      if (state.status === "failed") {
        setError(state.error || state.message);
        closeStream();
        void loadHistory();
      }
      if (state.status === "completed") {
        setError(null);
        closeStream();
        void loadHistory();
      }
    },
    [closeStream, loadHistory],
  );

  const openStream = useCallback(
    (requestId: string) => {
      closeStream();
      const source = openPositioningAnalysisStream(requestId);
      eventSourceRef.current = source;

      source.onmessage = (event) => {
        if (!event.data) return;
        try {
          applyState(JSON.parse(event.data) as PositioningAnalysisState);
        } catch {
          // Heartbeats e mensagens inválidas não devem derrubar a tela.
        }
      };

      source.onerror = () => {
        if (eventSourceRef.current !== source) return;
        setError(
          "Ainda estamos acompanhando sua análise. Atualizando o status...",
        );
      };
    },
    [applyState, closeStream],
  );

  useEffect(() => {
    setQuery(queryFromUrl);
  }, [queryFromUrl]);

  useEffect(() => {
    const abortController = new AbortController();
    void loadHistory(abortController.signal);
    return () => abortController.abort();
  }, [loadHistory]);

  useEffect(() => {
    if (!requestIdFromUrl) {
      closeStream();
      setAnalysisState(null);
      return;
    }

    let cancelled = false;
    const abortController = new AbortController();
    abortControllerRef.current?.abort();
    abortControllerRef.current = abortController;

    async function restore() {
      try {
        const state = await getPositioningAnalysisStatus(
          requestIdFromUrl,
          abortController.signal,
        );
        if (cancelled) return;
        if (isTerminalState(state)) {
          setResult(null);
        }
        applyState(state, { showResultOnResponse: !isTerminalState(state) });
        if (!isTerminalState(state)) {
          openStream(state.requestId);
        } else {
          updateUrl({
            companyId: undefined,
            marketplace: state.marketplace,
            marketplaceAccountId: state.marketplaceAccountId,
            q: state.query,
            requestId: null,
          });
        }
      } catch (err) {
        if ((err as Error | null)?.name === "AbortError") return;
        if (!cancelled) {
          setAnalysisState(null);
          setResult(null);
          setError(readErrorMessage(err));
        }
      }
    }

    void restore();

    return () => {
      cancelled = true;
      abortController.abort();
      if (abortControllerRef.current === abortController) {
        abortControllerRef.current = null;
      }
      closeStream();
    };
  }, [applyState, closeStream, openStream, requestIdFromUrl]);

  useEffect(() => {
    return () => {
      closeStream();
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, [closeStream]);

  function updateUrl(next: {
    companyId?: string;
    marketplace?: string;
    marketplaceAccountId?: string;
    q?: string;
    requestId?: string | null;
  }) {
    const params = new URLSearchParams(searchParams.toString());

    if ("companyId" in next) {
      if (next.companyId) params.set("companyId", next.companyId);
      else params.delete("companyId");
    }

    if (next.marketplace) params.set("marketplace", next.marketplace);
    else params.delete("marketplace");

    if (next.marketplaceAccountId) {
      params.set("marketplaceAccountId", next.marketplaceAccountId);
    } else {
      params.delete("marketplaceAccountId");
    }

    if (next.q && next.q.trim().length > 0) params.set("q", next.q.trim());
    else params.delete("q");

    if ("requestId" in next) {
      if (next.requestId) params.set("requestId", next.requestId);
      else params.delete("requestId");
    }

    router.push(`${pathname}?${params.toString()}`);
  }

  useEffect(() => {
    if (autoResumeAttemptedRef.current) return;
    if (requestIdFromUrl || isHistoryLoading || historyItems.length === 0) {
      return;
    }

    const activeEntry = historyItems.find(
      (entry) => !isTerminalHistoryEntry(entry),
    );
    autoResumeAttemptedRef.current = true;
    if (!activeEntry) return;

    setQuery(activeEntry.query);
    setError(null);
    setResult(activeEntry.response ?? null);
    setAnalysisState(stateFromHistoryEntry(activeEntry));
    setHistoryOpen(true);
    updateUrl({
      companyId: undefined,
      marketplace: activeEntry.response?.marketplace ?? marketplace,
      marketplaceAccountId: activeEntry.marketplaceAccountId,
      q: activeEntry.query,
      requestId: activeEntry.requestId,
    });
  }, [historyItems, isHistoryLoading, marketplace, requestIdFromUrl]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isStarting || (analysisState && !isTerminalState(analysisState))) {
      return;
    }

    if (!marketplaceAccountId) {
      setError("Selecione uma conta para consultar o posicionamento.");
      return;
    }

    if (query.trim().length < 3) {
      setError("Digite pelo menos 3 caracteres para buscar.");
      return;
    }

    closeStream();
    abortControllerRef.current?.abort();
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    setIsStarting(true);
    setHistoryOpen(true);
    setError(null);
    setResult(null);
    setAnalysisState(null);

    capturePosthogEvent(POSTHOG_WEB_EVENTS.positioningSearchSubmitted, {
      marketplace,
      query_length: query.trim().length,
    });

    try {
      const state = await startPositioningAnalysis({
        marketplaceAccountId,
        q: query,
        signal: abortController.signal,
      });
      applyState(state);
      updateUrl({
        marketplace,
        marketplaceAccountId,
        q: state.query,
        requestId: state.requestId,
      });
      if (!isTerminalState(state)) {
        openStream(state.requestId);
      }
    } catch (err) {
      if ((err as Error | null)?.name === "AbortError") return;
      setError(readErrorMessage(err));
    } finally {
      if (abortControllerRef.current === abortController) {
        abortControllerRef.current = null;
      }
      setIsStarting(false);
    }
  }

  function handleSelectHistory(entry: PositioningAnalysisHistoryEntry) {
    closeStream();
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setError(null);
    setIsStarting(false);
    setQuery(entry.query);
    setResult(entry.response ?? null);
    setAnalysisState(stateFromHistoryEntry(entry));
    setHistoryOpen(true);

    if (!isTerminalHistoryEntry(entry)) {
      updateUrl({
        companyId: undefined,
        marketplace: entry.response?.marketplace ?? marketplace,
        marketplaceAccountId: entry.marketplaceAccountId,
        q: entry.query,
        requestId: entry.requestId,
      });
      return;
    }

    if (entry.status === "failed") {
      setError(
        entry.error || entry.message || "A análise não pôde ser concluída.",
      );
    }

    updateUrl({
      companyId: undefined,
      marketplace: entry.response?.marketplace ?? marketplace,
      marketplaceAccountId: entry.marketplaceAccountId,
      q: entry.query,
      requestId: null,
    });
  }

  async function handleDeleteHistory(entry: PositioningAnalysisHistoryEntry) {
    if (deletingHistoryIds.has(entry.requestId)) return;

    setDeletingHistoryIds((current) => new Set(current).add(entry.requestId));
    setHistoryItems((current) =>
      current.filter((item) => item.requestId !== entry.requestId),
    );

    if (analysisState?.requestId === entry.requestId) {
      closeStream();
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setAnalysisState(null);
      setResult(null);
      updateUrl({
        marketplace,
        marketplaceAccountId,
        q: query,
        requestId: null,
      });
    }

    try {
      await deletePositioningAnalysisHistoryEntry(entry.requestId);
    } catch (err) {
      setError(readErrorMessage(err));
      void loadHistory();
    } finally {
      setDeletingHistoryIds((current) => {
        const next = new Set(current);
        next.delete(entry.requestId);
        return next;
      });
    }
  }

  const isRunning = Boolean(analysisState && !isTerminalState(analysisState));
  const shouldShowEmptyState = hasLoadedHistory && !isRunning && !result;
  const ownResults = result?.ownResults ?? [];
  const topCompetitors = result?.topCompetitors ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Crosshair}
        title="Análise de Posicionamento"
        description="Consulte a posição dos seus anúncios na busca do marketplace."
      />

      <GlobalFilterBar
        marketplace={marketplace}
        marketplaceAccountId={marketplaceAccountId}
        onScopeChange={(id) => {
          if (
            id === marketplaceAccountId &&
            searchParams.get("marketplace") === marketplace &&
            !searchParams.has("companyId")
          ) return;
          closeStream();
          setAnalysisState(null);
          setResult(null);
          setError(null);
          updateUrl({
            companyId: undefined,
            marketplace,
            marketplaceAccountId: id,
            q: queryFromUrl,
            requestId: null,
          });
        }}
        showDateFilter={false}
        scopeMode="account"
        scopeAllowedMarketplaces={getAvailableMarketplacesForFeature(
          "positioning",
        )}
        allowAllAccounts={false}
        emptyAccountLabel="Selecione uma conta"
        persistScopeSelection={false}
        showCompanyInAccountLabel
        autoSelectSingleAccount
      />

      <DataFreshness
        label="Consulta em tempo real."
        detail="A OrbMetrics analisa até os 150 primeiros anúncios da busca pública."
      />

      <Card className="overflow-visible">
        <CardHeader>
          <CardTitle className="text-base">Consultar termo</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-3 sm:flex-row"
          >
            <Input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                if (error) setError(null);
              }}
              placeholder="Ex.: produto X tamanho Y"
              className="h-10"
            />
            <Tooltip
              content="Selecione uma conta específica para executar a consulta."
              side="bottom"
              disabled={Boolean(marketplaceAccountId)}
            >
              <span className="inline-flex">
                <Button
                  type="submit"
                  className="h-10 px-4"
                  disabled={!marketplaceAccountId || isStarting || isRunning}
                >
                  {isStarting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Iniciando…
                    </>
                  ) : isRunning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Analisando…
                    </>
                  ) : (
                    <>
                      <Search className="h-4 w-4" aria-hidden="true" />
                      Buscar
                    </>
                  )}
                </Button>
              </span>
            </Tooltip>
          </form>

          {error ? (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <HistoryCard
        items={historyItems}
        isLoading={isHistoryLoading}
        isStarting={isStarting}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        onSelect={handleSelectHistory}
        onDelete={handleDeleteHistory}
        deletingRequestIds={deletingHistoryIds}
      />

      {result ? (
        <div className="space-y-6">
          <MetricStrip
            items={[
              {
                label: "Anúncios analisados",
                value: result.searchedResults.toLocaleString("pt-BR"),
                supporting: `Máximo de ${result.maxResultsScanned.toLocaleString("pt-BR")}`,
              },
              {
                label: "Seus anúncios",
                value: result.summary.ownFoundCount.toLocaleString("pt-BR"),
                supporting: "Encontrados na busca",
                state: result.summary.ownFoundCount > 0 ? "positive" : "attention",
              },
              {
                label: "Melhor posição",
                value: result.summary.bestPosition?.toLocaleString("pt-BR") ?? "Não encontrado",
                supporting: "No resultado analisado",
              },
              {
                label: "Na primeira página",
                value: result.summary.firstPageOwnCount.toLocaleString("pt-BR"),
                supporting: "Anúncios da conta",
                state: result.summary.firstPageOwnCount > 0 ? "positive" : "attention",
              },
            ]}
          />

          <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Seus anúncios encontrados
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {ownResults.length > 0 ? (
                  ownResults.map((row) => (
                    <ResultRow
                      key={`own-${row.itemId}`}
                      row={row}
                      highlight="own"
                    />
                  ))
                ) : (
                  <div className="rounded-xl border border-dashed border-border bg-muted/30 px-4 py-10 text-center text-sm text-muted-foreground">
                    Nenhum anúncio desta conta apareceu nos primeiros resultados
                    para o termo pesquisado.
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Top concorrentes encontrados
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {topCompetitors.length > 0 ? (
                  topCompetitors.map((row) => (
                    <ResultRow
                      key={`competitor-${row.itemId}`}
                      row={row}
                      highlight="competitor"
                    />
                  ))
                ) : (
                  <div className="rounded-xl border border-dashed border-border bg-muted/30 px-4 py-10 text-center text-sm text-muted-foreground">
                    Não houve concorrentes suficientes para o termo pesquisado.
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : shouldShowEmptyState ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
              <Crosshair className="h-6 w-6 text-muted-foreground" />
            </div>
            <div className="space-y-1">
              <p className="text-base font-semibold text-foreground">
                Consulte a posição dos seus anúncios
              </p>
              <p className="max-w-md text-sm text-muted-foreground">
                Escolha uma conta, pesquise um termo e acompanhe a análise em
                tempo real enquanto a OrbMetrics percorre a busca pública do
                Mercado Livre.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : null}

    </div>
  );
}
