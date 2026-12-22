"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const filters = {
  incidents: "Incidentes",
  all: "Todos os eventos",
  received: "Recebidos",
  processing: "Em processamento",
  failed: "Aguardando retentativa",
  manual_review: "Revisão manual",
  processed: "Processados",
};

const statuses: Record<string, string> = {
  received: "Recebido",
  processing: "Em processamento",
  failed: "Aguardando retentativa",
  manual_review: "Revisão manual",
  processed: "Processado",
};

type Event = {
  id: string;
  eventType: string | null;
  orderId: string | null;
  subscriptionId: string | null;
  status: string;
  stalled: boolean;
  attempts: number;
  nextAttemptAt: string | null;
  receivedAt: string;
  updatedAt: string;
  processedAt: string | null;
  diagnosis: string | null;
};

type Result = { page: number; hasNextPage: boolean; events: Event[] };
const dateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

export function CaktoWebhookHistory() {
  const [reference, setReference] = useState("");
  const [query, setQuery] = useState({ status: "incidents", reference: "", page: 1 });
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError(false);
    const params = new URLSearchParams({ status: query.status, page: String(query.page) });
    if (query.reference) params.set("reference", query.reference);

    async function load() {
      try {
        const response = await fetch(`/api/admin/billing/cakto/webhooks?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data: Result = await response.json();
        if (!controller.signal.aborted) setResult(data);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }

    void load();
    return () => controller.abort();
  }, [query]);

  return (
    <div className="space-y-5 text-foreground">
      <form
        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery({ ...query, reference: reference.trim(), page: 1 });
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="cakto-reference">ID do evento, pedido ou assinatura</Label>
          <Input
            id="cakto-reference"
            value={reference}
            maxLength={128}
            pattern={"[A-Za-z0-9_\\-]+"}
            onChange={(event) => setReference(event.target.value)}
            className="h-11"
          />
        </div>
        <Button type="submit" variant="outline" className="h-11 self-end">Buscar</Button>
      </form>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <Label htmlFor="cakto-status">Status</Label>
          <select
            id="cakto-status"
            value={query.status}
            onChange={(event) => setQuery({ ...query, status: event.target.value, page: 1 })}
            className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            {Object.entries(filters).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-11"
          disabled={!result && !error}
          onClick={() => setQuery({ ...query })}
        >
          <RefreshCw aria-hidden="true" />
          Atualizar eventos
        </Button>
      </div>

      {error && <p role="alert" className="text-sm text-destructive">Falha ao carregar os eventos. Tente atualizar.</p>}
      {!result && !error && <p role="status" className="text-sm text-muted-foreground">Carregando eventos…</p>}
      {result?.events.length === 0 && <p role="status" className="text-sm text-muted-foreground">Nenhum evento encontrado para esses filtros.</p>}

      <ul className="divide-y divide-border">
        {result?.events.map((event) => (
          <li key={event.id} className="space-y-2 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 break-words text-sm font-medium">{event.eventType ?? "Evento Cakto"}</p>
              <Badge variant={event.diagnosis || event.stalled ? "destructive" : "outline"}>
                {event.stalled ? "Processamento atrasado" : statuses[event.status] ?? "Status desconhecido"}
              </Badge>
            </div>
            <p className="text-sm tabular-nums text-muted-foreground">
              Recebido em {dateTime.format(new Date(event.receivedAt))} · {event.attempts} tentativa(s)
            </p>
            {event.diagnosis && <p className="text-sm text-destructive">{event.diagnosis}</p>}
            {event.nextAttemptAt && <p className="text-sm tabular-nums text-muted-foreground">Próxima tentativa em {dateTime.format(new Date(event.nextAttemptAt))}</p>}
            <details className="text-sm text-muted-foreground">
              <summary className="flex min-h-11 cursor-pointer items-center underline decoration-border underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">Referências do evento</summary>
              <dl className="grid gap-1 pb-2 [overflow-wrap:anywhere]">
                <div><dt className="inline">Evento </dt><dd className="inline font-mono">{event.id}</dd></div>
                {event.orderId && <div><dt className="inline">Pedido </dt><dd className="inline font-mono">{event.orderId}</dd></div>}
                {event.subscriptionId && <div><dt className="inline">Assinatura </dt><dd className="inline font-mono">{event.subscriptionId}</dd></div>}
                <div><dt className="inline">Atualizado em </dt><dd className="inline tabular-nums">{dateTime.format(new Date(event.updatedAt))}</dd></div>
                {event.processedAt && <div><dt className="inline">Processado em </dt><dd className="inline tabular-nums">{dateTime.format(new Date(event.processedAt))}</dd></div>}
              </dl>
            </details>
          </li>
        ))}
      </ul>

      {result && (result.page > 1 || result.hasNextPage) && (
        <nav aria-label="Paginação de eventos" className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="outline" className="h-11" disabled={result.page === 1} onClick={() => setQuery({ ...query, page: result.page - 1 })}>Anterior</Button>
          <span className="text-sm tabular-nums text-muted-foreground">Página {result.page}</span>
          <Button type="button" variant="outline" className="h-11" disabled={!result.hasNextPage} onClick={() => setQuery({ ...query, page: result.page + 1 })}>Próxima</Button>
        </nav>
      )}
    </div>
  );
}
