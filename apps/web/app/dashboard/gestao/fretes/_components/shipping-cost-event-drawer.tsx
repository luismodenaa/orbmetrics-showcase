"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  CircleAlert,
  Clock3,
  Loader2,
  RefreshCw,
  Truck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import { MarketplaceLogo } from "../../../_components/marketplace-logo";
import { ProductThumbnail } from "../../../_components/product-thumbnail";
import { getApiErrorMessage } from "@/lib/api-error-message";
import { cn } from "@/lib/utils";
import type {
  ShippingCostChangeEvent,
  ShippingCostChangeEventDetail,
  ShippingCostEvidence,
  ShippingCostReviewStatus,
} from "@/lib/types/shipping-cost-monitoring";
import {
  formatCauseHint,
  formatDateTime,
  formatLogisticLabel,
  formatMoneyFromCents,
  formatPackageMeasurement,
  hasPackageChange,
  REVIEW_STATUS_LABELS,
  SYSTEM_STATUS_LABELS,
} from "../_lib/shipping-cost-monitoring-format";

interface ShippingCostEventDrawerProps {
  event: ShippingCostChangeEvent;
  canWrite: boolean;
  onClose: () => void;
  onReviewed: (reviewStatus: ShippingCostReviewStatus) => void;
}

type DetailPayload =
  | ShippingCostChangeEventDetail
  | {
      event: ShippingCostChangeEventDetail;
      evidences?: ShippingCostEvidence[];
    };

function normalizeDetailPayload(payload: DetailPayload) {
  if ("event" in payload) {
    return {
      ...payload.event,
      evidences: payload.evidences ?? payload.event.evidences,
    };
  }
  return payload;
}

export function ShippingCostEventDrawer(props: ShippingCostEventDrawerProps) {
  return (
    <Drawer open onOpenChange={(open) => !open && props.onClose()}>
      <DrawerContent
        title="Alteração de frete"
        description="Confira o custo observado e as vendas que sustentam a detecção."
        className="max-w-2xl"
      >
        <ShippingCostEventContent key={props.event.id} {...props} />
      </DrawerContent>
    </Drawer>
  );
}

function ShippingCostEventContent({
  event,
  canWrite,
  onReviewed,
}: ShippingCostEventDrawerProps) {
  const [detail, setDetail] = useState<ShippingCostChangeEventDetail>(event);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [detailRetryKey, setDetailRetryKey] = useState(0);
  const [savingStatus, setSavingStatus] =
    useState<ShippingCostReviewStatus | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const mutationControllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => mutationControllerRef.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadDetail() {
      setLoading(true);
      setLoadError(null);
      try {
        const response = await fetch(
          `/api/shipping-cost-monitoring/events/${encodeURIComponent(event.id)}`,
          { cache: "no-store", signal: controller.signal },
        );
        const payload = (await response.json()) as DetailPayload;
        if (!response.ok) {
          throw new Error(
            getApiErrorMessage(
              payload,
              "Não foi possível carregar as evidências da alteração.",
            ),
          );
        }
        if (!controller.signal.aborted)
          setDetail(normalizeDetailPayload(payload));
      } catch (error: unknown) {
        if (controller.signal.aborted) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Não foi possível carregar as evidências da alteração.",
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadDetail();
    return () => controller.abort();
  }, [detailRetryKey, event.id]);

  async function updateReviewStatus(reviewStatus: ShippingCostReviewStatus) {
    if (!canWrite || loading || loadError || mutationControllerRef.current)
      return;
    const controller = new AbortController();
    mutationControllerRef.current = controller;
    setSavingStatus(reviewStatus);
    setMutationError(null);
    try {
      const response = await fetch(
        `/api/shipping-cost-monitoring/events/${encodeURIComponent(event.id)}/review-status`,
        {
          method: "PATCH",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reviewStatus }),
        },
      );
      const payload = (await response.json()) as unknown;
      if (!response.ok) {
        throw new Error(
          getApiErrorMessage(payload, "Não foi possível atualizar a revisão."),
        );
      }
      if (controller.signal.aborted) return;
      setDetail((current) => ({ ...current, reviewStatus }));
      onReviewed(reviewStatus);
    } catch (error: unknown) {
      if (controller.signal.aborted) return;
      setMutationError(
        error instanceof Error
          ? error.message
          : "Não foi possível atualizar a revisão.",
      );
    } finally {
      if (!controller.signal.aborted) {
        mutationControllerRef.current = null;
        setSavingStatus(null);
      }
    }
  }

  const packageChanged = hasPackageChange(
    detail.previousPackage,
    detail.currentPackage,
  );
  const evidences = detail.evidences ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        <ProductThumbnail
          src={detail.itemThumbnail}
          alt={detail.itemTitle}
          size={48}
          className="size-12 rounded-lg border border-border"
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start gap-2">
            <MarketplaceLogo marketplace={detail.marketplace} size={18} />
            {detail.itemPermalink ? (
              <a
                href={detail.itemPermalink}
                target="_blank"
                rel="noreferrer"
                className="min-w-0 break-words text-sm font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {detail.itemTitle}
              </a>
            ) : (
              <p className="break-words text-sm font-semibold text-foreground">
                {detail.itemTitle}
              </p>
            )}
          </div>
          <p className="mt-1 break-words text-xs text-muted-foreground">
            {detail.itemSku ? `SKU ${detail.itemSku} · ` : ""}
            {detail.externalItemId}
            {detail.variationKey ? ` · ${detail.variationKey}` : ""}
          </p>
          <p className="mt-1 text-xs capitalize text-muted-foreground">
            {formatLogisticLabel(detail.logisticMode, detail.logisticType)}
          </p>
        </div>
      </div>

      <section
        aria-labelledby="shipping-cost-detection-title"
        className="border-y border-border py-5"
      >
        <h3
          id="shipping-cost-detection-title"
          className="text-sm font-medium text-muted-foreground"
        >
          Detecção automática
        </h3>
        <p
          className={cn("mt-2 text-base font-semibold", {
            "text-warning": detail.systemStatus === "SUSPECTED",
            "text-success": detail.systemStatus === "CONFIRMED",
            "text-muted-foreground": detail.systemStatus === "DISMISSED",
          })}
        >
          {SYSTEM_STATUS_LABELS[detail.systemStatus]}
        </p>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          {DETECTION_DESCRIPTIONS[detail.systemStatus]}
        </p>
      </section>

      <dl className="grid grid-cols-2 gap-5 sm:grid-cols-3">
        <SummaryValue
          label="Frete anterior"
          value={formatMoneyFromCents(detail.previousCostCents)}
        />
        <SummaryValue
          label="Frete observado"
          value={formatMoneyFromCents(detail.currentCostCents)}
          emphasis
        />
        <SummaryValue
          label="Impacto mensal estimado"
          value={formatMoneyFromCents(detail.estimatedMonthlyImpactCents)}
        />
      </dl>

      <div
        className={cn(
          "flex items-start gap-3 border-l-2 pl-4",
          packageChanged ? "border-warning" : "border-border",
        )}
      >
        <div className="flex items-start gap-2.5">
          <CircleAlert
            className={cn(
              "mt-0.5 h-4 w-4 shrink-0",
              packageChanged ? "text-warning" : "text-muted-foreground",
            )}
          />
          <div>
            <p className="text-sm font-semibold text-foreground">
              Possível indício: {formatCauseHint(detail.causeHint)}
            </p>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              Este sinal ajuda na investigação, mas não prova sozinho a causa da
              mudança. Modalidade, descontos e regras logísticas também podem
              alterar o valor.
            </p>
          </div>
        </div>
      </div>

      <section aria-labelledby="shipping-cost-package-title">
        <div className="mb-3">
          <h3
            id="shipping-cost-package-title"
            className="text-sm font-semibold text-foreground"
          >
            Peso e dimensões observados
          </h3>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <PackageValue
            title="Referência anterior"
            value={formatPackageMeasurement(detail.previousPackage)}
            source={detail.previousPackage?.source}
            observedAt={
              detail.previousPackage?.lastObservedAt ??
              detail.previousPackage?.observedAt
            }
          />
          <PackageValue
            title="Observação atual"
            value={formatPackageMeasurement(detail.currentPackage)}
            source={detail.currentPackage?.source}
            observedAt={
              detail.currentPackage?.lastObservedAt ??
              detail.currentPackage?.observedAt
            }
            changed={packageChanged}
          />
        </div>
      </section>

      <section aria-labelledby="shipping-cost-evidence-title">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3
              id="shipping-cost-evidence-title"
              className="text-sm font-semibold text-foreground"
            >
              Linha do tempo de evidências
            </h3>
          </div>
          <span className="text-xs tabular-nums text-muted-foreground">
            {detail.evidenceCount.toLocaleString("pt-BR")} registros
          </span>
        </div>

        {loading ? <EvidenceSkeleton /> : null}
        {!loading && loadError ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/20 bg-destructive/5 p-4"
          >
            <p className="text-xs text-destructive">{loadError}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3 min-h-11"
              onClick={() => setDetailRetryKey((current) => current + 1)}
            >
              <RefreshCw className="size-4" aria-hidden="true" />
              Recarregar
            </Button>
          </div>
        ) : null}
        {!loading && !loadError && evidences.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-5 text-center">
            <p className="text-sm text-muted-foreground">
              Ainda não há evidências detalhadas disponíveis. Os valores acima
              representam a alteração detectada.
            </p>
          </div>
        ) : null}
        {!loading && !loadError && evidences.length > 0 ? (
          <ol className="divide-y divide-border">
            {evidences.map((evidence) => (
              <EvidenceItem key={evidence.id} evidence={evidence} />
            ))}
          </ol>
        ) : null}
      </section>

      <dl className="grid grid-cols-2 gap-4 border-t border-border pt-5 text-xs">
        <MetaValue label="Detecção" value={formatDateTime(detail.detectedAt)} />
        <MetaValue
          label="Confirmação"
          value={formatDateTime(detail.confirmedAt)}
        />
        <MetaValue
          label="Amostra de referência"
          value={
            typeof detail.baselineSampleSize === "number"
              ? `${detail.baselineSampleSize.toLocaleString("pt-BR")} venda(s)`
              : "Não informada"
          }
        />
      </dl>

      <section
        aria-labelledby="shipping-cost-review-title"
        className="border-t border-border pt-5"
      >
        <h3
          id="shipping-cost-review-title"
          className="text-base font-semibold text-foreground"
        >
          Sua revisão
        </h3>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          Marcar como verificada registra sua conferência. A confirmação do
          custo é automática e depende das vendas observadas.
        </p>
        {mutationError ? (
          <p className="mb-3 text-xs text-destructive" role="alert">
            {mutationError}
          </p>
        ) : null}
        <div className="mt-4 space-y-4">
          <div>
            <p className="text-sm font-medium text-foreground" role="status">
              Revisão: {REVIEW_STATUS_LABELS[detail.reviewStatus]}
            </p>
          </div>
          {canWrite ? (
            <div className="flex flex-wrap items-center gap-2">
              {detail.reviewStatus !== "PENDING" ? (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={
                    savingStatus !== null || loading || Boolean(loadError)
                  }
                  onClick={() => void updateReviewStatus("PENDING")}
                >
                  {savingStatus === "PENDING" ? (
                    <Loader2
                      className="size-4 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                  ) : (
                    <Clock3 className="size-4" aria-hidden="true" />
                  )}
                  Reabrir revisão
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={
                  savingStatus !== null ||
                  loading ||
                  Boolean(loadError) ||
                  detail.reviewStatus === "IGNORED"
                }
                onClick={() => void updateReviewStatus("IGNORED")}
              >
                {savingStatus === "IGNORED" ? (
                  <Loader2
                    className="size-4 animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : (
                  <X className="size-4" aria-hidden="true" />
                )}
                Ignorar revisão
              </Button>
              <Button
                type="button"
                className="min-h-11"
                disabled={
                  savingStatus !== null ||
                  loading ||
                  Boolean(loadError) ||
                  detail.reviewStatus === "VERIFIED"
                }
                onClick={() => void updateReviewStatus("VERIFIED")}
              >
                {savingStatus === "VERIFIED" ? (
                  <Loader2
                    className="size-4 animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : (
                  <Check className="size-4" aria-hidden="true" />
                )}
                Marcar como verificada
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Seu acesso permite consultar, mas não alterar a revisão.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

const DETECTION_DESCRIPTIONS = {
  SUSPECTED:
    "A OrbMetrics identificou um custo diferente e aguarda outra venda compatível para confirmar a alteração.",
  CONFIRMED:
    "O custo se repetiu em vendas distintas e a alteração foi confirmada automaticamente.",
  DISMISSED:
    "As observações seguintes não sustentaram esta alteração e a suspeita foi descartada automaticamente.",
};

function SummaryValue({
  label,
  value,
  emphasis,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "mt-1.5 text-lg font-bold tabular-nums",
          emphasis ? "text-primary" : "text-foreground",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function PackageValue({
  title,
  value,
  source,
  observedAt,
  changed,
}: {
  title: string;
  value: string;
  source?: string | null;
  observedAt?: string | null;
  changed?: boolean;
}) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{title}</p>
      <p className="mt-2 text-sm font-semibold tabular-nums text-foreground">
        {value}
      </p>
      {changed ? (
        <p className="mt-1 text-xs text-warning">Medição alterada</p>
      ) : null}
      <p className="mt-1 text-xs text-muted-foreground">
        {formatPackageSource(source)}
        {observedAt ? ` · ${formatDateTime(observedAt)}` : ""}
      </p>
    </div>
  );
}

function EvidenceItem({ evidence }: { evidence: ShippingCostEvidence }) {
  const roleLabel =
    evidence.role === "TRIGGER"
      ? "Levantou a suspeita"
      : evidence.role === "CONFIRMATION"
        ? "Confirmou a mudança"
        : evidence.role === "BASELINE"
          ? "Formou a referência"
          : "Evidência";

  return (
    <li className="flex gap-3 py-4">
      <Truck
        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">{roleLabel}</p>
            <div className="mt-0.5 space-y-1 text-xs text-muted-foreground">
              <p>{formatDateTime(evidence.saleAt)}</p>
              {evidence.shipmentExternalId ? (
                <p className="break-all tabular-nums">
                  Envio {evidence.shipmentExternalId}
                </p>
              ) : null}
              {evidence.orderExternalId ? (
                <a
                  href={`https://www.mercadolivre.com.br/vendas/${encodeURIComponent(evidence.orderExternalId)}/detalhe`}
                  target="_blank"
                  rel="noreferrer"
                  className="block w-fit max-w-full break-all py-0.5 tabular-nums underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Pedido {evidence.orderExternalId}
                </a>
              ) : null}
              {evidence.package ? (
                <p>Pacote: {formatPackageMeasurement(evidence.package)}</p>
              ) : null}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-sm font-bold tabular-nums text-foreground">
              {formatMoneyFromCents(evidence.sellerCostCents)}
            </p>
            {evidence.quantity ? (
              <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                {evidence.quantity} un.
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}

function formatPackageSource(source?: string | null): string {
  if (source === "SHIPMENT_REPORTED") return "Dados do envio";
  if (source === "LISTING_REGISTERED") return "Dados do anúncio";
  return "Origem não informada";
}

function MetaValue({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-medium tabular-nums text-foreground">{value}</dd>
    </div>
  );
}

function EvidenceSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Carregando evidências"
      className="space-y-4"
    >
      {Array.from({ length: 3 }).map((_, index) => (
        <div key={index} className="flex gap-3 py-3">
          <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-3 w-48 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
