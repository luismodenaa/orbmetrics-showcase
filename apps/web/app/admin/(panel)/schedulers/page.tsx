"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

interface SchedulerExecution {
  id: string;
  schedulerName: string;
  status: string;
  jobId: string | null;
  attempt: number | null;
  jobsEnqueued: number;
  message: string | null;
  workerInstanceId: string | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  metadata: unknown;
}

interface SchedulerStatus {
  schedulerName: string;
  schedulerIds: string[];
  patterns: string[];
  enabled: boolean;
  description: string;
  owner: string;
  criticality: string;
  expectedIntervalSeconds: number;
  healthGraceSeconds: number;
  executionMode: "bullmq" | "cron";
  nextRunAt: string | null;
  isRunning: boolean;
  healthStatus: "healthy" | "degraded" | "critical" | "unknown";
  lateByMs: number | null;
  last24h: {
    total: number;
    completed: number;
    skipped: number;
    failed: number;
    running: number;
    jobsEnqueued: number;
  };
  latestExecution: SchedulerExecution | null;
}

interface SchedulerConfig {
  schedulerName: string;
  patterns: string[];
  enabled: boolean;
  updatedAt: string;
}

interface SchedulerData {
  queue: {
    active: number;
    waiting: number;
    delayed: number;
    failed: number;
    completed: number;
  };
  schedulers: SchedulerStatus[];
  recentExecutions: SchedulerExecution[];
}

type SchedulerMode = "specific_times" | "every_hours";

interface SchedulerFormState {
  mode: SchedulerMode;
  weekdays: WeekdayValue[];
  timesText: string;
  everyHours: string;
  minute: string;
}

const WEEKDAYS = [
  { value: 1, label: "Seg" },
  { value: 2, label: "Ter" },
  { value: 3, label: "Qua" },
  { value: 4, label: "Qui" },
  { value: 5, label: "Sex" },
  { value: 6, label: "Sáb" },
  { value: 0, label: "Dom" },
] as const;

type WeekdayValue = (typeof WEEKDAYS)[number]["value"];

const ALL_WEEKDAYS = WEEKDAYS.map((day) => day.value) as WeekdayValue[];

function SchedulerMetric({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: number | string;
  tone?: "default" | "success" | "warning" | "danger";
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

function formatFuture(value: string | null): string {
  if (!value) return "sem agenda";
  return formatDistanceToNow(new Date(value), { addSuffix: true, locale: ptBR });
}

function formatExpectedInterval(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3_600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86_400) return `${Math.round(seconds / 3_600)}h`;
  return `${Math.round(seconds / 86_400)}d`;
}

function parseWeekdayField(field: string): WeekdayValue[] {
  if (field === "*") return [...ALL_WEEKDAYS];

  const values = new Set<WeekdayValue>();
  for (const part of field.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.includes("-")) {
      const [startRaw, endRaw] = trimmed.split("-");
      const start = Number.parseInt(startRaw, 10);
      const end = Number.parseInt(endRaw, 10);
      if (Number.isNaN(start) || Number.isNaN(end)) continue;
      for (let current = start; current <= end; current++) {
        if (current >= 0 && current <= 6) {
          values.add(current as WeekdayValue);
        }
      }
      continue;
    }
    const value = Number.parseInt(trimmed, 10);
    if (!Number.isNaN(value) && value >= 0 && value <= 6) {
      values.add(value as WeekdayValue);
    }
  }

  return [...values].sort((a, b) => {
    const normalizedA = a === 0 ? 7 : a;
    const normalizedB = b === 0 ? 7 : b;
    return normalizedA - normalizedB;
  });
}

function buildWeekdayField(weekdays: WeekdayValue[]): string {
  if (weekdays.length === 0 || weekdays.length === 7) return "*";

  const sorted = [...new Set(weekdays)].sort((a, b) => {
    const normalizedA = a === 0 ? 7 : a;
    const normalizedB = b === 0 ? 7 : b;
    return normalizedA - normalizedB;
  });

  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i <= sorted.length; i++) {
    const current = sorted[i];
    const prevNormalized = prev === 0 ? 7 : prev;
    const currentNormalized = current === 0 ? 7 : current;

    if (current !== undefined && currentNormalized === prevNormalized + 1) {
      prev = current;
      continue;
    }

    if (start === prev) {
      ranges.push(String(start));
    } else {
      ranges.push(`${start}-${prev}`);
    }

    start = current;
    prev = current;
  }

  return ranges.join(",");
}

function normalizeTimesText(value: string): string {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

function parseScheduleForm(patterns: string[]): SchedulerFormState {
  if (patterns.length === 1) {
    const [minute, hour, dayOfMonth, month, dayOfWeek] = patterns[0].trim().split(/\s+/);
    if (
      dayOfMonth === "*" &&
      month === "*" &&
      /^\d+$/.test(minute) &&
      (hour === "*" || /^\*\/\d+$/.test(hour))
    ) {
      return {
        mode: "every_hours",
        weekdays: parseWeekdayField(dayOfWeek ?? "*"),
        timesText: "",
        everyHours: hour === "*" ? "1" : hour.replace("*/", ""),
        minute,
      };
    }
  }

  const times: string[] = [];
  let weekdays = [...ALL_WEEKDAYS];

  for (const pattern of patterns) {
    const [minute, hour, dayOfMonth, month, dayOfWeek] = pattern.trim().split(/\s+/);
    if (
      dayOfMonth === "*" &&
      month === "*" &&
      /^\d+$/.test(minute) &&
      /^\d+$/.test(hour)
    ) {
      times.push(`${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`);
      weekdays = parseWeekdayField(dayOfWeek ?? "*");
    }
  }

  return {
    mode: "specific_times",
    weekdays,
    timesText: times.join("\n"),
    everyHours: "1",
    minute: "0",
  };
}

function buildPatternsFromForm(form: SchedulerFormState): string[] {
  const weekdayField = buildWeekdayField(form.weekdays);

  if (form.mode === "every_hours") {
    const minute = Number.parseInt(form.minute, 10);
    const everyHours = Number.parseInt(form.everyHours, 10);
    if (Number.isNaN(minute) || minute < 0 || minute > 59) return [];
    if (Number.isNaN(everyHours) || everyHours < 1 || everyHours > 23) return [];

    const hourField = everyHours === 1 ? "*" : `*/${everyHours}`;
    return [`${minute} ${hourField} * * ${weekdayField}`];
  }

  const lines = normalizeTimesText(form.timesText)
    .split("\n")
    .filter(Boolean);

  const patterns = lines
    .map((line) => {
      const match = line.match(/^(\d{1,2}):(\d{2})$/);
      if (!match) return null;
      const hour = Number.parseInt(match[1], 10);
      const minute = Number.parseInt(match[2], 10);
      if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
      return `${minute} ${hour} * * ${weekdayField}`;
    })
    .filter((pattern): pattern is string => pattern !== null);

  return [...new Set(patterns)];
}

function describePatterns(patterns: string[]): string {
  const form = parseScheduleForm(patterns);
  const weekdayLabels =
    form.weekdays.length === 7
      ? "todos os dias"
      : WEEKDAYS.filter((day) => form.weekdays.includes(day.value))
          .map((day) => day.label)
          .join(", ");

  if (form.mode === "every_hours") {
    return `a cada ${form.everyHours}h, minuto ${form.minute.padStart(2, "0")} · ${weekdayLabels}`;
  }

  const times = normalizeTimesText(form.timesText).replaceAll("\n", " · ");
  return times ? `${times} · ${weekdayLabels}` : "desabilitado";
}

export default function AdminSchedulersPage() {
  const [data, setData] = useState<SchedulerData | null>(null);
  const [configs, setConfigs] = useState<SchedulerConfig[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [runningScheduler, setRunningScheduler] = useState<string | null>(null);
  const [updatingScheduler, setUpdatingScheduler] = useState<string | null>(null);
  const [manualRunFeedback, setManualRunFeedback] = useState<{
    schedulerName: string;
    status: "success" | "error";
    message: string;
  } | null>(null);
  const [form, setForm] = useState<SchedulerFormState>({
    mode: "specific_times",
    weekdays: [...ALL_WEEKDAYS],
    timesText: "",
    everyHours: "1",
    minute: "0",
  });
  const [saving, setSaving] = useState(false);

  const fetchData = useCallback(async () => {
    const [schedulerRes, configRes] = await Promise.all([
      fetch("/api/admin/schedulers"),
      fetch("/api/admin/schedulers/config"),
    ]);
    if (schedulerRes.ok) {
      setData((await schedulerRes.json()) as SchedulerData);
    }
    if (configRes.ok) {
      setConfigs((await configRes.json()) as SchedulerConfig[]);
    }
  }, []);

  useEffect(() => {
    void fetchData();
    const interval = setInterval(() => void fetchData(), 15_000);
    return () => clearInterval(interval);
  }, [fetchData]);

  if (!data) {
    return <p className="text-base text-[#8aa0ac]">Carregando schedulers...</p>;
  }

  const degraded = data.schedulers.filter(
    (scheduler) =>
      scheduler.healthStatus === "degraded" ||
      scheduler.healthStatus === "critical",
  );

  function openEdit(schedulerName: string) {
    const config = configs.find((entry) => entry.schedulerName === schedulerName);
    const patterns = config?.patterns ?? [];
    setForm(parseScheduleForm(patterns));
    setEditing(schedulerName);
  }

  function describeSchedulerAgenda(scheduler: SchedulerStatus): string {
    const config = configs.find(
      (entry) => entry.schedulerName === scheduler.schedulerName,
    );
    const configuredPatterns = config?.patterns ?? [];

    if (!scheduler.enabled) {
      return configuredPatterns.length > 0
        ? `pausado · ${describePatterns(configuredPatterns)}`
        : "pausado sem agenda";
    }

    if (scheduler.patterns.length > 0) {
      return describePatterns(scheduler.patterns);
    }

    if (configuredPatterns.length > 0) {
      return describePatterns(configuredPatterns);
    }

    return "desabilitado";
  }

  function hasConfiguredAgenda(scheduler: SchedulerStatus): boolean {
    const config = configs.find(
      (entry) => entry.schedulerName === scheduler.schedulerName,
    );
    return (config?.patterns ?? scheduler.patterns).length > 0;
  }

  async function saveSchedulerConfig(schedulerName: string) {
    setSaving(true);
    try {
      const patterns = buildPatternsFromForm(form);
      const response = await fetch(
        `/api/admin/schedulers/${encodeURIComponent(schedulerName)}/config`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ patterns }),
        },
      );
      if (response.ok) {
        setEditing(null);
        await fetchData();
      }
    } finally {
      setSaving(false);
    }
  }

  async function runSchedulerNow(schedulerName: string) {
    const isSalesDigest = schedulerName === "scheduler.sales-digest.dispatch";
    const confirmed = window.confirm(
      isSalesDigest
        ? "Executar o envio de resumos por e-mail agora? Serão enfileirados os slots ativos (manhã e/ou noite) de cada usuário elegível, ignorando horário e dedupe do dia — útil para testes."
        : `Executar ${schedulerName} agora? Isso pode enfileirar jobs para todas as contas elegíveis.`,
    );
    if (!confirmed) return;

    setRunningScheduler(schedulerName);
    setManualRunFeedback(null);
    try {
      const response = await fetch(
        `/api/admin/schedulers/${encodeURIComponent(schedulerName)}/run`,
        { method: "POST" },
      );

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | { message?: string; error?: string }
          | null;
        setManualRunFeedback({
          schedulerName,
          status: "error",
          message:
            payload?.message ??
            payload?.error ??
            "Não foi possível enfileirar execução manual.",
        });
        return;
      }

      const payload = (await response.json()) as { jobId: string };
      setManualRunFeedback({
        schedulerName,
        status: "success",
        message: `Execução manual enfileirada: ${payload.jobId}`,
      });
      await fetchData();
    } finally {
      setRunningScheduler(null);
    }
  }

  async function setSchedulerEnabled(scheduler: SchedulerStatus, enabled: boolean) {
    if (!enabled) {
      const confirmed = window.confirm(
        `Pausar ${scheduler.schedulerName}? Isso impede novas execuções agendadas, mas não remove jobs já enfileirados.`,
      );
      if (!confirmed) return;
    }

    setUpdatingScheduler(scheduler.schedulerName);
    setManualRunFeedback(null);
    try {
      const response = await fetch(
        `/api/admin/schedulers/${encodeURIComponent(scheduler.schedulerName)}/${enabled ? "resume" : "pause"}`,
        { method: "POST" },
      );

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | { message?: string; error?: string }
          | null;
        setManualRunFeedback({
          schedulerName: scheduler.schedulerName,
          status: "error",
          message:
            payload?.message ??
            payload?.error ??
            "Não foi possível atualizar o scheduler.",
        });
        return;
      }

      setManualRunFeedback({
        schedulerName: scheduler.schedulerName,
        status: "success",
        message: enabled ? "Scheduler retomado." : "Scheduler pausado.",
      });
      await fetchData();
    } finally {
      setUpdatingScheduler(null);
    }
  }

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-3xl font-semibold tracking-tight text-white">Schedulers</h1>
        <p className="mt-2 max-w-3xl text-base text-[#8aa0ac]">
          Monitoramento dos repeatables BullMQ, últimas execuções, sinais de
          atraso e falhas para detectar schedulers silenciosos rapidamente.
        </p>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <SchedulerMetric label="Schedulers" value={data.schedulers.length} />
        <SchedulerMetric
          label="Degradados"
          value={degraded.length}
          tone={degraded.length > 0 ? "warning" : "success"}
        />
        <SchedulerMetric label="Fila ativa" value={data.queue.active} />
        <SchedulerMetric label="Waiting" value={data.queue.waiting} />
        <SchedulerMetric
          label="Falhas"
          value={data.queue.failed}
          tone={data.queue.failed > 0 ? "danger" : "success"}
        />
      </section>

      <section className="space-y-4">
        {data.schedulers.map((scheduler) => (
          <div
            key={scheduler.schedulerName}
            className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-4xl">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-xl font-semibold text-white">
                    {scheduler.schedulerName}
                  </h2>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      scheduler.healthStatus === "critical"
                        ? "bg-[#4b1f1f] text-[#ff9e92]"
                        : scheduler.healthStatus === "degraded"
                          ? "bg-[#483618] text-[#ffd38b]"
                          : scheduler.healthStatus === "healthy"
                            ? "bg-[#183726] text-[#8fe0ae]"
                            : "bg-[#2a3137] text-[#b4c2ca]"
                    }`}
                  >
                    {scheduler.healthStatus}
                  </span>
                  <span className="rounded-full bg-[#16242c] px-3 py-1 text-xs text-[#9cb0bb]">
                    {scheduler.owner}
                  </span>
                  <span className="rounded-full bg-[#16242c] px-3 py-1 text-xs text-[#9cb0bb]">
                    {scheduler.criticality}
                  </span>
                  {(() => {
                    const hasAgenda = hasConfiguredAgenda(scheduler);
                    return (
                      <span
                        className={`rounded-full px-3 py-1 text-xs ${
                          !scheduler.enabled
                            ? "bg-[#483618] text-[#ffd38b]"
                            : hasAgenda
                              ? "bg-[#183726] text-[#8fe0ae]"
                              : "bg-[#2a3137] text-[#b4c2ca]"
                        }`}
                      >
                        {!scheduler.enabled
                          ? "pausado"
                          : hasAgenda
                            ? "agenda ativa"
                            : "sem agenda"}
                      </span>
                    );
                  })()}
                </div>
                <p className="mt-3 text-base text-[#8aa0ac]">
                  {scheduler.description}
                </p>
                <div className="mt-3 flex flex-wrap gap-4 text-sm text-[#91a5b1]">
                  <span>
                    agenda {describeSchedulerAgenda(scheduler)}
                  </span>
                  <span>
                    próximo{" "}
                    {scheduler.executionMode === "cron"
                      ? "gerenciado pelo cron interno"
                      : formatFuture(scheduler.nextRunAt)}
                  </span>
                  <span>
                    intervalo esperado{" "}
                    {formatExpectedInterval(scheduler.expectedIntervalSeconds)}
                    {" · "}tolerância{" "}
                    {formatExpectedInterval(scheduler.healthGraceSeconds)}
                  </span>
                  <span>
                    {scheduler.lateByMs
                      ? `atrasado ${Math.round(scheduler.lateByMs / 60_000)} min`
                      : "sem atraso detectado"}
                  </span>
                </div>
              </div>

              <div className="flex min-w-[320px] flex-col gap-3">
                {scheduler.executionMode === "bullmq" ? (
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      onClick={() => void runSchedulerNow(scheduler.schedulerName)}
                      disabled={runningScheduler === scheduler.schedulerName}
                      className="rounded-full border border-[#5b4930] px-4 py-2 text-sm text-[#f2c572] hover:border-[#8b7146] hover:text-white disabled:opacity-50"
                    >
                      {runningScheduler === scheduler.schedulerName
                        ? "Enfileirando..."
                        : "Executar agora"}
                    </button>
                    <button
                      onClick={() =>
                        void setSchedulerEnabled(scheduler, !scheduler.enabled)
                      }
                      disabled={updatingScheduler === scheduler.schedulerName}
                      className={`rounded-full border px-4 py-2 text-sm disabled:opacity-50 ${
                        scheduler.enabled
                          ? "border-[#6b5b27] text-[#f2c572] hover:bg-[#2b2414] hover:text-white"
                          : "border-[#2d6b44] text-[#7ce0a6] hover:bg-[#12321f] hover:text-white"
                      }`}
                    >
                      {updatingScheduler === scheduler.schedulerName
                        ? "Atualizando..."
                        : scheduler.enabled
                          ? "Pausar"
                          : "Retomar"}
                    </button>
                    <button
                      onClick={() => openEdit(scheduler.schedulerName)}
                      className="rounded-full border border-[#30424d] px-4 py-2 text-sm text-[#a5b7c1] hover:border-[#456070] hover:text-white"
                    >
                      Configurar agenda
                    </button>
                  </div>
                ) : (
                  <p className="text-right text-sm text-[#78909d]">
                    Cron interno · configuração por deploy
                  </p>
                )}
                {manualRunFeedback?.schedulerName === scheduler.schedulerName ? (
                  <p
                    className={`text-right text-sm ${
                      manualRunFeedback.status === "success"
                        ? "text-[#7ce0a6]"
                        : "text-[#ff8f7a]"
                    }`}
                  >
                    {manualRunFeedback.message}
                  </p>
                ) : null}
                <div className="grid gap-3 md:grid-cols-3">
                  <SchedulerMetric label="24h total" value={scheduler.last24h.total} />
                  <SchedulerMetric
                    label="24h fail"
                    value={scheduler.last24h.failed}
                    tone={scheduler.last24h.failed > 0 ? "danger" : "success"}
                  />
                  <SchedulerMetric
                    label="Jobs enfileirados"
                    value={scheduler.last24h.jobsEnqueued}
                    tone="success"
                  />
                </div>
              </div>
            </div>

            {editing === scheduler.schedulerName ? (
              <div className="mt-5 rounded-2xl border border-[#22303a] bg-[#0b1014] p-4">
                <div className="grid gap-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() =>
                        setForm((current) => ({ ...current, mode: "specific_times" }))
                      }
                      className={`rounded-full px-4 py-2 text-sm ${
                        form.mode === "specific_times"
                          ? "bg-[#20445c] text-white"
                          : "border border-[#30424d] text-[#a5b7c1]"
                      }`}
                    >
                      Horários fixos
                    </button>
                    <button
                      onClick={() =>
                        setForm((current) => ({ ...current, mode: "every_hours" }))
                      }
                      className={`rounded-full px-4 py-2 text-sm ${
                        form.mode === "every_hours"
                          ? "bg-[#20445c] text-white"
                          : "border border-[#30424d] text-[#a5b7c1]"
                      }`}
                    >
                      Recorrência por hora
                    </button>
                  </div>

                  <div>
                    <p className="mb-2 text-sm text-[#8aa0ac]">Dias da semana</p>
                    <div className="flex flex-wrap gap-2">
                      {WEEKDAYS.map((day) => {
                        const active = form.weekdays.includes(day.value);
                        return (
                          <button
                            key={day.value}
                            onClick={() =>
                              setForm((current) => ({
                                ...current,
                                weekdays: active
                                  ? current.weekdays.filter((value) => value !== day.value)
                                  : [...current.weekdays, day.value],
                              }))
                            }
                            className={`rounded-full px-3 py-1.5 text-sm ${
                              active
                                ? "bg-[#20445c] text-white"
                                : "border border-[#30424d] text-[#a5b7c1]"
                            }`}
                          >
                            {day.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {form.mode === "specific_times" ? (
                    <label className="flex flex-col gap-2 text-sm text-[#8aa0ac]">
                      Horários
                      <textarea
                        value={form.timesText}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            timesText: event.target.value,
                          }))
                        }
                        rows={Math.max(4, normalizeTimesText(form.timesText).split("\n").filter(Boolean).length + 1)}
                        className="rounded-2xl border border-[#31454f] bg-[#121a20] px-3 py-3 text-sm text-white outline-none focus:border-[#5684a0]"
                        placeholder={"08:00\n12:00\n17:00"}
                      />
                    </label>
                  ) : (
                    <div className="grid gap-4 md:grid-cols-2">
                      <label className="flex flex-col gap-2 text-sm text-[#8aa0ac]">
                        A cada quantas horas
                        <input
                          type="number"
                          min={1}
                          max={23}
                          value={form.everyHours}
                          onChange={(event) =>
                            setForm((current) => ({
                              ...current,
                              everyHours: event.target.value,
                            }))
                          }
                          className="rounded-2xl border border-[#31454f] bg-[#121a20] px-3 py-3 text-sm text-white outline-none focus:border-[#5684a0]"
                        />
                      </label>
                      <label className="flex flex-col gap-2 text-sm text-[#8aa0ac]">
                        No minuto
                        <input
                          type="number"
                          min={0}
                          max={59}
                          value={form.minute}
                          onChange={(event) =>
                            setForm((current) => ({
                              ...current,
                              minute: event.target.value,
                            }))
                          }
                          className="rounded-2xl border border-[#31454f] bg-[#121a20] px-3 py-3 text-sm text-white outline-none focus:border-[#5684a0]"
                        />
                      </label>
                    </div>
                  )}

                  <p className="text-sm text-[#7f95a2]">
                    O sistema converte automaticamente essa agenda para cron ao salvar.
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => void saveSchedulerConfig(scheduler.schedulerName)}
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

            <div className="mt-5 rounded-2xl border border-[#22303a] bg-[#0b1014] p-4">
              <h3 className="text-sm font-semibold text-white">Última execução</h3>
              {scheduler.latestExecution ? (
                <div className="mt-3 grid gap-3 md:grid-cols-4">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-[#667b88]">Status</p>
                    <p className="mt-1 text-base text-white">
                      {scheduler.latestExecution.status}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-wide text-[#667b88]">
                      Iniciada
                    </p>
                    <p className="mt-1 text-base text-white">
                      {formatDistanceToNow(new Date(scheduler.latestExecution.startedAt), {
                        addSuffix: true,
                        locale: ptBR,
                      })}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-wide text-[#667b88]">Duração</p>
                    <p className="mt-1 text-base text-white">
                      {scheduler.latestExecution.durationMs != null
                        ? `${Math.round(scheduler.latestExecution.durationMs / 1000)}s`
                        : "n/a"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-wide text-[#667b88]">
                      Jobs enfileirados
                    </p>
                    <p className="mt-1 text-base text-white">
                      {scheduler.latestExecution.jobsEnqueued}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="mt-3 text-sm text-[#7f95a2]">
                  Ainda sem execução registrada.
                </p>
              )}
            </div>
          </div>
        ))}
      </section>

      <section className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
        <div className="mb-5">
          <h2 className="text-xl font-semibold text-white">Histórico recente</h2>
          <p className="mt-1 text-sm text-[#8aa0ac]">
            Últimas execuções persistidas na trilha operacional.
          </p>
        </div>

        <div className="space-y-3">
          {data.recentExecutions.slice(0, 12).map((execution) => (
            <div
              key={execution.id}
              className="rounded-2xl border border-[#22303a] bg-[#0b1014] p-4"
            >
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm font-semibold text-white">
                  {execution.schedulerName}
                </p>
                <span className="rounded-full bg-[#16242c] px-3 py-1 text-xs text-[#9cb0bb]">
                  {execution.status}
                </span>
                <span className="text-sm text-[#8aa0ac]">
                  {formatDistanceToNow(new Date(execution.startedAt), {
                    addSuffix: true,
                    locale: ptBR,
                  })}
                </span>
                <span className="text-sm text-[#8aa0ac]">
                  {execution.jobsEnqueued} job(s)
                </span>
              </div>
              {execution.message ? (
                <p className="mt-2 text-sm text-[#8aa0ac]">{execution.message}</p>
              ) : null}
              {execution.metadata ? (
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm text-[#86a9bc]">
                    Ver metadata e erro
                  </summary>
                  <pre className="mt-2 max-h-72 overflow-auto rounded-xl bg-black/30 p-3 text-xs text-[#91a5b0]">
                    {JSON.stringify(execution.metadata, null, 2)}
                  </pre>
                </details>
              ) : null}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
