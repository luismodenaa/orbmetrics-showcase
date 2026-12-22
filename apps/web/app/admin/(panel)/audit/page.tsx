"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

type AuditEvent = {
  id: string;
  operationId: string;
  sequence: number;
  actorType: string;
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  outcome: string;
  reason: string | null;
  requestId: string | null;
  traceId: string | null;
  source: string;
  requestedChange: unknown;
  beforeState: unknown;
  afterState: unknown;
  metadata: unknown;
  integrityHash: string;
  integrityKeyId: string | null;
  integrityStatus: "valid" | "invalid" | "unverified";
  occurredAt: string;
  expiresAt: string;
};

type AuditData = {
  events: AuditEvent[];
  page: number;
  pageSize: number;
  total: number;
  outcomeSummary: Array<{ outcome: string; count: number }>;
};

type Filters = {
  actorUserId: string;
  action: string;
  targetType: string;
  targetId: string;
  outcome: string;
  from: string;
  to: string;
};

const PAGE_SIZE = 40;

export default function AdminAuditPage() {
  const [data, setData] = useState<AuditData | null>(null);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>({
    actorUserId: "",
    action: "",
    targetType: "",
    targetId: "",
    outcome: "",
    from: toDateTimeLocalValue(new Date(Date.now() - 7 * 24 * 60 * 60 * 1_000)),
    to: "",
  });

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
    const response = await fetch(`/api/admin/audit-events?${params.toString()}`);
    if (response.ok) {
      setData((await response.json()) as AuditData);
    }
  }, [filters, page]);

  useEffect(() => {
    const timeout = setTimeout(() => void fetchData(), 250);
    const interval = setInterval(() => void fetchData(), 20_000);
    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }, [fetchData]);

  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="space-y-8">
      <section>
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#d95f3f]">
          Governança
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">
          Auditoria administrativa
        </h1>
        <p className="mt-2 max-w-3xl text-base text-[#8aa0ac]">
          Registro append-only das mutações administrativas, incluindo tentativa,
          resultado, ator, alvo e hash de integridade do evento sanitizado.
        </p>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {data?.outcomeSummary.map((row) => (
          <div
            key={row.outcome}
            className="rounded-2xl border border-[#22303a] bg-[#0b1014] px-4 py-3"
          >
            <p className="text-xs uppercase tracking-wide text-[#667b88]">
              {row.outcome}
            </p>
            <p
              className={`mt-2 text-2xl font-semibold ${
                row.outcome === "failed"
                  ? "text-[#ff8f7a]"
                  : row.outcome === "succeeded"
                    ? "text-[#7ce0a6]"
                    : "text-white"
              }`}
            >
              {row.count}
            </p>
          </div>
        ))}
      </section>

      <section className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <TextFilter
            label="Ator"
            value={filters.actorUserId}
            placeholder="User ID do admin"
            onChange={(value) => updateFilter("actorUserId", value)}
          />
          <TextFilter
            label="Ação"
            value={filters.action}
            placeholder="post /admin/..."
            onChange={(value) => updateFilter("action", value)}
          />
          <TextFilter
            label="Tipo de alvo"
            value={filters.targetType}
            placeholder="queues, schedulers..."
            onChange={(value) => updateFilter("targetType", value)}
          />
          <TextFilter
            label="ID do alvo"
            value={filters.targetId}
            placeholder="ID, fila ou scheduler"
            onChange={(value) => updateFilter("targetId", value)}
          />
          <label className="flex flex-col gap-2 text-sm text-[#8aa0ac]">
            Resultado
            <select
              value={filters.outcome}
              onChange={(event) => updateFilter("outcome", event.target.value)}
              className="rounded-xl border border-[#31454f] bg-[#121a20] px-3 py-2.5 text-white outline-none focus:border-[#5684a0]"
            >
              <option value="">Todos</option>
              <option value="attempted">attempted</option>
              <option value="succeeded">succeeded</option>
              <option value="failed">failed</option>
            </select>
          </label>
          <TextFilter
            type="datetime-local"
            label="Desde"
            value={filters.from}
            placeholder=""
            onChange={(value) => updateFilter("from", value)}
          />
          <TextFilter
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
            <h2 className="text-xl font-semibold text-white">Trilha de ações</h2>
            <p className="mt-1 text-sm text-[#8aa0ac]">
              {data ? `${data.total} evento(s)` : "Carregando..."}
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
            <article
              key={event.id}
              className="rounded-2xl border border-[#22303a] bg-[#0b1014] p-4"
            >
              <div className="flex flex-wrap items-center gap-3">
                <OutcomePill outcome={event.outcome} />
                <IntegrityPill status={event.integrityStatus} />
                <span className="font-medium text-[#dce8ee]">{event.action}</span>
                <span className="rounded-full bg-[#16242c] px-3 py-1 text-xs text-[#9cb0bb]">
                  {event.targetType}
                </span>
                <span className="ml-auto text-sm text-[#8aa0ac]">
                  {formatDistanceToNow(new Date(event.occurredAt), {
                    addSuffix: true,
                    locale: ptBR,
                  })}
                </span>
              </div>
              <div className="mt-3 grid gap-1 text-sm text-[#8297a3] md:grid-cols-2">
                <p>ator {event.actorUserId ?? event.actorType}</p>
                <p>alvo {event.targetId ?? "n/a"}</p>
              </div>
              {event.reason ? (
                <p className="mt-3 text-sm text-[#ff9c89]">{event.reason}</p>
              ) : null}
              <button
                onClick={() =>
                  setExpanded(expanded === event.id ? null : event.id)
                }
                className="mt-3 text-sm text-[#86a9bc] hover:text-white"
              >
                {expanded === event.id ? "Ocultar evidência" : "Ver evidência"}
              </button>
              {expanded === event.id ? (
                <pre className="mt-3 max-h-80 overflow-auto rounded-xl bg-black/30 p-3 text-xs text-[#91a5b0]">
                  {JSON.stringify(
                    {
                      requestId: event.requestId,
                      traceId: event.traceId,
                      operationId: event.operationId,
                      sequence: event.sequence,
                      source: event.source,
                      requestedChange: event.requestedChange,
                      beforeState: event.beforeState,
                      afterState: event.afterState,
                      metadata: event.metadata,
                      integrityStatus: event.integrityStatus,
                      integrityKeyId: event.integrityKeyId,
                      integrityHash: event.integrityHash,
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

function toDateTimeLocalValue(value: Date): string {
  const offsetMs = value.getTimezoneOffset() * 60_000;
  return new Date(value.getTime() - offsetMs).toISOString().slice(0, 16);
}

function TextFilter({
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

function OutcomePill({ outcome }: { outcome: string }) {
  const className =
    outcome === "succeeded"
      ? "border-[#28563e] bg-[#10251b] text-[#7ce0a6]"
      : outcome === "failed"
        ? "border-[#63372f] bg-[#251512] text-[#ff9c89]"
        : "border-[#4b4630] bg-[#211e12] text-[#e7c976]";
  return (
    <span className={`rounded-full border px-3 py-1 text-xs ${className}`}>
      {outcome}
    </span>
  );
}

function IntegrityPill({
  status,
}: {
  status: AuditEvent["integrityStatus"];
}) {
  const label =
    status === "valid"
      ? "integridade válida"
      : status === "invalid"
        ? "integridade inválida"
        : "não verificável";
  const className =
    status === "valid"
      ? "border-[#28563e] bg-[#10251b] text-[#7ce0a6]"
      : status === "invalid"
        ? "border-[#63372f] bg-[#251512] text-[#ff9c89]"
        : "border-[#3b4b54] bg-[#172027] text-[#9cb0bb]";
  return (
    <span className={`rounded-full border px-3 py-1 text-xs ${className}`}>
      {label}
    </span>
  );
}
