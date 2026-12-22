import { cookies } from "next/headers";

interface InvalidTokenEntry {
  userEmail: string;
  marketplace: string;
  tokenStatus: string;
}

interface AdminStats {
  totalUsers: number;
  usersWithMarketplace: number;
  totalAccounts: number;
  invalidTokenAccounts: number;
  totalOrders: number;
  totalItems: number;
  ordersGmvBrl: number;
  ordersGmvBrlAllTime: number;
  ordersCountPaid: number;
  ordersGmvBrlLast30d: number;
  jobsToday: number;
  redisStatus: "ok" | "error";
  redisMemoryMb: number | null;
  invalidTokenList: InvalidTokenEntry[];
}

interface QueueCounts {
  name: string;
  active: number;
  waiting: number;
  delayed: number;
  failed: number;
  completed: number;
}

interface FailedJob {
  id: string;
  queue: string;
  failedReason: string;
  timestamp: number;
  attemptsMade: number;
}

interface QueuesData {
  queues: QueueCounts[];
  recentFailedJobs: FailedJob[];
}

interface SchedulerExecution {
  id: string;
  schedulerName: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  jobsEnqueued: number;
  durationMs: number | null;
  message: string | null;
}

interface SchedulerStatus {
  schedulerName: string;
  description: string;
  owner: string;
  criticality: string;
  healthStatus: "healthy" | "degraded" | "critical" | "unknown";
  nextRunAt: string | null;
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

interface SchedulersData {
  schedulers: SchedulerStatus[];
}

interface WorkerHeartbeat {
  status: "healthy" | "stale" | "stopped";
}

async function fetchAdmin<T>(path: string): Promise<T | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get("orbmetrics_admin_token")?.value ?? "";

  try {
    const res = await fetch(`${process.env.BACKEND_URL}/admin/${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return res.json() as Promise<T>;
  } catch {
    return null;
  }
}

function OverviewCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "danger" | "success" | "warning";
}) {
  const toneClasses =
    tone === "danger"
      ? "text-[#ff8f7a]"
      : tone === "success"
        ? "text-[#7ce0a6]"
        : tone === "warning"
          ? "text-[#f2c572]"
          : "text-white";

  return (
    <div className="rounded-3xl border border-[#22303a] bg-[linear-gradient(180deg,#111a20_0%,#0d1317_100%)] p-5 shadow-[0_16px_40px_rgba(0,0,0,0.22)]">
      <p className="text-sm font-medium text-[#7f95a2]">{label}</p>
      <p className={`mt-2 text-3xl font-semibold tracking-tight ${toneClasses}`}>{value}</p>
      {hint ? <p className="mt-2 text-sm text-[#6f838f]">{hint}</p> : null}
    </div>
  );
}

function formatBrl(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  });
}

function formatRelativeDate(value: string | null): string {
  if (!value) return "sem próxima execução";

  const target = new Date(value);
  const diffMs = target.getTime() - Date.now();
  const diffMin = Math.round(diffMs / 60_000);

  if (diffMin <= 0) return "agora";
  if (diffMin < 60) return `em ${diffMin} min`;

  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 48) return `em ${diffHours} h`;

  const diffDays = Math.round(diffHours / 24);
  return `em ${diffDays} d`;
}

export default async function AdminOverviewPage() {
  const [stats, queues, schedulers, heartbeats] = await Promise.all([
    fetchAdmin<AdminStats>("stats"),
    fetchAdmin<QueuesData>("queues"),
    fetchAdmin<SchedulersData>("schedulers"),
    fetchAdmin<WorkerHeartbeat[]>("worker-heartbeats"),
  ]);

  if (!stats || !queues || !schedulers || !heartbeats) {
    return <p className="text-base text-[#8aa0ac]">Erro ao carregar o painel operacional.</p>;
  }

  const pct =
    stats.totalUsers > 0
      ? Math.round((stats.usersWithMarketplace / stats.totalUsers) * 100)
      : 0;

  const avgTicket =
    stats.ordersCountPaid > 0 ? stats.ordersGmvBrl / stats.ordersCountPaid : 0;

  const congestedQueues = queues.queues.filter(
    (queue) => queue.waiting + queue.delayed >= 10 || queue.failed > 0,
  );
  const degradedSchedulers = schedulers.schedulers.filter(
    (scheduler) => scheduler.healthStatus === "degraded" || scheduler.healthStatus === "critical",
  );
  const healthyWorkers = heartbeats.filter(
    (heartbeat) => heartbeat.status === "healthy",
  ).length;

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">
            Centro operacional
          </h1>
          <p className="mt-2 max-w-3xl text-base text-[#8aa0ac]">
            Resumo de saúde do sistema, filas, schedulers e falhas recentes para
            priorizar diagnóstico sem depender de zoom ou leitura de logs crus.
          </p>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <OverviewCard label="Usuários cadastrados" value={stats.totalUsers} />
        <OverviewCard
          label="Com marketplace ativo"
          value={stats.usersWithMarketplace}
          hint={`${pct}% da base conectada`}
          tone="success"
        />
        <OverviewCard
          label="Contas com token inválido"
          value={stats.invalidTokenAccounts}
          hint={stats.invalidTokenAccounts > 0 ? "requer reconexão" : "nenhuma pendência"}
          tone={stats.invalidTokenAccounts > 0 ? "danger" : "success"}
        />
        <OverviewCard
          label="Redis"
          value={stats.redisStatus === "ok" ? "OK" : "ERRO"}
          hint={
            stats.redisMemoryMb != null
              ? `${stats.redisMemoryMb} MB em uso`
              : "memória não reportada"
          }
          tone={stats.redisStatus === "ok" ? "success" : "danger"}
        />
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <OverviewCard
          label="GMV pedidos (BRL)"
          value={formatBrl(stats.ordersGmvBrl)}
          hint={`Ticket médio ${formatBrl(avgTicket)} · ${stats.ordersCountPaid.toLocaleString("pt-BR")} pedidos (sem cancelados)`}
          tone="success"
        />
        <OverviewCard
          label="GMV últimos 30 dias"
          value={formatBrl(stats.ordersGmvBrlLast30d)}
          hint={`All-time sincronizado ${formatBrl(stats.ordersGmvBrlAllTime)}`}
        />
        <OverviewCard
          label="Pedidos armazenados"
          value={stats.totalOrders.toLocaleString("pt-BR")}
        />
        <OverviewCard
          label="Itens armazenados"
          value={stats.totalItems.toLocaleString("pt-BR")}
        />
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <OverviewCard
          label="Jobs processados hoje"
          value={stats.jobsToday.toLocaleString("pt-BR")}
          tone="success"
        />
        <OverviewCard
          label="Schedulers degradados"
          value={degradedSchedulers.length}
          hint={
            degradedSchedulers.length > 0
              ? "há execuções ausentes, atrasadas ou falhando"
              : "todos saudáveis"
          }
          tone={degradedSchedulers.length > 0 ? "warning" : "success"}
        />
        <OverviewCard
          label="Workers saudáveis"
          value={healthyWorkers}
          hint={
            healthyWorkers > 0
              ? "heartbeat operacional recebido"
              : "nenhuma instância respondendo"
          }
          tone={healthyWorkers > 0 ? "success" : "danger"}
        />
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
        <div className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h2 className="text-xl font-semibold text-white">Filas com atenção</h2>
              <p className="mt-1 text-sm text-[#7f95a2]">
                Espera, atraso e falhas recentes nas filas BullMQ.
              </p>
            </div>
            <span className="rounded-full border border-[#2e4250] px-3 py-1 text-sm text-[#9db0bb]">
              {congestedQueues.length} fila(s)
            </span>
          </div>

          <div className="space-y-3">
            {congestedQueues.length === 0 ? (
              <p className="rounded-2xl border border-[#22303a] bg-[#0b1014] px-4 py-5 text-sm text-[#7f95a2]">
                Nenhuma fila congestionada no momento.
              </p>
            ) : (
              congestedQueues.map((queue) => (
                <div
                  key={queue.name}
                  className="grid gap-3 rounded-2xl border border-[#22303a] bg-[#0b1014] p-4 md:grid-cols-[1.4fr_repeat(4,minmax(0,1fr))]"
                >
                  <div>
                    <p className="text-sm font-semibold text-white">{queue.name}</p>
                    <p className="mt-1 text-sm text-[#7f95a2]">
                      backlog {queue.waiting + queue.delayed} · falhas {queue.failed}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-wide text-[#607481]">Ativos</p>
                    <p className="mt-1 text-lg font-semibold text-white">{queue.active}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-wide text-[#607481]">Waiting</p>
                    <p className="mt-1 text-lg font-semibold text-white">{queue.waiting}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-wide text-[#607481]">Delayed</p>
                    <p className="mt-1 text-lg font-semibold text-[#f2c572]">{queue.delayed}</p>
                  </div>
                  <div>
                    <p className="text-xs uppercase tracking-wide text-[#607481]">Falhas</p>
                    <p className="mt-1 text-lg font-semibold text-[#ff8f7a]">{queue.failed}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
          <div className="mb-5">
            <h2 className="text-xl font-semibold text-white">Schedulers</h2>
            <p className="mt-1 text-sm text-[#7f95a2]">
              Próximas execuções e sinais de atraso.
            </p>
          </div>

          <div className="space-y-3">
            {schedulers.schedulers.map((scheduler) => (
              <div
                key={scheduler.schedulerName}
                className="rounded-2xl border border-[#22303a] bg-[#0b1014] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-white">
                      {scheduler.schedulerName}
                    </p>
                    <p className="mt-1 text-sm text-[#7f95a2]">
                      {scheduler.description}
                    </p>
                  </div>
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
                </div>
                <div className="mt-3 flex flex-wrap gap-3 text-sm text-[#9cb0bb]">
                  <span>próximo {formatRelativeDate(scheduler.nextRunAt)}</span>
                  <span>owner {scheduler.owner}</span>
                  <span>24h {scheduler.last24h.completed} ok / {scheduler.last24h.failed} fail</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <div className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
          <div className="mb-4">
            <h2 className="text-xl font-semibold text-white">Falhas recentes</h2>
            <p className="mt-1 text-sm text-[#7f95a2]">
              Últimos erros de jobs para abrir investigação rapidamente.
            </p>
          </div>
          <div className="space-y-3">
            {queues.recentFailedJobs.length === 0 ? (
              <p className="rounded-2xl border border-[#22303a] bg-[#0b1014] px-4 py-5 text-sm text-[#7f95a2]">
                Nenhum job falhado recente.
              </p>
            ) : (
              queues.recentFailedJobs.slice(0, 6).map((job) => (
                <div
                  key={job.id}
                  className="rounded-2xl border border-[#3a2623] bg-[#140d0d] p-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[#ffb4a4]">{job.queue}</p>
                      <p className="mt-1 text-sm text-[#cf9e94]">{job.failedReason}</p>
                    </div>
                    <span className="text-sm text-[#a88a84]">
                      {job.attemptsMade} tentativa(s)
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-3xl border border-[#22303a] bg-[#0f151a]/95 p-6">
          <div className="mb-4">
            <h2 className="text-xl font-semibold text-white">Tokens inválidos</h2>
            <p className="mt-1 text-sm text-[#7f95a2]">
              Contas que precisam reconexão manual.
            </p>
          </div>
          <div className="space-y-3">
            {stats.invalidTokenList.length === 0 ? (
              <p className="rounded-2xl border border-[#22303a] bg-[#0b1014] px-4 py-5 text-sm text-[#7f95a2]">
                Nenhuma conta inválida no momento.
              </p>
            ) : (
              stats.invalidTokenList.map((entry) => (
                <div
                  key={`${entry.userEmail}-${entry.marketplace}`}
                  className="rounded-2xl border border-[#3a2623] bg-[#140d0d] p-4"
                >
                  <p className="text-sm font-semibold text-white">{entry.userEmail}</p>
                  <p className="mt-1 text-sm text-[#cf9e94]">
                    {entry.marketplace} · {entry.tokenStatus}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
