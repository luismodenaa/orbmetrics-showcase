"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

interface SyncEvent {
  id: string;
  createdAt: string;
  marketplaceAccountId: string | null;
  marketplace: string | null;
  userId: string | null;
  userEmail: string | null;
  sellerName: string | null;
  source: string;
  queueName: string | null;
  eventType: string;
  phase: string | null;
  status: string;
  jobId: string | null;
  attempt: number | null;
  message: string | null;
  metadata: unknown;
}

interface SyncEventsData {
  events: SyncEvent[];
  page: number;
  pageSize: number;
  total: number;
  statusSummary: Array<{
    status: string;
    count: number;
  }>;
}

interface Filters {
  marketplaceAccountId: string;
  jobId: string;
  queueName: string;
  source: string;
  phase: string;
  eventType: string;
  status: string;
  from: string;
  to: string;
}

export default function AdminEventsPage() {
  const [data, setData] = useState<SyncEventsData | null>(null);
  const [filters, setFilters] = useState<Filters>({
    marketplaceAccountId: "",
    jobId: "",
    queueName: "",
    source: "",
    phase: "",
    eventType: "",
    status: "",
    from: toDateTimeLocalValue(new Date(Date.now() - 24 * 60 * 60 * 1_000)),
    to: "",
  });
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: "50",
    });
    if (filters.marketplaceAccountId) {
      params.set("marketplaceAccountId", filters.marketplaceAccountId);
    }
    if (filters.jobId) params.set("jobId", filters.jobId);
    if (filters.queueName) params.set("queueName", filters.queueName);
    if (filters.source) params.set("source", filters.source);
    if (filters.phase) params.set("phase", filters.phase);
    if (filters.eventType) params.set("eventType", filters.eventType);
    if (filters.status) params.set("status", filters.status);
    if (filters.from) params.set("from", new Date(filters.from).toISOString());
    if (filters.to) params.set("to", new Date(filters.to).toISOString());

    const response = await fetch(`/api/admin/events?${params.toString()}`);
    if (response.ok) {
      setData((await response.json()) as SyncEventsData);
    }
  }, [filters, page]);

  useEffect(() => {
    const timeout = setTimeout(() => void fetchData(), 250);
    const interval = setInterval(() => void fetchData(), 15_000);
    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }, [fetchData]);

  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / 50));

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-3xl font-semibold tracking-tight text-white">Eventos</h1>
        <p className="mt-2 max-w-3xl text-base text-[#8aa0ac]">
          Trilha operacional padronizada via SyncEvent para entender fases,
          checkpoints, retries, rate limits e conclusão de fluxos.
        </p>
      </section>

      <section className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
        <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {[
            {
              key: "marketplaceAccountId",
              label: "Conta",
              placeholder: "MarketplaceAccount ID",
            },
            { key: "jobId", label: "Job ID", placeholder: "ID exato" },
          ].map((filter) => (
            <label
              key={filter.key}
              className="flex flex-col gap-2 text-sm text-[#8aa0ac]"
            >
              {filter.label}
              <input
                value={filters[filter.key as keyof Filters]}
                placeholder={filter.placeholder}
                onChange={(event) =>
                  updateFilter(
                    filter.key as keyof Filters,
                    event.target.value,
                  )
                }
                className="rounded-xl border border-[#31454f] bg-[#121a20] px-3 py-2 text-white outline-none placeholder:text-[#536873] focus:border-[#5684a0]"
              />
            </label>
          ))}
          {[
            { key: "from", label: "Desde" },
            { key: "to", label: "Até" },
          ].map((filter) => (
            <label
              key={filter.key}
              className="flex flex-col gap-2 text-sm text-[#8aa0ac]"
            >
              {filter.label}
              <input
                type="datetime-local"
                value={filters[filter.key as keyof Filters]}
                onChange={(event) =>
                  updateFilter(
                    filter.key as keyof Filters,
                    event.target.value,
                  )
                }
                className="rounded-xl border border-[#31454f] bg-[#121a20] px-3 py-2 text-white outline-none focus:border-[#5684a0]"
              />
            </label>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          {[
            { key: "queueName", label: "Fila", placeholder: "Nome exato" },
            { key: "source", label: "Source", placeholder: "Ex.: ads_refresh" },
            { key: "phase", label: "Phase", placeholder: "Fase exata" },
            {
              key: "eventType",
              label: "Event type",
              placeholder: "Ex.: job_failed",
            },
            { key: "status", label: "Status", placeholder: "Ex.: failed" },
          ].map((filter) => (
            <label key={filter.key} className="flex flex-col gap-2 text-sm text-[#8aa0ac]">
              {filter.label}
              <input
                value={filters[filter.key as keyof Filters]}
                placeholder={filter.placeholder}
                onChange={(event) =>
                  updateFilter(
                    filter.key as keyof Filters,
                    event.target.value,
                  )
                }
                className="rounded-xl border border-[#31454f] bg-[#121a20] px-3 py-2 text-white outline-none focus:border-[#5684a0]"
              />
            </label>
          ))}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        {data?.statusSummary.map((row) => (
          <div
            key={row.status}
            className="rounded-2xl border border-[#22303a] bg-[#0b1014] px-4 py-3"
          >
            <p className="text-xs uppercase tracking-wide text-[#667b88]">{row.status}</p>
            <p className="mt-2 text-2xl font-semibold text-white">{row.count}</p>
          </div>
        ))}
      </section>

      <section className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold text-white">Timeline</h2>
            <p className="mt-1 text-sm text-[#8aa0ac]">
              {data ? `${data.total} evento(s) encontrados` : "Carregando..."}
            </p>
          </div>
          <div className="flex items-center gap-2 text-sm text-[#8aa0ac]">
            <button
              disabled={page <= 1}
              onClick={() => setPage((current) => current - 1)}
              className="rounded-full border border-[#30424d] px-3 py-1.5 disabled:opacity-40"
            >
              Anterior
            </button>
            <span>
              {page} / {pageCount}
            </span>
            <button
              disabled={page >= pageCount}
              onClick={() => setPage((current) => current + 1)}
              className="rounded-full border border-[#30424d] px-3 py-1.5 disabled:opacity-40"
            >
              Próxima
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {data?.events.map((event) => (
            <div
              key={event.id}
              className="rounded-2xl border border-[#22303a] bg-[#0b1014] p-4"
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-full bg-[#16242c] px-3 py-1 text-xs text-[#9cb0bb]">
                  {event.status}
                </span>
                <span className="rounded-full bg-[#16242c] px-3 py-1 text-xs text-[#9cb0bb]">
                  {event.eventType}
                </span>
                {event.phase ? (
                  <span className="rounded-full bg-[#16242c] px-3 py-1 text-xs text-[#9cb0bb]">
                    {event.phase}
                  </span>
                ) : null}
                <span className="text-sm text-[#8aa0ac]">
                  {formatDistanceToNow(new Date(event.createdAt), {
                    addSuffix: true,
                    locale: ptBR,
                  })}
                </span>
                <span className="text-sm text-[#8aa0ac]">{event.source}</span>
                {event.queueName ? (
                  <span className="text-sm text-[#8aa0ac]">{event.queueName}</span>
                ) : null}
                <button
                  onClick={() => setExpanded(expanded === event.id ? null : event.id)}
                  className="ml-auto rounded-full border border-[#30424d] px-4 py-2 text-sm text-[#a5b7c1] hover:text-white"
                >
                  {expanded === event.id ? "Ocultar metadata" : "Ver metadata"}
                </button>
              </div>
              <div className="mt-3 space-y-1 text-sm text-[#8aa0ac]">
                <p>
                  conta {event.marketplaceAccountId ?? "n/a"} · usuário{" "}
                  {event.userEmail ?? event.userId ?? "n/a"} · seller{" "}
                  {event.sellerName ?? "n/a"}
                </p>
                {event.message ? <p className="text-[#c7d4db]">{event.message}</p> : null}
              </div>
              {expanded === event.id ? (
                <pre className="mt-3 overflow-x-auto rounded-xl bg-black/30 p-3 text-xs text-[#8aa0ac]">
                  {JSON.stringify(
                    {
                      marketplace: event.marketplace,
                      jobId: event.jobId,
                      attempt: event.attempt,
                      metadata: event.metadata,
                    },
                    null,
                    2,
                  )}
                </pre>
              ) : null}
            </div>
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

function toDateTimeLocalValue(value: Date): string {
  const offsetMs = value.getTimezoneOffset() * 60_000;
  return new Date(value.getTime() - offsetMs).toISOString().slice(0, 16);
}
