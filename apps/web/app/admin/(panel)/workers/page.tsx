"use client";

import { useEffect, useState, useCallback } from "react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

interface ActiveJob {
  id: string;
  queueName: string;
  source: string;
  phase: string | null;
  status: string;
  marketplaceAccountId: string | null;
  userId: string | null;
  attemptsMade: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  delayMs: number;
  failedReason: string | null;
  parentContext: string | null;
  correlationKey: string;
  data: Record<string, unknown>;
  timestamp: number;
  processedOn: number | null;
}

interface DelayedJob {
  id: string;
  queueName: string;
  source: string;
  phase: string | null;
  status: string;
  marketplaceAccountId: string | null;
  userId: string | null;
  attemptsMade: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  delayMs: number;
  failedReason: string | null;
  parentContext: string | null;
  correlationKey: string;
  data: Record<string, unknown>;
  timestamp: number;
  delay: number;
  runAt: number;
}

interface QueueCounts {
  name: string;
  active: number;
  waiting: number;
  delayed: number;
  failed: number;
  completed: number;
  completedRetained: number;
  processedLast24h: number | null;
  activeJobs: ActiveJob[];
  delayedJobs: DelayedJob[];
}

interface FailedJob {
  id: string;
  queue: string;
  source: string;
  phase: string | null;
  status: string;
  marketplaceAccountId: string | null;
  userId: string | null;
  failedReason: string;
  parentContext: string | null;
  correlationKey: string;
  stacktrace: string[];
  data: Record<string, unknown>;
  timestamp: number;
  attemptsMade: number;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  delayMs: number;
}

interface QueuesData {
  queues: QueueCounts[];
  recentFailedJobs: FailedJob[];
}

interface FailedJobsData {
  jobs: FailedJob[];
  total: number;
  page: number;
  pageSize: number;
}

interface OperationalFailure {
  id: string;
  createdAt: string;
  updatedAt: string;
  lastSeenAt: string;
  marketplaceAccountId: string | null;
  marketplace: string | null;
  userId: string | null;
  userEmail: string | null;
  sellerName: string | null;
  source: string;
  queueName: string;
  phase: string | null;
  resourceType: string;
  resourceId: string;
  classification: string;
  status: string;
  retryable: boolean;
  isSystemic: boolean;
  attemptCount: number;
  jobId: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  metadata: unknown;
}

interface OperationalFailuresData {
  failures: OperationalFailure[];
  total: number;
  page: number;
  pageSize: number;
  statusSummary: Array<{ status: string; count: number }>;
}

interface QueueConfig {
  queueName: string;
  concurrency: number;
}

interface EditForm {
  concurrency: string;
}

const FAILURES_PAGE_SIZE = 20;

function failedJobKey(job: { queue: string; id: string }) {
  return `${job.queue}:${job.id}`;
}

function PaginationBar({
  page,
  pageSize,
  total,
  onPageChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-[#8aa0ac]">
        Página {page} de {totalPages} · {total} item(ns)
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          className="rounded-full border border-[#31454f] px-4 py-2 text-sm text-[#a5b7c1] hover:text-white disabled:opacity-40"
        >
          Anterior
        </button>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className="rounded-full border border-[#31454f] px-4 py-2 text-sm text-[#a5b7c1] hover:text-white disabled:opacity-40"
        >
          Próxima
        </button>
      </div>
    </div>
  );
}

const QUEUE_INFO: Record<
  string,
  { concurrency: number; schedule: string; description: string }
> = {
  "system.scheduler": {
    concurrency: 1,
    schedule: "repeatables BullMQ",
    description: "Executa os schedulers operacionais do sistema.",
  },
  "marketplace.webhook.ingest": {
    concurrency: 10,
    schedule: "sob demanda",
    description: "Entrada de webhooks dos marketplaces.",
  },
  "marketplace.orders.recent.reconcile": {
    concurrency: 3,
    schedule: "configurado em Schedulers",
    description: "Reconcile recente de pedidos.",
  },
  "marketplace.orders.audit.reconcile": {
    concurrency: 2,
    schedule: "configurado em Schedulers",
    description: "Auditoria diária de pedidos.",
  },
  "marketplace.items.reconcile": {
    concurrency: 3,
    schedule: "configurado em Schedulers",
    description: "Reconcile incremental de itens.",
  },
  "marketplace.visits.reconcile": {
    concurrency: 1,
    schedule: "configurado em Schedulers",
    description: "Reconcile agregado de visitas por conta.",
  },
  "marketplace.item-visits.refresh": {
    concurrency: 1,
    schedule: "sob demanda",
    description: "Refresh limitado de visitas por item.",
  },
  "marketplace.promotions.reconcile": {
    concurrency: 2,
    schedule: "configurado em Schedulers",
    description: "Reconcile incremental de promoções.",
  },
  "marketplace.promotions.mutations": {
    concurrency: 1,
    schedule: "sob demanda",
    description: "Criação e duplicação assíncrona de promoções.",
  },
  "marketplace.onboarding.core": {
    concurrency: 1,
    schedule: "sob demanda",
    description: "Core do onboarding histórico por conta.",
  },
  "marketplace.onboarding.history.ads": {
    concurrency: 1,
    schedule: "sob demanda",
    description: "Backfill histórico de ads.",
  },
  "marketplace.onboarding.history.shipments": {
    concurrency: 1,
    schedule: "sob demanda",
    description: "Enriquecimento histórico de frete.",
  },
  "marketplace.ads.reconcile": {
    concurrency: 1,
    schedule: "configurado em Schedulers",
    description: "Refresh D-1 de Product Ads.",
  },
  "marketplace.ads.audit": {
    concurrency: 1,
    schedule: "configurado em Schedulers",
    description: "Auditoria D-2 de Product Ads.",
  },
  "marketplace.ads.live-cost.refresh": {
    concurrency: 1,
    schedule: "configurado em Schedulers",
    description: "Refresh intradiário de custo de Ads.",
  },
  "ads.positioning.analysis": {
    concurrency: 1,
    schedule: "sob demanda",
    description: "Análise de posicionamento sob demanda.",
  },
  "notifications.sales.digest": {
    concurrency: 4,
    schedule: "configurado em Schedulers",
    description: "Gera o relatório e entrega resumos comerciais por e-mail e Push.",
  },
  "notifications.sales.push": {
    concurrency: 8,
    schedule: "sob demanda",
    description: "Materializa notificações de vendas recentes antes da entrega Web Push.",
  },
  "notifications.admin.broadcast": {
    concurrency: 5,
    schedule: "sob demanda",
    description: "Envio de comunicados administrativos por e-mail.",
  },
};

const CONFIGURABLE = [
  "system.scheduler",
  "marketplace.webhook.ingest",
  "marketplace.orders.recent.reconcile",
  "marketplace.orders.audit.reconcile",
  "marketplace.items.reconcile",
  "marketplace.visits.reconcile",
  "marketplace.item-visits.refresh",
  "marketplace.promotions.reconcile",
  "marketplace.promotions.mutations",
  "marketplace.onboarding.core",
  "marketplace.onboarding.history.ads",
  "marketplace.onboarding.history.shipments",
  "marketplace.ads.reconcile",
  "marketplace.ads.audit",
  "marketplace.ads.live-cost.refresh",
  "ads.positioning.analysis",
  "notifications.sales.digest",
  "notifications.sales.push",
  "notifications.admin.broadcast",
];

function QueueMetric({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: number;
  tone?: "default" | "warning" | "danger" | "success";
}) {
  const toneClass =
    tone === "warning"
      ? "text-[#f2c572]"
      : tone === "danger"
        ? "text-[#ff8f7a]"
        : tone === "success"
          ? "text-[#7ce0a6]"
          : "text-white";

  return (
    <div className="rounded-2xl border border-[#22303a] bg-[#0b1014] px-4 py-3">
      <p className="text-xs uppercase tracking-wide text-[#667b88]">{label}</p>
      <p className={`mt-2 text-2xl font-semibold ${toneClass}`}>{value}</p>
    </div>
  );
}

export default function WorkersPage() {
  const [data, setData] = useState<QueuesData | null>(null);
  const [configs, setConfigs] = useState<QueueConfig[]>([]);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [stopping, setStopping] = useState<string | null>(null);
  const [clearingQueue, setClearingQueue] = useState<string | null>(null);
  const [clearFeedback, setClearFeedback] = useState<{
    queueName: string;
    status: "success" | "error";
    message: string;
  } | null>(null);
  const [expandedActive, setExpandedActive] = useState<string | null>(null);
  const [expandedDelayed, setExpandedDelayed] = useState<string | null>(null);
  const [expandedJob, setExpandedJob] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [operationalFailures, setOperationalFailures] =
    useState<OperationalFailuresData | null>(null);
  const [operationalFailuresPage, setOperationalFailuresPage] = useState(1);
  const [selectedFailureIds, setSelectedFailureIds] = useState<string[]>([]);
  const [failureAction, setFailureAction] = useState<
    null | "retry" | "ignore" | "discard"
  >(null);
  const [failedJobs, setFailedJobs] = useState<FailedJobsData | null>(null);
  const [failedJobsPage, setFailedJobsPage] = useState(1);
  const [selectedFailedJobKeys, setSelectedFailedJobKeys] = useState<string[]>(
    [],
  );
  const [failedJobsAction, setFailedJobsAction] = useState<
    null | "retry" | "ignore"
  >(null);
  const [form, setForm] = useState<EditForm>({
    concurrency: "",
  });

  const fetchData = useCallback(async () => {
    try {
      const opsParams = new URLSearchParams({
        status: "pending_manual",
        page: String(operationalFailuresPage),
        pageSize: String(FAILURES_PAGE_SIZE),
      });
      const failedParams = new URLSearchParams({
        page: String(failedJobsPage),
        pageSize: String(FAILURES_PAGE_SIZE),
      });
      const [queuesRes, configRes, operationalRes, failedJobsRes] =
        await Promise.all([
          fetch("/api/admin/queues"),
          fetch("/api/admin/queues/config"),
          fetch(`/api/admin/operational-failures?${opsParams.toString()}`),
          fetch(`/api/admin/queues/failed-jobs?${failedParams.toString()}`),
        ]);
      if (queuesRes.ok) setData((await queuesRes.json()) as QueuesData);
      if (configRes.ok) setConfigs((await configRes.json()) as QueueConfig[]);
      if (operationalRes.ok) {
        const payload =
          (await operationalRes.json()) as OperationalFailuresData;
        const maxPage = Math.max(
          1,
          Math.ceil(payload.total / Math.max(payload.pageSize, 1)),
        );
        if (operationalFailuresPage > maxPage) {
          setOperationalFailuresPage(maxPage);
        } else {
          setOperationalFailures(payload);
        }
      }
      if (failedJobsRes.ok) {
        const payload = (await failedJobsRes.json()) as FailedJobsData;
        const maxPage = Math.max(
          1,
          Math.ceil(payload.total / Math.max(payload.pageSize, 1)),
        );
        if (failedJobsPage > maxPage) {
          setFailedJobsPage(maxPage);
        } else {
          setFailedJobs(payload);
        }
      }
    } catch {
      // noop
    }
  }, [failedJobsPage, operationalFailuresPage]);

  useEffect(() => {
    void fetchData();
    const interval = setInterval(() => void fetchData(), 10_000);
    return () => clearInterval(interval);
  }, [fetchData]);

  function changeOperationalFailuresPage(nextPage: number) {
    setSelectedFailureIds([]);
    setOperationalFailuresPage(nextPage);
  }

  function changeFailedJobsPage(nextPage: number) {
    setSelectedFailedJobKeys([]);
    setFailedJobsPage(nextPage);
  }

  function openEdit(queueName: string) {
    const config = configs.find((entry) => entry.queueName === queueName);
    setForm({
      concurrency: String(
        config?.concurrency ?? QUEUE_INFO[queueName]?.concurrency ?? 1,
      ),
    });
    setEditing(queueName);
  }

  async function saveConfig(queueName: string) {
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        concurrency: parseInt(form.concurrency, 10),
      };
      const res = await fetch(
        `/api/admin/queues/${encodeURIComponent(queueName)}/config`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (res.ok) {
        setEditing(null);
        await fetchData();
      }
    } finally {
      setSaving(false);
    }
  }

  async function stopJob(queue: string, jobId: string) {
    setStopping(jobId);
    try {
      await fetch(`/api/admin/queues/${encodeURIComponent(queue)}/jobs/${jobId}`, {
        method: "DELETE",
      });
      await fetchData();
    } finally {
      setStopping(null);
    }
  }

  async function retry(queue: string, jobId: string) {
    setRetrying(jobId);
    try {
      await fetch(
        `/api/admin/queues/${encodeURIComponent(queue)}/jobs/${jobId}/retry`,
        { method: "POST" },
      );
      await fetchData();
    } finally {
      setRetrying(null);
    }
  }

  async function clearQueuePendingJobs(queueName: string, pendingCount: number) {
    if (pendingCount <= 0) return;
    const confirmed = window.confirm(
      `Limpar ${pendingCount} job(s) waiting/delayed de ${queueName}? Jobs ativos e falhas retidas não serão removidos.`,
    );
    if (!confirmed) return;

    setClearingQueue(queueName);
    setClearFeedback(null);
    try {
      const response = await fetch(
        `/api/admin/queues/${encodeURIComponent(queueName)}/clear`,
        { method: "POST" },
      );

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | { message?: string; error?: string }
          | null;
        setClearFeedback({
          queueName,
          status: "error",
          message:
            payload?.message ??
            payload?.error ??
            "Não foi possível limpar a fila.",
        });
        return;
      }

      const payload = (await response.json()) as {
        removed: number;
        failedRemovals: number;
      };
      setClearFeedback({
        queueName,
        status: payload.failedRemovals > 0 ? "error" : "success",
        message: `${payload.removed} job(s) removido(s)${
          payload.failedRemovals > 0
            ? `, ${payload.failedRemovals} falharam`
            : ""
        }.`,
      });
      await fetchData();
    } finally {
      setClearingQueue(null);
    }
  }

  async function runOperationalFailureAction(
    action: "retry" | "ignore" | "discard",
    ids: string[],
  ) {
    if (ids.length === 0) return;
    setFailureAction(action);
    try {
      const endpoint =
        action === "retry"
          ? "/api/admin/operational-failures/retry"
          : action === "ignore"
            ? "/api/admin/operational-failures/ignore"
            : "/api/admin/operational-failures";
      await fetch(endpoint, {
        method:
          action === "retry" ? "POST" : action === "ignore" ? "PATCH" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      setSelectedFailureIds([]);
      await fetchData();
    } finally {
      setFailureAction(null);
    }
  }

  async function runFailedJobsAction(
    action: "retry" | "ignore",
    keys: string[],
  ) {
    if (keys.length === 0 || !failedJobs) return;
    const selected = failedJobs.jobs.filter((job) =>
      keys.includes(failedJobKey(job)),
    );
    if (selected.length === 0) return;

    setFailedJobsAction(action);
    try {
      await Promise.all(
        selected.map((job) =>
          fetch(
            action === "retry"
              ? `/api/admin/queues/${encodeURIComponent(job.queue)}/jobs/${job.id}/retry`
              : `/api/admin/queues/${encodeURIComponent(job.queue)}/jobs/${job.id}`,
            { method: action === "retry" ? "POST" : "DELETE" },
          ),
        ),
      );
      setSelectedFailedJobKeys([]);
      await fetchData();
    } finally {
      setFailedJobsAction(null);
    }
  }

  if (!data) {
    return <p className="text-base text-[#8aa0ac]">Carregando estado das filas...</p>;
  }

  const totals = data.queues.reduce(
    (acc, queue) => {
      acc.active += queue.active;
      acc.waiting += queue.waiting;
      acc.delayed += queue.delayed;
      acc.failed += queue.failed;
      return acc;
    },
    { active: 0, waiting: 0, delayed: 0, failed: 0 },
  );

  const pageFailureIds = operationalFailures?.failures.map((f) => f.id) ?? [];
  const allPageFailuresSelected =
    pageFailureIds.length > 0 &&
    pageFailureIds.every((id) => selectedFailureIds.includes(id));

  const pageFailedJobKeys = failedJobs?.jobs.map(failedJobKey) ?? [];
  const allPageFailedJobsSelected =
    pageFailedJobKeys.length > 0 &&
    pageFailedJobKeys.every((key) => selectedFailedJobKeys.includes(key));
  const selectedIncludesAuditJob = (failedJobs?.jobs ?? []).some(
    (job) =>
      job.queue === "observability.admin.audit" &&
      selectedFailedJobKeys.includes(failedJobKey(job)),
  );

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-3xl font-semibold tracking-tight text-white">Workers e filas</h1>
        <p className="mt-2 max-w-3xl text-base text-[#8aa0ac]">
          Estado atual das filas BullMQ, jobs ativos e delayed, falhas recentes e
          configuração operacional de concorrência.
        </p>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <QueueMetric label="Jobs ativos" value={totals.active} />
        <QueueMetric label="Waiting" value={totals.waiting} />
        <QueueMetric label="Delayed" value={totals.delayed} tone="warning" />
        <QueueMetric label="Falhas" value={totals.failed} tone={totals.failed > 0 ? "danger" : "success"} />
      </section>

      <section className="grid gap-5 xl:grid-cols-2">
        {data.queues.map((queue) => {
          const info = QUEUE_INFO[queue.name];
          const config = configs.find((entry) => entry.queueName === queue.name);
          const isConfigurable = CONFIGURABLE.includes(queue.name);
          const isEditing = editing === queue.name;
          const isBusy = queue.active + queue.waiting + queue.delayed > 0;
          const pendingCount = queue.waiting + queue.delayed;
          const isWebhookQueue = queue.name === "marketplace.webhook.ingest";
          const isAuditQueue = queue.name === "observability.admin.audit";
          const completedLabel = isWebhookQueue ? "Processados 24h" : "Concluídos";
          const completedValue = isWebhookQueue
            ? (queue.processedLast24h ?? 0)
            : queue.completed;

          return (
            <div
              key={queue.name}
              className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="text-lg font-semibold text-white">{queue.name}</h2>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-medium ${
                        isBusy
                          ? "bg-[#183726] text-[#8fe0ae]"
                          : "bg-[#2a3137] text-[#b4c2ca]"
                      }`}
                    >
                      {isBusy ? "ativo" : "idle"}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-[#8aa0ac]">
                    {info?.description ?? "Fila operacional"}
                  </p>
                  <p className="mt-2 text-sm text-[#6f838f]">
                    concurrency {config?.concurrency ?? info?.concurrency ?? 1} ·{" "}
                    {info?.schedule ?? "sob demanda"}
                  </p>
                  {isWebhookQueue ? (
                    <p className="mt-2 text-xs text-[#5f7785]">
                      A fila retém só os últimos 100 concluídos no BullMQ. A métrica
                      principal aqui usa SyncEvent nas últimas 24h.
                    </p>
                  ) : null}
                  {isAuditQueue ? (
                    <p className="mt-2 text-xs text-[#5f7785]">
                      Evidência protegida: somente retry é permitido; limpeza e
                      cancelamento manual ficam desabilitados.
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  {pendingCount > 0 && !isAuditQueue ? (
                    <button
                      onClick={() =>
                        void clearQueuePendingJobs(queue.name, pendingCount)
                      }
                      disabled={clearingQueue === queue.name}
                      className="rounded-full border border-[#7b3434] px-4 py-2 text-sm text-[#ff9c9c] hover:bg-[#301414] disabled:opacity-50"
                    >
                      {clearingQueue === queue.name
                        ? "Limpando..."
                        : "Limpar pendentes"}
                    </button>
                  ) : null}
                  {isConfigurable && !isEditing ? (
                    <button
                      onClick={() => openEdit(queue.name)}
                      className="rounded-full border border-[#30424d] px-4 py-2 text-sm text-[#a5b7c1] hover:border-[#456070] hover:text-white"
                    >
                      Configurar
                    </button>
                  ) : null}
                </div>
              </div>
              {clearFeedback?.queueName === queue.name ? (
                <p
                  className={`mt-3 text-right text-sm ${
                    clearFeedback.status === "success"
                      ? "text-[#7ce0a6]"
                      : "text-[#ff8f7a]"
                  }`}
                >
                  {clearFeedback.message}
                </p>
              ) : null}

              {isEditing ? (
                <div className="mt-5 rounded-2xl border border-[#22303a] bg-[#0b1014] p-4">
                  <div className="grid gap-3 md:grid-cols-[1fr_auto]">
                    <label className="flex flex-col gap-2 text-sm text-[#8aa0ac]">
                      Concurrency
                      <input
                        type="number"
                        min={1}
                        value={form.concurrency}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            concurrency: event.target.value,
                          }))
                        }
                        className="rounded-xl border border-[#31454f] bg-[#121a20] px-3 py-2 text-white outline-none focus:border-[#5684a0]"
                      />
                    </label>
                    <div className="flex items-end gap-2">
                      <button
                        onClick={() => void saveConfig(queue.name)}
                        disabled={saving}
                        className="rounded-full bg-[#20445c] px-4 py-2 text-sm text-white hover:bg-[#2a5c7b] disabled:opacity-50"
                      >
                        {saving ? "Salvando..." : "Salvar"}
                      </button>
                      <button
                        onClick={() => setEditing(null)}
                        className="rounded-full border border-[#30424d] px-4 py-2 text-sm text-[#a5b7c1] hover:text-white"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="mt-5 grid gap-3 md:grid-cols-5">
                <QueueMetric label="Ativos" value={queue.active} />
                <QueueMetric label="Waiting" value={queue.waiting} />
                <QueueMetric label="Delayed" value={queue.delayed} tone="warning" />
                <QueueMetric
                  label="Falhas"
                  value={queue.failed}
                  tone={queue.failed > 0 ? "danger" : "success"}
                />
                <QueueMetric label={completedLabel} value={completedValue} />
              </div>

              {queue.delayedJobs.length > 0 ? (
                <div className="mt-5">
                  <button
                    onClick={() =>
                      setExpandedDelayed(
                        expandedDelayed === queue.name ? null : queue.name,
                      )
                    }
                    className="flex w-full items-center justify-between rounded-2xl border border-[#60471a] bg-[#1d1710] px-4 py-3 text-sm text-[#f2c572]"
                  >
                    <span>
                      {queue.delayedJobs.length} job(s) reagendado(s)
                    </span>
                    <span>{expandedDelayed === queue.name ? "▲" : "▼"}</span>
                  </button>
                  {expandedDelayed === queue.name ? (
                    <div className="mt-3 space-y-3">
                      {queue.delayedJobs.map((job) => (
                        <div
                          key={job.id}
                          className="rounded-2xl border border-[#60471a] bg-[#120e08] p-4"
                        >
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="font-mono text-sm text-[#c8b28f]">#{job.id}</span>
                            <span className="text-sm text-[#e0c08b]">
                              roda{" "}
                              {formatDistanceToNow(new Date(job.runAt), {
                                addSuffix: true,
                                locale: ptBR,
                              })}
                            </span>
                            {job.phase ? (
                              <span className="rounded-full bg-[#251c11] px-3 py-1 text-xs text-[#dcbf88]">
                                {job.phase}
                              </span>
                            ) : null}
                            {job.parentContext ? (
                              <span className="text-sm text-[#a88f63]">
                                {job.parentContext}
                              </span>
                            ) : null}
                            {!isAuditQueue ? (
                              <button
                                onClick={() => void stopJob(queue.name, job.id)}
                                disabled={stopping === job.id}
                                className="ml-auto rounded-full border border-[#7b3434] px-4 py-2 text-sm text-[#ff9c9c] hover:bg-[#301414] disabled:opacity-50"
                              >
                                {stopping === job.id ? "Cancelando..." : "Cancelar"}
                              </button>
                            ) : null}
                          </div>
                          <div className="mt-3 space-y-1 text-sm text-[#8aa0ac]">
                            <p>
                              source {job.source} · conta {job.marketplaceAccountId ?? "n/a"}
                            </p>
                            <p>correlation {job.correlationKey}</p>
                          </div>
                          <pre className="mt-3 overflow-x-auto rounded-xl bg-black/30 p-3 text-xs text-[#8aa0ac]">
                            {JSON.stringify(job.data, null, 2)}
                          </pre>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {queue.activeJobs.length > 0 ? (
                <div className="mt-5">
                  <button
                    onClick={() =>
                      setExpandedActive(
                        expandedActive === queue.name ? null : queue.name,
                      )
                    }
                    className="flex w-full items-center justify-between rounded-2xl border border-[#29455b] bg-[#11202a] px-4 py-3 text-sm text-[#94cbe7]"
                  >
                    <span>{queue.activeJobs.length} job(s) ativos</span>
                    <span>{expandedActive === queue.name ? "▲" : "▼"}</span>
                  </button>
                  {expandedActive === queue.name ? (
                    <div className="mt-3 space-y-3">
                      {queue.activeJobs.map((job) => (
                        <div
                          key={job.id}
                          className="rounded-2xl border border-[#29455b] bg-[#0f1720] p-4"
                        >
                          <div className="flex flex-wrap items-center gap-3">
                            <span className="font-mono text-sm text-[#bdd8e6]">#{job.id}</span>
                            {job.processedOn ? (
                              <span className="text-sm text-[#8aa0ac]">
                                iniciado{" "}
                                {formatDistanceToNow(new Date(job.processedOn), {
                                  addSuffix: true,
                                  locale: ptBR,
                                })}
                              </span>
                            ) : null}
                            {job.phase ? (
                              <span className="rounded-full bg-[#19313e] px-3 py-1 text-xs text-[#9ed4ef]">
                                {job.phase}
                              </span>
                            ) : null}
                            {job.parentContext ? (
                              <span className="text-sm text-[#8aa0ac]">
                                {job.parentContext}
                              </span>
                            ) : null}
                            {!isAuditQueue ? (
                              <button
                                onClick={() => void stopJob(queue.name, job.id)}
                                disabled={stopping === job.id}
                                className="ml-auto rounded-full border border-[#7b3434] px-4 py-2 text-sm text-[#ff9c9c] hover:bg-[#301414] disabled:opacity-50"
                              >
                                {stopping === job.id ? "Parando..." : "Parar"}
                              </button>
                            ) : null}
                          </div>
                          <div className="mt-3 space-y-1 text-sm text-[#8aa0ac]">
                            <p>
                              source {job.source} · conta {job.marketplaceAccountId ?? "n/a"}
                            </p>
                            <p>correlation {job.correlationKey}</p>
                          </div>
                          <pre className="mt-3 overflow-x-auto rounded-xl bg-black/30 p-3 text-xs text-[#8aa0ac]">
                            {JSON.stringify(job.data, null, 2)}
                          </pre>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </section>

      <section className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-white">Fila manual de falhas</h2>
            <p className="mt-1 text-sm text-[#8aa0ac]">
              Unidades e jobs terminais aguardando ação administrativa.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() =>
                void runOperationalFailureAction("retry", selectedFailureIds)
              }
              disabled={selectedFailureIds.length === 0 || failureAction !== null}
              className="rounded-full bg-[#20445c] px-4 py-2 text-sm text-white hover:bg-[#2a5c7b] disabled:opacity-50"
            >
              {failureAction === "retry" ? "Reprocessando..." : "Reprocessar"}
            </button>
            <button
              onClick={() =>
                void runOperationalFailureAction("ignore", selectedFailureIds)
              }
              disabled={selectedFailureIds.length === 0 || failureAction !== null}
              className="rounded-full border border-[#6b5b27] px-4 py-2 text-sm text-[#f2c572] hover:bg-[#2b2414] disabled:opacity-50"
            >
              {failureAction === "ignore" ? "Ignorando..." : "Ignorar"}
            </button>
            <button
              onClick={() =>
                void runOperationalFailureAction("discard", selectedFailureIds)
              }
              disabled={selectedFailureIds.length === 0 || failureAction !== null}
              className="rounded-full border border-[#7b3434] px-4 py-2 text-sm text-[#ff9c9c] hover:bg-[#301414] disabled:opacity-50"
            >
              {failureAction === "discard" ? "Descartando..." : "Descartar"}
            </button>
          </div>
        </div>

        {pageFailureIds.length > 0 ? (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-[#2a383f] bg-[#0b1014] px-4 py-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-[#c5d4dc]">
              <input
                type="checkbox"
                checked={allPageFailuresSelected}
                onChange={(event) => {
                  if (event.target.checked) {
                    setSelectedFailureIds((current) => [
                      ...new Set([...current, ...pageFailureIds]),
                    ]);
                  } else {
                    setSelectedFailureIds((current) =>
                      current.filter((id) => !pageFailureIds.includes(id)),
                    );
                  }
                }}
                className="size-4 rounded border-[#556873] bg-[#0b1014]"
              />
              Selecionar todos
            </label>
            <span className="text-sm text-[#8aa0ac]">
              {selectedFailureIds.length} selecionado(s)
            </span>
          </div>
        ) : null}

        <div className="space-y-3">
          {!operationalFailures || operationalFailures.failures.length === 0 ? (
            <p className="rounded-2xl border border-[#22303a] bg-[#0b1014] px-4 py-5 text-sm text-[#7f95a2]">
              Nenhuma falha operacional pendente na fila manual.
            </p>
          ) : (
            operationalFailures.failures.map((failure) => {
              const checked = selectedFailureIds.includes(failure.id);
              return (
                <div
                  key={failure.id}
                  className="rounded-2xl border border-[#3a2f21] bg-[#16110d] p-4"
                >
                  <div className="flex flex-wrap items-start gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) =>
                        setSelectedFailureIds((current) =>
                          event.target.checked
                            ? [...current, failure.id]
                            : current.filter((id) => id !== failure.id),
                        )
                      }
                      className="mt-1 size-4 rounded border-[#556873] bg-[#0b1014]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[#2a2018] px-3 py-1 text-xs text-[#f0c28c]">
                          {failure.queueName}
                        </span>
                        <span className="rounded-full bg-[#2a2018] px-3 py-1 text-xs text-[#f0c28c]">
                          {failure.classification}
                        </span>
                        <span className="rounded-full bg-[#22303a] px-3 py-1 text-xs text-[#b8c6ce]">
                          {failure.resourceType}:{failure.resourceId}
                        </span>
                        <span className="text-sm text-[#b6948c]">
                          visto{" "}
                          {formatDistanceToNow(new Date(failure.lastSeenAt), {
                            addSuffix: true,
                            locale: ptBR,
                          })}
                        </span>
                      </div>
                      <p className="mt-2 text-sm text-[#f5d8b5]">
                        {failure.lastErrorMessage ?? "Sem mensagem de erro"}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#9fb0b9]">
                        <span>conta {failure.marketplaceAccountId ?? "n/a"}</span>
                        <span>source {failure.source}</span>
                        <span>phase {failure.phase ?? "n/a"}</span>
                        <span>ocorrências {failure.attemptCount}</span>
                        <span>{failure.isSystemic ? "sistêmico" : "unitário"}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {operationalFailures ? (
          <PaginationBar
            page={operationalFailures.page}
            pageSize={operationalFailures.pageSize}
            total={operationalFailures.total}
            onPageChange={changeOperationalFailuresPage}
          />
        ) : null}
      </section>

      <section className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-white">Falhas recentes</h2>
            <p className="mt-1 text-sm text-[#8aa0ac]">
              Últimos jobs falhados com retry manual e stack expandível.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() =>
                void runFailedJobsAction("retry", selectedFailedJobKeys)
              }
              disabled={
                selectedFailedJobKeys.length === 0 ||
                failedJobsAction !== null
              }
              className="rounded-full bg-[#20445c] px-4 py-2 text-sm text-white hover:bg-[#2a5c7b] disabled:opacity-50"
            >
              {failedJobsAction === "retry" ? "Reenfileirando..." : "Retry"}
            </button>
            <button
              onClick={() =>
                void runFailedJobsAction("ignore", selectedFailedJobKeys)
              }
              disabled={
                selectedFailedJobKeys.length === 0 ||
                selectedIncludesAuditJob ||
                failedJobsAction !== null
              }
              title={
                selectedIncludesAuditJob
                  ? "Eventos de auditoria só podem receber retry"
                  : undefined
              }
              className="rounded-full border border-[#6b5b27] px-4 py-2 text-sm text-[#f2c572] hover:bg-[#2b2414] disabled:opacity-50"
            >
              {failedJobsAction === "ignore" ? "Ignorando..." : "Ignorar"}
            </button>
            <span className="rounded-full border border-[#31454f] px-3 py-1 text-sm text-[#a5b7c1]">
              {failedJobs?.total ?? 0} item(ns)
            </span>
          </div>
        </div>

        {pageFailedJobKeys.length > 0 ? (
          <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-[#2a383f] bg-[#0b1014] px-4 py-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-[#c5d4dc]">
              <input
                type="checkbox"
                checked={allPageFailedJobsSelected}
                onChange={(event) => {
                  if (event.target.checked) {
                    setSelectedFailedJobKeys((current) => [
                      ...new Set([...current, ...pageFailedJobKeys]),
                    ]);
                  } else {
                    setSelectedFailedJobKeys((current) =>
                      current.filter((key) => !pageFailedJobKeys.includes(key)),
                    );
                  }
                }}
                className="size-4 rounded border-[#556873] bg-[#0b1014]"
              />
              Selecionar todos
            </label>
            <span className="text-sm text-[#8aa0ac]">
              {selectedFailedJobKeys.length} selecionado(s)
            </span>
          </div>
        ) : null}

        <div className="space-y-3">
          {!failedJobs || failedJobs.jobs.length === 0 ? (
            <p className="rounded-2xl border border-[#22303a] bg-[#0b1014] px-4 py-5 text-sm text-[#7f95a2]">
              Nenhum job falhado recente.
            </p>
          ) : (
            failedJobs.jobs.map((job) => {
              const key = failedJobKey(job);
              const checked = selectedFailedJobKeys.includes(key);
              return (
                <div
                  key={key}
                  className="rounded-2xl border border-[#3a2623] bg-[#140d0d] p-4"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) =>
                        setSelectedFailedJobKeys((current) =>
                          event.target.checked
                            ? [...current, key]
                            : current.filter((entry) => entry !== key),
                        )
                      }
                      className="size-4 rounded border-[#556873] bg-[#0b1014]"
                    />
                    <span className="rounded-full bg-[#3d201c] px-3 py-1 text-sm text-[#ffb4a4]">
                      {job.queue}
                    </span>
                    {job.phase ? (
                      <span className="rounded-full bg-[#3d201c] px-3 py-1 text-sm text-[#ffb4a4]">
                        {job.phase}
                      </span>
                    ) : null}
                    <span className="text-sm text-[#b6948c]">
                      {formatDistanceToNow(new Date(job.timestamp), {
                        addSuffix: true,
                        locale: ptBR,
                      })}
                    </span>
                    <span className="text-sm text-[#b6948c]">
                      {job.attemptsMade} tentativa(s)
                    </span>
                    {job.stacktrace.length > 0 ? (
                      <button
                        onClick={() =>
                          setExpandedJob(expandedJob === key ? null : key)
                        }
                        className="rounded-full border border-[#5b403c] px-4 py-2 text-sm text-[#d2b3aa] hover:text-white"
                      >
                        {expandedJob === key ? "Ocultar stack" : "Ver stack"}
                      </button>
                    ) : null}
                    <button
                      onClick={() => void retry(job.queue, job.id)}
                      disabled={retrying === job.id || failedJobsAction !== null}
                      className="ml-auto rounded-full bg-[#20445c] px-4 py-2 text-sm text-white hover:bg-[#2a5c7b] disabled:opacity-50"
                    >
                      {retrying === job.id ? "Reenfileirando..." : "Retry"}
                    </button>
                  </div>
                  <p className="mt-3 text-sm text-[#ffb4a4]">{job.failedReason}</p>
                  <div className="mt-2 space-y-1 text-sm text-[#b6948c]">
                    <p>
                      source {job.source} · conta {job.marketplaceAccountId ?? "n/a"} ·
                      correlation {job.correlationKey}
                    </p>
                    {job.parentContext ? <p>{job.parentContext}</p> : null}
                  </div>
                  <pre className="mt-3 overflow-x-auto rounded-xl bg-black/30 p-3 text-xs text-[#8aa0ac]">
                    {JSON.stringify(job.data, null, 2)}
                  </pre>
                  {expandedJob === key && job.stacktrace.length > 0 ? (
                    <pre className="mt-3 max-h-72 overflow-auto rounded-xl bg-black/40 p-3 text-xs text-[#b8c6ce] whitespace-pre-wrap">
                      {job.stacktrace.join("\n")}
                    </pre>
                  ) : null}
                </div>
              );
            })
          )}
        </div>

        {failedJobs ? (
          <PaginationBar
            page={failedJobs.page}
            pageSize={failedJobs.pageSize}
            total={failedJobs.total}
            onPageChange={changeFailedJobsPage}
          />
        ) : null}
      </section>
    </div>
  );
}
