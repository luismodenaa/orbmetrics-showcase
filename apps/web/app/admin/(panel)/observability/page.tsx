"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

type WorkerHeartbeat = {
  instanceId: string;
  serviceName: string;
  status: "healthy" | "stale" | "stopped";
  reportedStatus: string;
  serviceVersion: string | null;
  hostname: string;
  processId: number;
  startedAt: string;
  lastHeartbeatAt: string;
  stoppedAt: string | null;
  metadata: unknown;
};

type JobExecution = {
  id: string;
  queueName: string;
  jobId: string;
  jobName: string;
  attempt: number;
  status: string;
  marketplaceAccountId: string | null;
  marketplace: string | null;
  source: string | null;
  phase: string | null;
  workerInstanceId: string | null;
  serviceVersion: string | null;
  traceId: string | null;
  errorType: string | null;
  errorMessage: string | null;
  errorStack: string | null;
  metadata: unknown;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
};

type JobExecutionData = {
  executions: JobExecution[];
  page: number;
  pageSize: number;
  total: number;
  statusSummary: Array<{ status: string; count: number }>;
};

type Filters = {
  queueName: string;
  jobId: string;
  marketplaceAccountId: string;
  status: string;
  from: string;
  to: string;
};

const PAGE_SIZE = 30;

export default function AdminObservabilityPage() {
  const [heartbeats, setHeartbeats] = useState<WorkerHeartbeat[]>([]);
  const [data, setData] = useState<JobExecutionData | null>(null);
  const [filters, setFilters] = useState<Filters>({
    queueName: "",
    jobId: "",
    marketplaceAccountId: "",
    status: "",
    from: toDateTimeLocalValue(new Date(Date.now() - 24 * 60 * 60 * 1_000)),
    to: "",
  });
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    for (const [key, value] of Object.entries(filters)) {
      if (!value.trim()) continue;
      params.set(
        key,
        key === "from" || key === "to"
          ? new Date(value).toISOString()
          : value.trim(),
      );
    }

    try {
      const [executionsResponse, heartbeatResponse] = await Promise.all([
        fetch(`/api/admin/job-executions?${params.toString()}`),
        fetch("/api/admin/worker-heartbeats"),
      ]);
      if (!executionsResponse.ok || !heartbeatResponse.ok) {
        throw new Error("Não foi possível carregar a observabilidade");
      }
      setData((await executionsResponse.json()) as JobExecutionData);
      setHeartbeats((await heartbeatResponse.json()) as WorkerHeartbeat[]);
      setError(null);
    } catch (fetchError) {
      setError(
        fetchError instanceof Error ? fetchError.message : "Falha ao carregar",
      );
    }
  }, [filters, page]);

  useEffect(() => {
    const timeout = setTimeout(() => void fetchData(), 250);
    const interval = setInterval(() => void fetchData(), 10_000);
    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }, [fetchData]);

  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const healthyWorkers = heartbeats.filter(
    (heartbeat) => heartbeat.status === "healthy",
  ).length;

  return (
    <div className="space-y-8">
      <section>
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#d95f3f]">
          Runtime
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">
          Execuções e workers
        </h1>
        <p className="mt-2 max-w-3xl text-base text-[#8aa0ac]">
          Histórico persistente de cada tentativa do BullMQ, com duração,
          contexto de execução, falhas e sinal de vida das instâncias.
        </p>
      </section>

      {error ? (
        <div className="rounded-2xl border border-[#68382f] bg-[#241511] px-4 py-3 text-sm text-[#ff9c89]">
          {error}
        </div>
      ) : null}

      <section className="grid gap-4 md:grid-cols-3">
        <Metric
          label="Workers saudáveis"
          value={healthyWorkers}
          tone={healthyWorkers > 0 ? "success" : "danger"}
        />
        {(data?.statusSummary ?? []).map((row) => (
          <Metric
            key={row.status}
            label={row.status}
            value={row.count}
            tone={toneForStatus(row.status)}
          />
        ))}
      </section>

      <section className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
        <div className="mb-5">
          <h2 className="text-xl font-semibold text-white">Instâncias</h2>
          <p className="mt-1 text-sm text-[#8aa0ac]">
            Heartbeat persistido; stale indica ausência além da janela operacional.
          </p>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {heartbeats.length === 0 ? (
            <p className="text-sm text-[#758b97]">Nenhum heartbeat registrado.</p>
          ) : (
            heartbeats.map((heartbeat) => (
              <div
                key={heartbeat.instanceId}
                className="rounded-2xl border border-[#22303a] bg-[#0b1014] p-4"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <StatusPill status={heartbeat.status} />
                  <span className="font-medium text-[#dce8ee]">
                    {heartbeat.instanceId}
                  </span>
                  {heartbeat.serviceVersion ? (
                    <span className="text-xs text-[#758b97]">
                      release {heartbeat.serviceVersion}
                    </span>
                  ) : null}
                </div>
                <p className="mt-3 text-sm text-[#8aa0ac]">
                  PID {heartbeat.processId} · iniciado{" "}
                  {relativeTime(heartbeat.startedAt)} · sinal{" "}
                  {relativeTime(heartbeat.lastHeartbeatAt)}
                </p>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <FilterInput
            label="Fila"
            value={filters.queueName}
            placeholder="sync.orders.recent"
            onChange={(value) => updateFilter("queueName", value)}
          />
          <FilterInput
            label="Job ID"
            value={filters.jobId}
            placeholder="ID exato"
            onChange={(value) => updateFilter("jobId", value)}
          />
          <FilterInput
            label="Conta"
            value={filters.marketplaceAccountId}
            placeholder="MarketplaceAccount ID"
            onChange={(value) => updateFilter("marketplaceAccountId", value)}
          />
          <label className="flex flex-col gap-2 text-sm text-[#8aa0ac]">
            Status
            <select
              value={filters.status}
              onChange={(event) => updateFilter("status", event.target.value)}
              className="rounded-xl border border-[#31454f] bg-[#121a20] px-3 py-2.5 text-white outline-none focus:border-[#5684a0]"
            >
              <option value="">Todos</option>
              <option value="running">running</option>
              <option value="completed">completed</option>
              <option value="failed">failed</option>
              <option value="stalled">stalled</option>
            </select>
          </label>
          <FilterInput
            type="datetime-local"
            label="Desde"
            value={filters.from}
            placeholder=""
            onChange={(value) => updateFilter("from", value)}
          />
          <FilterInput
            type="datetime-local"
            label="Até"
            value={filters.to}
            placeholder=""
            onChange={(value) => updateFilter("to", value)}
          />
        </div>
      </section>

      <section className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-white">Tentativas de jobs</h2>
            <p className="mt-1 text-sm text-[#8aa0ac]">
              {data ? `${data.total} tentativa(s)` : "Carregando..."}
            </p>
          </div>
          <Pagination
            page={page}
            pageCount={pageCount}
            onChange={setPage}
          />
        </div>

        <div className="space-y-3">
          {data?.executions.map((execution) => (
            <article
              key={execution.id}
              className="rounded-2xl border border-[#22303a] bg-[#0b1014] p-4"
            >
              <div className="flex flex-wrap items-center gap-3">
                <StatusPill status={execution.status} />
                <span className="font-medium text-[#dce8ee]">
                  {execution.queueName}
                </span>
                <span className="text-sm text-[#8aa0ac]">{execution.jobName}</span>
                <span className="text-xs text-[#667b88]">
                  tentativa {execution.attempt}
                </span>
                <span className="ml-auto text-sm text-[#8aa0ac]">
                  {formatDuration(execution.durationMs)}
                </span>
              </div>
              <div className="mt-3 grid gap-1 text-sm text-[#8297a3] md:grid-cols-2">
                <p>job {execution.jobId}</p>
                <p>conta {execution.marketplaceAccountId ?? "n/a"}</p>
                <p>início {relativeTime(execution.startedAt)}</p>
                <p>worker {execution.workerInstanceId ?? "n/a"}</p>
              </div>
              {execution.errorMessage ? (
                <p className="mt-3 rounded-xl border border-[#4e2d28] bg-[#201310] px-3 py-2 text-sm text-[#ff9c89]">
                  {execution.errorType ? `${execution.errorType}: ` : ""}
                  {execution.errorMessage}
                </p>
              ) : null}
              <button
                onClick={() =>
                  setExpanded(expanded === execution.id ? null : execution.id)
                }
                className="mt-3 text-sm text-[#86a9bc] hover:text-white"
              >
                {expanded === execution.id ? "Ocultar detalhes" : "Ver detalhes"}
              </button>
              {expanded === execution.id ? (
                <pre className="mt-3 max-h-80 overflow-auto rounded-xl bg-black/30 p-3 text-xs text-[#91a5b0]">
                  {JSON.stringify(
                    {
                      phase: execution.phase,
                      source: execution.source,
                      marketplace: execution.marketplace,
                      serviceVersion: execution.serviceVersion,
                      traceId: execution.traceId,
                      metadata: execution.metadata,
                      errorStack: execution.errorStack,
                    },
                    null,
                    2,
                  )}
                </pre>
              ) : null}
            </article>
          ))}
        </div>
      </section>
    </div>
  );

  function updateFilter(key: keyof Filters, value: string) {
    setPage(1);
    setFilters((current) => ({ ...current, [key]: value }));
  }
}

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone: "success" | "warning" | "danger" | "default";
}) {
  const toneClass =
    tone === "success"
      ? "text-[#7ce0a6]"
      : tone === "warning"
        ? "text-[#f2c572]"
        : tone === "danger"
          ? "text-[#ff8f7a]"
          : "text-white";
  return (
    <div className="rounded-2xl border border-[#22303a] bg-[#0b1014] px-4 py-3">
      <p className="text-xs uppercase tracking-wide text-[#667b88]">{label}</p>
      <p className={`mt-2 text-2xl font-semibold ${toneClass}`}>{value}</p>
    </div>
  );
}

function FilterInput({
  label,
  value,
  placeholder,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  type?: "text" | "datetime-local";
}) {
  return (
    <label className="flex flex-col gap-2 text-sm text-[#8aa0ac]">
      {label}
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="rounded-xl border border-[#31454f] bg-[#121a20] px-3 py-2.5 text-white outline-none placeholder:text-[#536873] focus:border-[#5684a0]"
      />
    </label>
  );
}

function toDateTimeLocalValue(value: Date): string {
  const offsetMs = value.getTimezoneOffset() * 60_000;
  return new Date(value.getTime() - offsetMs).toISOString().slice(0, 16);
}

function StatusPill({ status }: { status: string }) {
  const className =
    toneForStatus(status) === "success"
      ? "border-[#28563e] bg-[#10251b] text-[#7ce0a6]"
      : toneForStatus(status) === "danger"
        ? "border-[#63372f] bg-[#251512] text-[#ff9c89]"
        : toneForStatus(status) === "warning"
          ? "border-[#5a4928] bg-[#231d10] text-[#f2c572]"
          : "border-[#30424d] bg-[#16242c] text-[#a9bac3]";
  return (
    <span className={`rounded-full border px-3 py-1 text-xs ${className}`}>
      {status}
    </span>
  );
}

function Pagination({
  page,
  pageCount,
  onChange,
}: {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
}) {
  return (
    <div className="flex items-center gap-2 text-sm text-[#8aa0ac]">
      <button
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        className="rounded-full border border-[#30424d] px-3 py-1.5 disabled:opacity-40"
      >
        Anterior
      </button>
      <span>
        {page} / {pageCount}
      </span>
      <button
        disabled={page >= pageCount}
        onClick={() => onChange(page + 1)}
        className="rounded-full border border-[#30424d] px-3 py-1.5 disabled:opacity-40"
      >
        Próxima
      </button>
    </div>
  );
}

function toneForStatus(
  status: string,
): "success" | "warning" | "danger" | "default" {
  const normalized = status.toLowerCase();
  if (normalized === "healthy" || normalized === "completed") return "success";
  if (normalized === "failed" || normalized === "stale") return "danger";
  if (normalized === "running" || normalized === "stalled") return "warning";
  return "default";
}

function relativeTime(value: string): string {
  return formatDistanceToNow(new Date(value), { addSuffix: true, locale: ptBR });
}

function formatDuration(value: number | null): string {
  if (value == null) return "em andamento";
  if (value < 1_000) return `${value} ms`;
  if (value < 60_000) return `${(value / 1_000).toFixed(1)} s`;
  return `${(value / 60_000).toFixed(1)} min`;
}
