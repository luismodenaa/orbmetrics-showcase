"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Circle,
  Clipboard,
  Clock3,
  CircleSlash2,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  X,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DashboardPagination } from "@/app/dashboard/_components/dashboard-pagination";
import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import { getApiErrorMessage } from "@/lib/api-error-message";
import type {
  PromotionMutationDetailResponse,
  PromotionMutationItem,
  PromotionMutationItemStatus,
  PromotionMutationRecommendedAction,
  PromotionMutationFailureStage,
  PromotionMutationStatus,
} from "@/lib/types/promotions";
import { cn } from "@/lib/utils";

interface PromotionProcessingDrawerProps {
  requestId: string;
  onClose: () => void;
  onTerminal?: () => void;
}

type ItemFilter = "ALL" | PromotionMutationItemStatus;

const TERMINAL_STATUSES = new Set<PromotionMutationStatus>([
  "COMPLETED",
  "PARTIAL",
  "FAILED",
]);
const DETAIL_POLL_INTERVAL_MS = 4_000;
const PAGE_SIZE = 20;

const STATUS_LABELS: Record<PromotionMutationStatus, string> = {
  QUEUED: "Aguardando processamento",
  CREATING_CAMPAIGN: "Criando campanha no marketplace",
  APPLYING_ITEMS: "Adicionando itens",
  SYNCING: "Conferindo a campanha",
  COMPLETED: "Processamento concluído",
  PARTIAL: "Concluído com pendências",
  FAILED: "Processamento não concluído",
};

const ACTION_LABELS: Record<PromotionMutationRecommendedAction, string> = {
  adjust_price: "Revise o preço promocional antes de tentar novamente.",
  disable_price_automation:
    "Desative a automação de preço do anúncio no marketplace.",
  review_variations: "Revise as variações deste anúncio.",
  review_listing: "Confira o estado atual do anúncio no marketplace.",
  reconnect_account: "Reconecte ou regularize a conta do marketplace.",
  open_campaign: "Confira se a campanha ainda está ativa no marketplace.",
  rename_campaign: "Escolha um nome diferente e envie a campanha novamente.",
  adjust_campaign_dates: "Revise as datas e envie a campanha novamente.",
  review_failed_items: "Consulte abaixo quais anúncios foram afetados e o motivo.",
  retry_operation: "Tente realizar a operação novamente em alguns instantes.",
  contact_support: "Se o problema persistir, envie este código ao suporte.",
};

const FAILURE_STAGE_LABELS: Record<PromotionMutationFailureStage, string> = {
  queue: "Falha ao iniciar o processamento",
  account_validation: "Falha ao validar a conta",
  campaign_creation: "Falha ao criar a campanha",
  item_application: "Falha ao adicionar os anúncios",
  final_sync: "Falha na conferência final",
};

function isTerminal(status: PromotionMutationStatus) {
  return TERMINAL_STATUSES.has(status);
}

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function formatMoney(value: number | null) {
  if (value === null) return null;
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function requestTone(status: PromotionMutationStatus) {
  if (status === "COMPLETED") {
    return {
      icon: CheckCircle2,
      className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    };
  }
  if (status === "PARTIAL") {
    return {
      icon: AlertTriangle,
      className: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
    };
  }
  if (status === "FAILED") {
    return { icon: XCircle, className: "bg-destructive/10 text-destructive" };
  }
  if (status === "QUEUED") {
    return { icon: Clock3, className: "bg-muted text-muted-foreground" };
  }
  return { icon: Loader2, className: "bg-primary/10 text-primary" };
}

export function PromotionProcessingDrawer({
  requestId,
  onClose,
  onTerminal,
}: PromotionProcessingDrawerProps) {
  const router = useRouter();
  const [detail, setDetail] =
    useState<PromotionMutationDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ItemFilter>("ALL");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search.trim());
  const [page, setPage] = useState(1);
  const [copied, setCopied] = useState(false);
  const requestRef = useRef<AbortController | null>(null);
  const hasLoadedRef = useRef(false);
  const initialFilterResolvedRef = useRef(false);
  const terminalNotifiedRef = useRef(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const load = useCallback(
    async (options: { background?: boolean } = {}) => {
      requestRef.current?.abort();
      const controller = new AbortController();
      requestRef.current = controller;
      if (options.background) setRefreshing(true);
      else if (!hasLoadedRef.current) setLoading(true);

      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (filter !== "ALL") params.set("itemStatus", filter);
      if (deferredSearch) params.set("q", deferredSearch);

      try {
        const response = await fetch(
          `/api/promotions/mutations/${encodeURIComponent(requestId)}?${params}`,
          { cache: "no-store", signal: controller.signal },
        );
        const payload = (await response.json().catch(() => null)) as unknown;
        if (!response.ok) {
          throw new Error(
            getApiErrorMessage(
              payload,
              "Não foi possível carregar este processamento.",
            ),
          );
        }
        const nextDetail = payload as PromotionMutationDetailResponse;
        setDetail(nextDetail);
        if (!initialFilterResolvedRef.current) {
          initialFilterResolvedRef.current = true;
          if (
            nextDetail.request.progress.failed > 0 &&
            (nextDetail.request.status === "PARTIAL" ||
              nextDetail.request.status === "FAILED")
          ) {
            setFilter("FAILED");
          } else if (
            nextDetail.request.status === "FAILED" &&
            nextDetail.request.progress.notProcessed > 0
          ) {
            setFilter("PENDING");
          }
        }
        hasLoadedRef.current = true;
        setError(null);
      } catch (loadError: unknown) {
        if (controller.signal.aborted) return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Não foi possível carregar este processamento.",
        );
      } finally {
        if (requestRef.current === controller) {
          setLoading(false);
          setRefreshing(false);
          requestRef.current = null;
        }
      }
    },
    [deferredSearch, filter, page, requestId],
  );

  useEffect(() => {
    void load();
    return () => {
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [deferredSearch, filter]);

  useEffect(() => {
    if (!detail || isTerminal(detail.request.status)) return;
    let cancelled = false;
    let timeout: number | undefined;

    function schedule() {
      timeout = window.setTimeout(async () => {
        if (document.visibilityState === "visible") {
          await load({ background: true });
        }
        if (!cancelled) schedule();
      }, DETAIL_POLL_INTERVAL_MS);
    }

    schedule();
    return () => {
      cancelled = true;
      if (timeout !== undefined) window.clearTimeout(timeout);
    };
  }, [detail, load]);

  useEffect(() => {
    if (!detail || !isTerminal(detail.request.status)) return;
    if (terminalNotifiedRef.current) return;
    terminalNotifiedRef.current = true;
    onTerminal?.();
  }, [detail, onTerminal]);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !drawerRef.current) return;
      const focusable = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [onClose]);

  const request = detail?.request;
  const tone = request ? requestTone(request.status) : null;
  const StatusIcon = tone?.icon ?? Loader2;

  async function copyRequestId() {
    await navigator.clipboard.writeText(requestId);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1_500);
  }

  function openCampaign() {
    if (!request?.campaignMlId) return;
    router.push(
      `/dashboard/gestao/promocoes/${encodeURIComponent(request.campaignMlId)}?accountId=${encodeURIComponent(request.account.id)}`,
    );
  }

  return (
    <>
      <button
        type="button"
        className="fixed inset-0 z-40 cursor-default bg-black/40 backdrop-blur-sm"
        onClick={onClose}
        aria-label="Fechar detalhes do processamento"
      />
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="promotion-processing-drawer-title"
        className="fixed inset-y-0 right-0 z-50 flex w-full max-w-2xl flex-col border-l border-border bg-card shadow-2xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <div
              className={cn(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                tone?.className ?? "bg-muted text-muted-foreground",
              )}
            >
              <StatusIcon
                className={cn(
                  "h-5 w-5",
                  request && !isTerminal(request.status) &&
                    request.status !== "QUEUED" &&
                    "animate-spin",
                )}
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="promotion-processing-drawer-title"
                  className="truncate text-sm font-semibold text-foreground"
                >
                  {request?.campaignName ?? "Processamento da campanha"}
                </h2>
                {request && (
                  <Badge variant="outline" className="text-[10px]">
                    {request.operation === "CREATE"
                      ? "Criação"
                      : request.operation === "DUPLICATE"
                        ? "Duplicação"
                        : "Participação"}
                  </Badge>
                )}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {request
                  ? `${STATUS_LABELS[request.status]} · ${request.account.label}`
                  : "Carregando informações..."}
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Fechar detalhes"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loading && !detail ? (
            <DrawerSkeleton />
          ) : error && !detail ? (
            <div className="flex min-h-full items-center justify-center p-6">
              <div className="max-w-sm text-center">
                <XCircle className="mx-auto h-8 w-8 text-destructive" />
                <p className="mt-3 text-sm font-semibold text-foreground">
                  Não foi possível abrir o processamento
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{error}</p>
                <Button className="mt-4" size="sm" onClick={() => void load()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Tentar novamente
                </Button>
              </div>
            </div>
          ) : detail ? (
            <div className="space-y-5 px-5 py-5">
              <ProcessingSteps detail={detail} />

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <SummaryValue
                  label="Total"
                  value={detail.request.progress.total}
                />
                <SummaryValue
                  label="Adicionados"
                  value={detail.request.progress.succeeded}
                  tone="success"
                />
                <SummaryValue
                  label="Com falha"
                  value={detail.request.progress.failed}
                  tone={detail.request.progress.failed > 0 ? "warning" : undefined}
                />
                <SummaryValue
                  label={
                    isTerminal(detail.request.status)
                      ? "Não processados"
                      : "Aguardando"
                  }
                  value={
                    isTerminal(detail.request.status)
                      ? detail.request.progress.notProcessed
                      : detail.request.progress.pending
                  }
                />
              </div>

              {detail.request.failure && (
                <FailureCallout
                  request={detail.request}
                  failure={detail.request.failure}
                />
              )}

              <section aria-labelledby="promotion-processing-items-title">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3
                      id="promotion-processing-items-title"
                      className="text-sm font-semibold text-foreground"
                    >
                      Anúncios da solicitação
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {detail.request.progress.notProcessed > 0
                        ? "Anúncios não processados não chegaram a ser enviados ao marketplace."
                        : "Consulte o resultado individual de cada anúncio."}
                    </p>
                  </div>
                  {refreshing && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Atualizando
                    </span>
                  )}
                </div>

                <div className="mt-3 flex gap-1 overflow-x-auto border-b border-border/70">
                  {([
                    ["ALL", "Todos", detail.request.progress.total],
                    ["SUCCESS", "Adicionados", detail.request.progress.succeeded],
                    ["FAILED", "Com falha", detail.request.progress.failed],
                    [
                      "PENDING",
                      isTerminal(detail.request.status)
                        ? "Não processados"
                        : "Aguardando",
                      isTerminal(detail.request.status)
                        ? detail.request.progress.notProcessed
                        : detail.request.progress.pending,
                    ],
                  ] as const).map(([value, label, count]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setFilter(value)}
                      aria-pressed={filter === value}
                      className={cn(
                        "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2 text-xs font-medium transition-colors",
                        filter === value
                          ? "border-primary text-primary"
                          : "border-transparent text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                      <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] tabular-nums">
                        {count}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="relative mt-3">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar por nome, SKU ou código do anúncio"
                    className="pl-8"
                    aria-label="Buscar itens do processamento"
                  />
                </div>

                <div className="mt-3 overflow-hidden rounded-xl border border-border">
                  {detail.items.length > 0 ? (
                    <div className="divide-y divide-border/70">
                      {detail.items.map((item) => (
                        <ProcessingItemRow key={item.mlItemId} item={item} />
                      ))}
                    </div>
                  ) : (
                    <div className="px-4 py-10 text-center">
                      <Search className="mx-auto h-5 w-5 text-muted-foreground" />
                      <p className="mt-2 text-sm font-medium text-foreground">
                        Nenhum item encontrado
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Ajuste o status ou o termo da busca.
                      </p>
                    </div>
                  )}
                </div>

                <DashboardPagination
                  page={detail.paging.page}
                  totalPages={detail.paging.totalPages}
                  pageStart={
                    detail.paging.total === 0
                      ? 0
                      : (detail.paging.page - 1) * detail.paging.pageSize + 1
                  }
                  pageEnd={Math.min(
                    detail.paging.page * detail.paging.pageSize,
                    detail.paging.total,
                  )}
                  total={detail.paging.total}
                  itemLabel="itens"
                  onPage={setPage}
                  className="mt-3"
                />
              </section>

              <div className="rounded-lg bg-muted/40 px-3 py-2.5 text-[11px] text-muted-foreground">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Solicitado em {formatDateTime(detail.request.createdAt)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyRequestId()}
                    className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary"
                  >
                    {copied ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Clipboard className="h-3 w-3" />
                    )}
                    {copied ? "Código copiado" : "Copiar código do processamento"}
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {detail && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-card px-5 py-3">
            <p className="text-[11px] text-muted-foreground">
              {isTerminal(detail.request.status)
                ? `Finalizado em ${formatDateTime(detail.request.finishedAt)}`
                : "Esta tela atualiza automaticamente durante o processamento."}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={onClose}>
                Fechar
              </Button>
              {detail.request.campaignMlId && (
                <Button size="sm" onClick={openCampaign}>
                  Abrir campanha
                  <ExternalLink className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function ProcessingSteps({ detail }: { detail: PromotionMutationDetailResponse }) {
  const { request } = detail;
  const currentStage = (() => {
    if (request.status === "QUEUED") return 0;
    if (request.status === "CREATING_CAMPAIGN") return 1;
    if (request.status === "APPLYING_ITEMS") return 2;
    if (request.status === "SYNCING") return 3;
    if (request.status === "FAILED") {
      if (request.failureStage === "queue") return 0;
      if (
        request.failureStage === "account_validation" ||
        request.failureStage === "campaign_creation"
      ) {
        return 1;
      }
      if (request.failureStage === "item_application") return 2;
      if (request.failureStage === "final_sync") return 3;
      return request.startedAt ? 1 : 0;
    }
    return 4;
  })();
  const steps = [
    "Na fila",
    request.operation === "PARTICIPATE" ? "Preparando" : "Campanha",
    "Itens",
    "Conferência",
    "Resultado",
  ];

  return (
    <section aria-label="Etapas do processamento">
      <div className="grid grid-cols-5">
        {steps.map((label, index) => {
          const completed =
            index < currentStage ||
            (index === currentStage && request.status === "COMPLETED");
          const failed = index === currentStage && request.status === "FAILED";
          const warning = index === 4 && request.status === "PARTIAL";
          const current = index === currentStage && !isTerminal(request.status);
          return (
            <div key={label} className="relative flex flex-col items-center">
              {index > 0 && (
                <span
                  className={cn(
                    "absolute right-1/2 top-2.5 h-px w-full",
                    index <= currentStage ? "bg-primary/50" : "bg-border",
                  )}
                />
              )}
              <span
                className={cn(
                  "relative z-10 flex h-5 w-5 items-center justify-center rounded-full border bg-card",
                  completed && "border-primary bg-primary text-primary-foreground",
                  current && "border-primary text-primary",
                  failed && "border-destructive bg-destructive text-white",
                  warning && "border-amber-500 bg-amber-500 text-white",
                  !completed && !current && !failed && !warning &&
                    "border-border text-muted-foreground",
                )}
              >
                {completed ? (
                  <Check className="h-3 w-3" />
                ) : current ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : failed ? (
                  <X className="h-3 w-3" />
                ) : warning ? (
                  <AlertTriangle className="h-3 w-3" />
                ) : (
                  <Circle className="h-2 w-2" />
                )}
              </span>
              <span
                className={cn(
                  "mt-1.5 text-center text-[10px] leading-tight text-muted-foreground",
                  (completed || current || failed || warning) &&
                    "font-medium text-foreground",
                )}
              >
                {label}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function SummaryValue({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "success" | "warning";
}) {
  return (
    <div className="rounded-xl border border-border bg-background px-3 py-3">
      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p
        className={cn(
          "mt-1 text-lg font-semibold tabular-nums text-foreground",
          tone === "success" && "text-emerald-600 dark:text-emerald-400",
          tone === "warning" && "text-amber-600 dark:text-amber-400",
        )}
      >
        {value.toLocaleString("pt-BR")}
      </p>
    </div>
  );
}

function FailureCallout({
  request,
  failure,
}: {
  request: PromotionMutationDetailResponse["request"];
  failure: NonNullable<PromotionMutationDetailResponse["request"]["failure"]>;
}) {
  const title = request.failureStage
    ? FAILURE_STAGE_LABELS[request.failureStage]
    : "Processamento não concluído";
  return (
    <div
      className={cn(
        "rounded-xl border p-3.5",
        request.status === "FAILED"
          ? "border-destructive/25 bg-destructive/5"
          : "border-amber-500/30 bg-amber-500/10",
      )}
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle
          className={cn(
            "mt-0.5 h-4 w-4 shrink-0",
            request.status === "FAILED"
              ? "text-destructive"
              : "text-amber-600 dark:text-amber-300",
          )}
        />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-foreground">{title}</p>
          <p className="mt-1 text-xs leading-relaxed text-foreground/90">
            {failure.message}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {ACTION_LABELS[failure.recommendedAction]}
          </p>
          {request.progress.notProcessed > 0 && (
            <p className="mt-2 text-[11px] font-medium text-foreground">
              {request.progress.notProcessed === 1
                ? "1 anúncio não foi processado."
                : `${request.progress.notProcessed.toLocaleString("pt-BR")} anúncios não foram processados.`}
            </p>
          )}
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            Código de suporte: {request.requestId.slice(0, 8)}
          </p>
        </div>
      </div>
    </div>
  );
}

function ProcessingItemRow({ item }: { item: PromotionMutationItem }) {
  const status =
    item.outcome === "SUCCESS"
      ? {
          icon: CheckCircle2,
          label: "Adicionado",
          className: "text-emerald-600 dark:text-emerald-400",
        }
      : item.outcome === "FAILED"
        ? { icon: XCircle, label: "Com falha", className: "text-destructive" }
        : item.outcome === "NOT_PROCESSED"
          ? {
              icon: CircleSlash2,
              label: "Não processado",
              className: "text-muted-foreground",
            }
        : {
            icon: Clock3,
            label: "Aguardando",
            className: "text-muted-foreground",
          };
  const ItemStatusIcon = status.icon;
  const dealPrice = formatMoney(item.dealPrice);

  return (
    <div className="flex items-start gap-3 bg-background px-3 py-3.5">
      <ProductThumbnail
        src={item.thumbnail}
        alt={item.title}
        size={44}
        className="h-11 w-11 rounded-lg border border-border"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-foreground">
              {item.title}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {item.sku ? `SKU ${item.sku} · ` : ""}
              {item.mlItemId}
              {dealPrice ? ` · ${dealPrice}` : ""}
            </p>
          </div>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 text-[11px] font-medium",
              status.className,
            )}
          >
            <ItemStatusIcon
              className={cn(
                "h-3.5 w-3.5",
                item.outcome === "PENDING" && "animate-pulse",
              )}
            />
            {status.label}
          </span>
        </div>
        {item.failure && (
          <div className="mt-2 rounded-md bg-destructive/5 px-2.5 py-2">
            <p className="text-[11px] leading-relaxed text-destructive">
              {item.failure.message}
            </p>
            <p className="mt-0.5 text-[10px] text-muted-foreground">
              {ACTION_LABELS[item.failure.recommendedAction]}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function DrawerSkeleton() {
  return (
    <div className="space-y-5 px-5 py-5">
      <div className="h-12 animate-pulse rounded-lg bg-muted" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="h-20 animate-pulse rounded-xl bg-muted" />
        ))}
      </div>
      <div className="h-9 animate-pulse rounded-lg bg-muted" />
      <div className="space-y-px overflow-hidden rounded-xl border border-border">
        {Array.from({ length: 5 }).map((_, index) => (
          <div key={index} className="h-20 animate-pulse bg-muted/70" />
        ))}
      </div>
    </div>
  );
}
