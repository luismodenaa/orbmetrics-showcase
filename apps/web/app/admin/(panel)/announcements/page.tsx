"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  CheckCircle2,
  Eye,
  Loader2,
  Megaphone,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Users,
  X,
} from "lucide-react";

type AnnouncementStatus = "DRAFT" | "PUBLISHED" | "PAUSED" | "ARCHIVED";
type AnnouncementAudience = "ALL" | "SELECTED";

type Announcement = {
  id: string;
  status: AnnouncementStatus;
  audience: AnnouncementAudience;
  eyebrow: string | null;
  title: string;
  bodyHtml: string;
  imageUrl: string | null;
  primaryButtonLabel: string | null;
  primaryButtonUrl: string | null;
  secondaryButtonLabel: string | null;
  secondaryButtonUrl: string | null;
  startsAt: string | null;
  endsAt: string | null;
  recipientCount: number;
  recipientUserIds: string[];
  displayedCount: number;
  dismissedCount: number;
  clickCount: number;
  createdAt: string;
  updatedAt: string;
};

type SearchUser = { id: string; name: string; email: string };

type FormState = {
  audience: AnnouncementAudience;
  userIds: string[];
  eyebrow: string;
  title: string;
  bodyHtml: string;
  imageUrl: string;
  primaryButtonLabel: string;
  primaryButtonUrl: string;
  secondaryButtonLabel: string;
  secondaryButtonUrl: string;
  startsAt: string;
  endsAt: string;
};

const emptyForm: FormState = {
  audience: "ALL",
  userIds: [],
  eyebrow: "Novidade na OrbMetrics",
  title: "",
  bodyHtml: "<p>Conte aqui o que mudou e como isso ajuda o usuário.</p>",
  imageUrl: "",
  primaryButtonLabel: "Conhecer novidade",
  primaryButtonUrl: "/dashboard",
  secondaryButtonLabel: "",
  secondaryButtonUrl: "",
  startsAt: "",
  endsAt: "",
};

export default function AdminAnnouncementsPage() {
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState("");
  const [users, setUsers] = useState<SearchUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  const loadAnnouncements = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/in-app-announcements", {
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(readError(data, "Falha ao buscar comunicados"));
      setAnnouncements(data as Announcement[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao buscar comunicados");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAnnouncements();
  }, [loadAnnouncements]);

  useEffect(() => {
    if (form.audience !== "SELECTED") return;
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setLoadingUsers(true);
      try {
        const params = new URLSearchParams({ page: "1", pageSize: "20" });
        if (userSearch.trim()) params.set("search", userSearch.trim());
        const response = await fetch(`/api/admin/notifications/users?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json();
        if (response.ok) setUsers(data.users as SearchUser[]);
      } catch {
        // Uma busca interrompida não deve apagar a edição em andamento.
      } finally {
        setLoadingUsers(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [form.audience, userSearch]);

  const selectedUsers = useMemo(
    () => users.filter((user) => form.userIds.includes(user.id)),
    [form.userIds, users],
  );

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function resetForm() {
    setForm(emptyForm);
    setEditingId(null);
    setPreviewHtml(null);
    setError(null);
  }

  function toggleUser(userId: string) {
    update(
      "userIds",
      form.userIds.includes(userId)
        ? form.userIds.filter((id) => id !== userId)
        : [...form.userIds, userId],
    );
  }

  async function save() {
    setError(null);
    setSuccess(null);
    if (!form.title.trim() || !form.bodyHtml.trim()) {
      setError("Preencha o título e o conteúdo HTML.");
      return;
    }
    if (form.audience === "SELECTED" && form.userIds.length === 0) {
      setError("Selecione pelo menos um usuário.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(
        editingId
          ? `/api/admin/in-app-announcements/${editingId}`
          : "/api/admin/in-app-announcements",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(toPayload(form)),
        },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(readError(data, "Falha ao salvar comunicado"));
      setSuccess(editingId ? "Comunicado atualizado." : "Rascunho criado. Revise e publique quando estiver pronto.");
      resetForm();
      await loadAnnouncements();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao salvar comunicado");
    } finally {
      setSaving(false);
    }
  }

  async function preview() {
    setError(null);
    setPreviewing(true);
    try {
      const response = await fetch("/api/admin/in-app-announcements/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bodyHtml: form.bodyHtml }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(readError(data, "Falha ao gerar prévia"));
      setPreviewHtml(data.bodyHtml as string);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao gerar prévia");
    } finally {
      setPreviewing(false);
    }
  }

  async function changeStatus(id: string, status: AnnouncementStatus) {
    if (status === "ARCHIVED" && !window.confirm("Arquivar este comunicado?")) return;
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`/api/admin/in-app-announcements/${id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(readError(data, "Falha ao alterar status"));
      setSuccess(status === "PUBLISHED" ? "Comunicado publicado." : "Status atualizado.");
      await loadAnnouncements();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao alterar status");
    }
  }

  function edit(announcement: Announcement) {
    setEditingId(announcement.id);
    setForm({
      audience: announcement.audience,
      userIds: announcement.recipientUserIds,
      eyebrow: announcement.eyebrow ?? "",
      title: announcement.title,
      bodyHtml: announcement.bodyHtml,
      imageUrl: announcement.imageUrl ?? "",
      primaryButtonLabel: announcement.primaryButtonLabel ?? "",
      primaryButtonUrl: announcement.primaryButtonUrl ?? "",
      secondaryButtonLabel: announcement.secondaryButtonLabel ?? "",
      secondaryButtonUrl: announcement.secondaryButtonUrl ?? "",
      startsAt: toLocalInput(announcement.startsAt),
      endsAt: toLocalInput(announcement.endsAt),
    });
    setPreviewHtml(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <div className="space-y-5">
      <header>
        <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#d95f3f]">Comunicação no app</p>
        <h1 className="mt-1 text-2xl font-semibold text-white">Comunicados de entrada</h1>
        <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#7e919d]">
          Crie avisos manuais para aparecerem uma vez após o login. O HTML é sanitizado, e cada botão aceita uma rota da OrbMetrics ou um endereço HTTPS externo.
        </p>
      </header>

      {error ? <div role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div> : null}
      {success ? <div className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300"><CheckCircle2 className="size-4" />{success}</div> : null}

      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1.2fr)_minmax(420px,0.8fr)]">
        <section className="rounded-2xl border border-[#24313a] bg-[#111820] p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#d95f3f]">{editingId ? "Edição" : "Novo rascunho"}</p>
              <h2 className="mt-1 text-lg font-semibold text-white">Conteúdo do modal</h2>
            </div>
            {editingId ? <button type="button" onClick={resetForm} className={secondaryButtonClass}><X className="size-4" />Cancelar</button> : null}
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <Field label="Público">
              <select value={form.audience} onChange={(event) => update("audience", event.target.value as AnnouncementAudience)} className={inputClass}>
                <option value="ALL">Todos os usuários</option>
                <option value="SELECTED">Usuários selecionados</option>
              </select>
            </Field>
            <Field label="Identificação curta" hint={`${form.eyebrow.length}/80`}>
              <input value={form.eyebrow} maxLength={80} onChange={(event) => update("eyebrow", event.target.value)} className={inputClass} placeholder="Novidade na OrbMetrics" />
            </Field>
          </div>

          {form.audience === "SELECTED" ? (
            <div className="mt-4 rounded-xl border border-[#293844] bg-[#0b1014] p-4">
              <label className="relative block">
                <Search className="absolute left-3 top-2.5 size-4 text-[#667b88]" />
                <span className="sr-only">Buscar usuários</span>
                <input value={userSearch} onChange={(event) => setUserSearch(event.target.value)} className={`${inputClass} pl-9`} placeholder="Buscar por nome ou e-mail" />
              </label>
              <div className="mt-3 max-h-48 space-y-1 overflow-y-auto">
                {loadingUsers ? <p className="py-5 text-center text-xs text-[#7e919d]">Buscando usuários…</p> : users.map((user) => (
                  <label key={user.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-[#142029]">
                    <input type="checkbox" checked={form.userIds.includes(user.id)} onChange={() => toggleUser(user.id)} className="size-4 accent-[#d95f3f]" />
                    <span className="min-w-0"><span className="block truncate text-sm text-white">{user.name}</span><span className="block truncate text-xs text-[#7e919d]">{user.email}</span></span>
                  </label>
                ))}
              </div>
              <p className="mt-3 text-xs text-[#7e919d]">{form.userIds.length} selecionado(s){selectedUsers.length ? ` · ${selectedUsers.map((user) => user.name).join(", ")}` : ""}</p>
            </div>
          ) : null}

          <div className="mt-4 space-y-4">
            <Field label="Título" hint={`${form.title.length}/120`}>
              <input value={form.title} maxLength={120} onChange={(event) => update("title", event.target.value)} className={inputClass} placeholder="Uma novidade importante chegou" />
            </Field>
            <Field label="Conteúdo HTML" hint="Tags simples: p, h2, h3, strong, em, listas, links e blockquote">
              <textarea value={form.bodyHtml} maxLength={20_000} onChange={(event) => update("bodyHtml", event.target.value)} className={`${inputClass} min-h-48 resize-y font-mono text-xs`} />
            </Field>
            <Field label="Imagem de capa" hint="Opcional · rota interna ou HTTPS">
              <input value={form.imageUrl} onChange={(event) => update("imageUrl", event.target.value)} className={inputClass} placeholder="https://..." />
            </Field>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="Botão principal"><input value={form.primaryButtonLabel} maxLength={48} onChange={(event) => update("primaryButtonLabel", event.target.value)} className={inputClass} placeholder="Conhecer novidade" /></Field>
            <Field label="Destino principal"><input value={form.primaryButtonUrl} onChange={(event) => update("primaryButtonUrl", event.target.value)} className={inputClass} placeholder="/dashboard ou https://..." /></Field>
            <Field label="Botão secundário"><input value={form.secondaryButtonLabel} maxLength={48} onChange={(event) => update("secondaryButtonLabel", event.target.value)} className={inputClass} placeholder="Agora não" /></Field>
            <Field label="Destino secundário"><input value={form.secondaryButtonUrl} onChange={(event) => update("secondaryButtonUrl", event.target.value)} className={inputClass} placeholder="/dashboard ou https://..." /></Field>
            <Field label="Início" hint="Opcional"><input type="datetime-local" value={form.startsAt} onChange={(event) => update("startsAt", event.target.value)} className={inputClass} /></Field>
            <Field label="Fim" hint="Opcional"><input type="datetime-local" value={form.endsAt} onChange={(event) => update("endsAt", event.target.value)} className={inputClass} /></Field>
          </div>

          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" disabled={previewing} onClick={() => void preview()} className={secondaryButtonClass}>{previewing ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}Gerar prévia segura</button>
            <button type="button" disabled={saving} onClick={() => void save()} className={primaryButtonClass}>{saving ? <Loader2 className="size-4 animate-spin" /> : editingId ? <Pencil className="size-4" /> : <Plus className="size-4" />}{saving ? "Salvando…" : editingId ? "Salvar alterações" : "Criar rascunho"}</button>
          </div>
        </section>

        <div className="space-y-5">
          <section className="rounded-2xl border border-[#24313a] bg-[#111820] p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#d95f3f]">Prévia</p>
            {previewHtml === null ? (
              <div className="mt-4 flex min-h-52 flex-col items-center justify-center rounded-xl border border-dashed border-[#293844] bg-[#0b1014] p-6 text-center text-sm text-[#667b88]"><Eye className="mb-2 size-5" />Gere a prévia para ver exatamente o conteúdo HTML permitido.</div>
            ) : (
              <div className="mt-4 overflow-hidden rounded-xl border border-[#293844] bg-[#f8fafc] text-slate-900">
                {form.imageUrl ? (
                  // A URL definitiva também é validada pelo backend ao salvar.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={form.imageUrl} alt="" className="h-28 w-full bg-slate-200 object-cover" />
                ) : null}
                <div className="p-5">
                  {form.eyebrow ? <p className="text-[10px] font-bold uppercase tracking-widest text-[#d95f3f]">{form.eyebrow}</p> : null}
                  <h3 className="mt-1 text-xl font-bold">{form.title || "Título do comunicado"}</h3>
                  <div className="mt-4 space-y-2 text-sm leading-relaxed text-slate-600 [&_a]:text-[#d95f3f] [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-[#d95f3f] [&_blockquote]:pl-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:ml-5 [&_ol]:list-decimal [&_strong]:text-slate-900 [&_ul]:list-disc" dangerouslySetInnerHTML={{ __html: previewHtml }} />
                  <div className="mt-5 flex flex-wrap justify-end gap-2">{form.secondaryButtonLabel ? <span className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold">{form.secondaryButtonLabel}</span> : null}{form.primaryButtonLabel ? <span className="rounded-lg bg-[#d95f3f] px-3 py-2 text-xs font-semibold text-white">{form.primaryButtonLabel}</span> : null}</div>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      <section className="rounded-2xl border border-[#24313a] bg-[#111820] p-5">
        <div className="flex items-center justify-between gap-4"><div><p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#d95f3f]">Histórico</p><h2 className="mt-1 text-lg font-semibold text-white">Comunicados criados</h2></div><span className="text-xs text-[#7e919d]">{announcements.length} registro(s)</span></div>
        {loading ? <div className="py-16 text-center text-sm text-[#7e919d]"><Loader2 className="mx-auto mb-2 size-5 animate-spin" />Carregando…</div> : announcements.length === 0 ? <div className="py-16 text-center text-sm text-[#7e919d]"><Megaphone className="mx-auto mb-2 size-5" />Nenhum comunicado criado.</div> : (
          <div className="mt-4 grid gap-3 lg:grid-cols-2">{announcements.map((announcement) => (
            <article key={announcement.id} className="rounded-xl border border-[#293844] bg-[#0b1014] p-4">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><StatusBadge status={announcement.status} /><span className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-[#667b88]"><Users className="size-3" />{announcement.audience === "ALL" ? "Todos" : `${announcement.recipientCount} selecionados`}</span></div><h3 className="mt-2 truncate font-semibold text-white">{announcement.title}</h3><p className="mt-1 text-xs text-[#7e919d]">Atualizado em {formatDate(announcement.updatedAt)}</p></div>{announcement.status !== "ARCHIVED" ? <button type="button" onClick={() => edit(announcement)} className="rounded-lg border border-[#293844] p-2 text-[#94a7b3] hover:text-white" aria-label={`Editar ${announcement.title}`}><Pencil className="size-4" /></button> : null}</div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center"><Metric label="Exibidos" value={announcement.displayedCount} /><Metric label="Dispensados" value={announcement.dismissedCount} /><Metric label="Cliques" value={announcement.clickCount} /></div>
              {announcement.status !== "ARCHIVED" ? <div className="mt-4 flex flex-wrap justify-end gap-2">{announcement.status === "PUBLISHED" ? <button type="button" onClick={() => void changeStatus(announcement.id, "PAUSED")} className={secondaryButtonClass}><Pause className="size-4" />Pausar</button> : <button type="button" onClick={() => void changeStatus(announcement.id, "PUBLISHED")} className={secondaryButtonClass}><Play className="size-4" />Publicar</button>}<button type="button" onClick={() => void changeStatus(announcement.id, "ARCHIVED")} className={secondaryButtonClass}><Archive className="size-4" />Arquivar</button></div> : null}
            </article>
          ))}</div>
        )}
      </section>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#b7c6ce]"><span>{label}</span>{hint ? <span className="text-[10px] font-normal text-[#667b88]">{hint}</span> : null}</span>{children}</label>;
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="rounded-lg border border-[#1f2d36] bg-[#111820] px-2 py-2"><p className="text-sm font-semibold text-white">{value}</p><p className="text-[10px] uppercase tracking-wide text-[#667b88]">{label}</p></div>;
}

function StatusBadge({ status }: { status: AnnouncementStatus }) {
  const labels: Record<AnnouncementStatus, string> = { DRAFT: "Rascunho", PUBLISHED: "Publicado", PAUSED: "Pausado", ARCHIVED: "Arquivado" };
  const colors: Record<AnnouncementStatus, string> = { DRAFT: "border-slate-500/30 bg-slate-500/10 text-slate-300", PUBLISHED: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300", PAUSED: "border-amber-500/30 bg-amber-500/10 text-amber-300", ARCHIVED: "border-[#293844] bg-[#111820] text-[#7e919d]" };
  return <span className={`rounded-full border px-2 py-1 text-[10px] font-semibold uppercase tracking-wide ${colors[status]}`}>{labels[status]}</span>;
}

function toPayload(form: FormState) {
  const optional = (value: string) => value.trim() || undefined;
  return {
    audience: form.audience,
    userIds: form.audience === "SELECTED" ? form.userIds : undefined,
    eyebrow: optional(form.eyebrow),
    title: form.title.trim(),
    bodyHtml: form.bodyHtml,
    imageUrl: optional(form.imageUrl),
    primaryButtonLabel: optional(form.primaryButtonLabel),
    primaryButtonUrl: optional(form.primaryButtonUrl),
    secondaryButtonLabel: optional(form.secondaryButtonLabel),
    secondaryButtonUrl: optional(form.secondaryButtonUrl),
    startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : undefined,
    endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : undefined,
  };
}

function readError(data: { message?: string | string[]; error?: string }, fallback: string) {
  return Array.isArray(data.message) ? data.message[0] : (data.message ?? data.error ?? fallback);
}

function toLocalInput(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

const inputClass = "w-full rounded-lg border border-[#293844] bg-[#0b1014] px-3 py-2 text-sm text-white outline-none placeholder:text-[#526572] focus:border-[#d95f3f]/70";
const primaryButtonClass = "inline-flex items-center justify-center gap-2 rounded-lg bg-[#d95f3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#c65337] disabled:opacity-50";
const secondaryButtonClass = "inline-flex items-center justify-center gap-2 rounded-lg border border-[#293844] bg-[#0b1014] px-3 py-2 text-xs font-medium text-[#b7c6ce] hover:text-white disabled:opacity-50";
