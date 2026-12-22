"use client";

import { useCallback, useEffect, useState } from "react";

type AffiliateCode = {
  id: string;
  code: string;
  affiliateEmail: string;
  caktoAffiliateCode: string;
  active: boolean;
  createdAt: string;
  _count: { subscriptions: number };
};

export default function AdminAffiliatesPage() {
  const [rows, setRows] = useState<AffiliateCode[]>([]);
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [caktoCode, setCaktoCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/affiliates", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? data.error ?? "Falha ao carregar");
      setRows(data as AffiliateCode[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao carregar");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createAffiliate(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/affiliates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          affiliateEmail: email,
          caktoAffiliateCode: caktoCode || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? data.error ?? "Falha ao criar");
      setCode("");
      setEmail("");
      setCaktoCode("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha ao criar");
    } finally {
      setSaving(false);
    }
  }

  async function toggleAffiliate(row: AffiliateCode) {
    setError(null);
    const response = await fetch(`/api/admin/affiliates/${row.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !row.active }),
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.message ?? data.error ?? "Falha ao atualizar");
      return;
    }
    setRows((current) =>
      current.map((item) => (item.id === row.id ? (data as AffiliateCode) : item)),
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#d95f3f]">
          Aquisição
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-white">Códigos de afiliados</h1>
        <p className="mt-1 text-sm text-[#8ca0ab]">
          Vincule o código divulgado na OrbMetrics ao afiliado e ao identificador do link exclusivo da Cakto.
        </p>
      </div>

      <form
        onSubmit={createAffiliate}
        className="grid gap-4 rounded-xl border border-[#24313a] bg-[#0e171d] p-5 lg:grid-cols-[1fr_1.4fr_1fr_auto] lg:items-end"
      >
        <Field label="Código OrbMetrics">
          <input
            required
            minLength={2}
            maxLength={64}
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            placeholder="PARCEIRO10"
            className="admin-input"
          />
        </Field>
        <Field label="E-mail do afiliado na Cakto">
          <input
            required
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="afiliado@email.com"
            className="admin-input"
          />
        </Field>
        <Field label="Código exclusivo Cakto">
          <input
            value={caktoCode}
            onChange={(event) => setCaktoCode(event.target.value)}
            placeholder="Ex.: dZkmk2PZ"
            className="admin-input"
          />
        </Field>
        <button
          type="submit"
          disabled={saving}
          className="h-9 rounded-md bg-[#d95f3f] px-4 text-sm font-medium text-white transition-colors hover:bg-[#ed7655] disabled:opacity-50"
        >
          {saving ? "Salvando..." : "Criar código"}
        </button>
      </form>

      {error ? (
        <div className="rounded-lg border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-xl border border-[#24313a] bg-[#0e171d]">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#24313a] bg-[#111d24] text-xs uppercase tracking-wide text-[#708692]">
            <tr>
              <th className="px-5 py-3">Código</th>
              <th className="px-5 py-3">Afiliado Cakto</th>
              <th className="px-5 py-3">Identificador Cakto</th>
              <th className="px-5 py-3 text-right">Usuários indicados</th>
              <th className="px-5 py-3 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1e2b33]">
            {rows.map((row) => (
              <tr key={row.id} className="text-[#d4e0e7]">
                <td className="px-5 py-4 font-mono font-semibold text-white">{row.code}</td>
                <td className="px-5 py-4">{row.affiliateEmail}</td>
                <td className="px-5 py-4 font-mono text-xs text-[#91a5b0]">
                  {row.caktoAffiliateCode}
                </td>
                <td className="px-5 py-4 text-right text-lg font-semibold text-white">
                  {row._count.subscriptions}
                </td>
                <td className="px-5 py-4 text-right">
                  <button
                    type="button"
                    onClick={() => void toggleAffiliate(row)}
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      row.active
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-neutral-500/15 text-neutral-400"
                    }`}
                  >
                    {row.active ? "Ativo" : "Inativo"}
                  </button>
                </td>
              </tr>
            ))}
            {!loading && rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-12 text-center text-[#708692]">
                  Nenhum código cadastrado.
                </td>
              </tr>
            ) : null}
            {loading ? (
              <tr>
                <td colSpan={5} className="px-5 py-12 text-center text-[#708692]">
                  Carregando afiliados...
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <style jsx>{`
        .admin-input {
          height: 2.25rem;
          width: 100%;
          border-radius: 0.375rem;
          border: 1px solid #2c3c46;
          background: #0a1116;
          padding: 0 0.75rem;
          color: #e8f0f4;
          outline: none;
          font-size: 0.875rem;
        }
        .admin-input:focus { border-color: #d95f3f; }
      `}</style>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1.5">
      <span className="block text-xs font-medium text-[#8ca0ab]">{label}</span>
      {children}
    </label>
  );
}
