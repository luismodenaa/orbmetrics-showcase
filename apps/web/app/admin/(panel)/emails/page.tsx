"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type RecipientMode = "all" | "selected";
type EmailSender = "noreply" | "suporte" | "contato";

interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface UserListData {
  users: AdminUser[];
  total: number;
}

interface PreviewResponse {
  html: string;
  recipientCount: number | null;
  skippedCount: number;
  personalizationSampleName?: string;
}

interface SendResponse {
  broadcastId: string;
  queued: number;
  skipped: number;
}

const DEFAULT_HTML = `<h1 style="margin:0 0 12px;font-size:22px;color:#111827">Olá, {{nome}}!</h1>
<p style="margin:0 0 16px;color:#4b5563;font-size:15px;line-height:1.6">
  Escreva aqui o conteúdo do e-mail que será enviado pela OrbMetrics.
</p>
<p style="margin:0;color:#4b5563;font-size:15px;line-height:1.6">
  Você pode usar tags HTML, links e estilos inline.
</p>`;

const EMAIL_SENDER_OPTIONS: Array<{
  value: EmailSender;
  label: string;
  email: string;
}> = [
  {
    value: "noreply",
    label: "OrbMetrics",
    email: "no-reply@orbmetrics.example",
  },
  {
    value: "suporte",
    label: "OrbMetrics Suporte",
    email: "suporte@orbmetrics.example",
  },
  {
    value: "contato",
    label: "OrbMetrics",
    email: "contato@orbmetrics.example",
  },
];

export default function AdminEmailsPage() {
  const [recipientMode, setRecipientMode] = useState<RecipientMode>("selected");
  const [search, setSearch] = useState("");
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [selectedUsers, setSelectedUsers] = useState<AdminUser[]>([]);
  const [subject, setSubject] = useState("");
  const [sender, setSender] = useState<EmailSender>("noreply");
  const [replyTo, setReplyTo] = useState<EmailSender>("noreply");
  const [bodyHtml, setBodyHtml] = useState(DEFAULT_HTML);
  const [useBrandedLayout, setUseBrandedLayout] = useState(true);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedUserIds = useMemo(
    () => selectedUsers.map((user) => user.id),
    [selectedUsers],
  );

  const fetchUsers = useCallback(async (term: string) => {
    setUsersLoading(true);
    try {
      const params = new URLSearchParams({
        page: "1",
        pageSize: "50",
      });
      if (term.trim()) params.set("search", term.trim());
      const res = await fetch(`/api/admin/users?${params.toString()}`);
      if (!res.ok) throw new Error("Falha ao buscar usuários");
      const data = (await res.json()) as UserListData;
      setUsers(data.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao buscar usuários");
    } finally {
      setUsersLoading(false);
    }
  }, []);

  const refreshPreview = useCallback(async () => {
    if (!bodyHtml.trim()) {
      setPreview(null);
      return;
    }

    setPreviewLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/emails/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject,
          bodyHtml,
          useBrandedLayout,
          recipientMode,
          sender,
          replyTo,
          userIds: recipientMode === "selected" ? selectedUserIds : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message ?? data.error ?? "Falha ao gerar preview");
      }
      setPreview(data as PreviewResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao gerar preview");
    } finally {
      setPreviewLoading(false);
    }
  }, [
    bodyHtml,
    recipientMode,
    replyTo,
    selectedUserIds,
    sender,
    subject,
    useBrandedLayout,
  ]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void fetchUsers(search);
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [fetchUsers, search]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void refreshPreview();
    }, 400);
    return () => window.clearTimeout(timeout);
  }, [refreshPreview]);

  function toggleUser(user: AdminUser) {
    setSelectedUsers((current) =>
      current.some((item) => item.id === user.id)
        ? current.filter((item) => item.id !== user.id)
        : [...current, user],
    );
  }

  async function sendEmail() {
    setError(null);
    setMessage(null);

    if (!subject.trim()) {
      setError("Informe o assunto do e-mail.");
      return;
    }
    if (!bodyHtml.trim()) {
      setError("Informe o HTML do e-mail.");
      return;
    }
    if (recipientMode === "selected" && selectedUserIds.length === 0) {
      setError("Selecione pelo menos um usuário.");
      return;
    }

    const targetLabel =
      recipientMode === "all" ? "todos os usuários verificados" : `${selectedUserIds.length} usuário(s)`;
    if (!window.confirm(`Enviar este e-mail para ${targetLabel}?`)) return;

    setSending(true);
    try {
      const res = await fetch("/api/admin/emails/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject,
          bodyHtml,
          useBrandedLayout,
          recipientMode,
          sender,
          replyTo,
          userIds: recipientMode === "selected" ? selectedUserIds : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message ?? data.error ?? "Falha ao enfileirar envio");
      }
      const result = data as SendResponse;
      setMessage(
        `Envio enfileirado. Lote ${result.broadcastId}: ${result.queued} e-mail(s), ${result.skipped} ignorado(s).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao enfileirar envio");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid min-h-[calc(100vh-96px)] gap-4 xl:grid-cols-[minmax(420px,560px)_1fr]">
      <section className="rounded-2xl border border-[#24313a] bg-[#111820] p-5">
        <div className="mb-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#d95f3f]">
            Broadcast
          </p>
          <h1 className="mt-1 text-xl font-semibold text-white">Enviar e-mail</h1>
          <p className="mt-1 text-xs text-[#7e919d]">
            Monte o HTML, confira o preview e envie por fila para os usuários.
          </p>
        </div>

        <div className="space-y-5">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#7e919d]">
              Destinatários
            </p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { value: "selected" as const, label: "Selecionados" },
                { value: "all" as const, label: "Todos verificados" },
              ].map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setRecipientMode(option.value)}
                  className={`rounded-xl border px-3 py-2 text-left text-sm transition-colors ${
                    recipientMode === option.value
                      ? "border-[#d95f3f] bg-[#2a1510] text-white"
                      : "border-[#293844] bg-[#0b1014] text-[#94a7b3] hover:text-white"
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {recipientMode === "selected" && (
            <div className="rounded-xl border border-[#24313a] bg-[#0b1014] p-3">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por e-mail..."
                className="mb-3 w-full rounded-lg border border-[#293844] bg-[#121b22] px-3 py-2 text-sm text-white outline-none focus:border-[#d95f3f]/70"
              />

              <div className="mb-3 flex flex-wrap gap-1.5">
                {selectedUsers.length === 0 ? (
                  <p className="text-xs text-[#667b88]">Nenhum usuário selecionado.</p>
                ) : (
                  selectedUsers.map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => toggleUser(user)}
                      className="rounded-full border border-[#28414f] bg-[#11202a] px-2 py-1 text-xs text-[#d9e6ed]"
                    >
                      {user.email} ×
                    </button>
                  ))
                )}
              </div>

              <div className="max-h-56 overflow-auto rounded-lg border border-[#1f2a32]">
                {usersLoading ? (
                  <p className="py-5 text-center text-xs text-[#667b88]">Buscando...</p>
                ) : users.length === 0 ? (
                  <p className="py-5 text-center text-xs text-[#667b88]">
                    Nenhum usuário encontrado.
                  </p>
                ) : (
                  users.map((user) => {
                    const checked = selectedUsers.some((item) => item.id === user.id);
                    return (
                      <button
                        key={user.id}
                        type="button"
                        onClick={() => toggleUser(user)}
                        className="flex w-full items-center gap-3 border-b border-[#172029] px-3 py-2 text-left last:border-b-0 hover:bg-[#111820]"
                      >
                        <span
                          className={`h-4 w-4 rounded border ${
                            checked
                              ? "border-[#d95f3f] bg-[#d95f3f]"
                              : "border-[#40515c] bg-[#0b1014]"
                          }`}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-medium text-white">
                            {user.name}
                          </span>
                          <span className="block truncate text-[11px] text-[#7e919d]">
                            {user.email}
                          </span>
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#7e919d]">
                From
              </label>
              <select
                value={sender}
                onChange={(e) => setSender(e.target.value as EmailSender)}
                className="w-full rounded-lg border border-[#293844] bg-[#0b1014] px-3 py-2 text-sm text-white outline-none focus:border-[#d95f3f]/70"
              >
                {EMAIL_SENDER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label} &lt;{option.email}&gt;
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#7e919d]">
                Reply-to
              </label>
              <select
                value={replyTo}
                onChange={(e) => setReplyTo(e.target.value as EmailSender)}
                className="w-full rounded-lg border border-[#293844] bg-[#0b1014] px-3 py-2 text-sm text-white outline-none focus:border-[#d95f3f]/70"
              >
                {EMAIL_SENDER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label} &lt;{option.email}&gt;
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#7e919d]">
              Assunto
            </label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Assunto do e-mail"
              className="w-full rounded-lg border border-[#293844] bg-[#0b1014] px-3 py-2 text-sm text-white outline-none focus:border-[#d95f3f]/70"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#7e919d]">
              Corpo HTML
            </label>
            <textarea
              value={bodyHtml}
              onChange={(e) => setBodyHtml(e.target.value)}
              spellCheck={false}
              className="min-h-72 w-full resize-y rounded-lg border border-[#293844] bg-[#0b1014] px-3 py-2 font-mono text-xs leading-5 text-[#d9e6ed] outline-none focus:border-[#d95f3f]/70"
            />
            <p className="mt-2 text-xs text-[#7e919d] leading-relaxed">
              Personalização por destinatário:{" "}
              <code className="text-[#d9e6ed]">{"{{nome}}"}</code>,{" "}
              <code className="text-[#d9e6ed]">{"{{primeiro_nome}}"}</code>,{" "}
              <code className="text-[#d9e6ed]">{"{{email}}"}</code>.
              No envio, cada usuário recebe os próprios dados.
            </p>
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#293844] bg-[#0b1014] px-3 py-3">
            <span>
              <span className="block text-sm font-medium text-white">
                Usar layout padrão OrbMetrics
              </span>
              <span className="block text-xs text-[#7e919d]">
                Ligado por padrão. Desligue apenas para enviar HTML completo e cru.
              </span>
            </span>
            <input
              type="checkbox"
              checked={useBrandedLayout}
              onChange={(e) => setUseBrandedLayout(e.target.checked)}
              className="h-5 w-5 accent-[#d95f3f]"
            />
          </label>

          {error && (
            <div className="rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {error}
            </div>
          )}
          {message && (
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
              {message}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshPreview()}
              disabled={previewLoading}
              className="rounded-lg border border-[#334651] bg-[#16232c] px-4 py-2 text-sm font-medium text-[#d9e6ed] hover:bg-[#1c303c] disabled:opacity-50"
            >
              {previewLoading ? "Atualizando..." : "Atualizar preview"}
            </button>
            <button
              type="button"
              onClick={() => void sendEmail()}
              disabled={sending}
              className="rounded-lg bg-[#d95f3f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#c65337] disabled:opacity-50"
            >
              {sending ? "Enfileirando..." : "Enviar e-mail"}
            </button>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-[#24313a] bg-[#0b1014] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#7e919d]">
              Preview
            </p>
            <h2 className="mt-1 text-lg font-semibold text-white">
              Como o usuário verá
            </h2>
          </div>
          <div className="text-right text-xs text-[#7e919d]">
            <p>
              Destinatários:{" "}
              <span className="font-semibold text-white">
                {preview?.recipientCount ?? (recipientMode === "selected" ? selectedUsers.length : "todos")}
              </span>
            </p>
            {preview && preview.skippedCount > 0 && (
              <p>{preview.skippedCount} ignorado(s)</p>
            )}
            {preview?.personalizationSampleName && (
              <p className="mt-1">
                Preview com:{" "}
                <span className="font-semibold text-white">
                  {preview.personalizationSampleName}
                </span>
              </p>
            )}
          </div>
        </div>

        <div className="overflow-auto rounded-xl border border-[#24313a] bg-[#f4f4f5] p-4">
          {preview?.html ? (
            <iframe
              title="Preview do e-mail"
              sandbox=""
              srcDoc={preview.html}
              className="mx-auto h-[760px] w-full max-w-[720px] rounded-lg bg-white"
            />
          ) : (
            <div className="flex h-[520px] items-center justify-center rounded-lg bg-white text-sm text-neutral-500">
              O preview aparecerá aqui.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
