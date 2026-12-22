"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeAttemptToken, setChallengeAttemptToken] = useState<string | null>(null);
  const [challengeCode, setChallengeCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/admin-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          challengeAttemptToken
            ? { attemptToken: challengeAttemptToken, challengeCode }
            : { email, password },
        ),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.message ?? "Credenciais inválidas");
        return;
      }

      if (data.status === "challenge_required") {
        setChallengeAttemptToken(data.attemptToken);
        return;
      }

      router.push("/admin");
    } catch {
      setError("Erro de conexão");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center">
      <div className="w-72 p-7 bg-[#111] border border-red-500/15 rounded-xl shadow-[0_0_40px_rgba(239,68,68,0.06)]">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-9 h-9 bg-red-500/10 border border-red-500/20 rounded-lg mb-2.5">
            <div className="w-3.5 h-3.5 bg-red-500 rounded-sm" />
          </div>
          <p className="text-sm font-bold text-neutral-200">Painel Administrativo</p>
          <p className="text-[10px] text-neutral-600 mt-0.5">Acesso restrito — OrbMetrics</p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-2.5">
          {!challengeAttemptToken ? (
            <>
              <div>
                <label className="text-[9px] uppercase tracking-wide text-neutral-600 block mb-1">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-[#0d0d0d] border border-[#2a2a2a] rounded px-2.5 py-2 text-xs text-neutral-300 outline-none focus:border-red-500/40"
                  required
                />
              </div>
              <div>
                <label className="text-[9px] uppercase tracking-wide text-neutral-600 block mb-1">Senha</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-[#0d0d0d] border border-[#2a2a2a] rounded px-2.5 py-2 text-xs text-neutral-300 outline-none focus:border-red-500/40"
                  required
                />
              </div>
            </>
          ) : (
            <div>
              <p className="text-[10px] text-neutral-500 text-center mb-3">
                Código enviado para o e-mail cadastrado.
              </p>
              <label className="text-[9px] uppercase tracking-wide text-neutral-600 block mb-1">Código de verificação</label>
              <input
                type="text"
                value={challengeCode}
                onChange={(e) => setChallengeCode(e.target.value)}
                placeholder="000000"
                maxLength={6}
                className="w-full bg-[#0d0d0d] border border-[#2a2a2a] rounded px-2.5 py-2 text-xs text-neutral-300 outline-none focus:border-red-500/40 tracking-widest text-center"
                required
                autoFocus
              />
              <button
                type="button"
                onClick={() => { setChallengeAttemptToken(null); setError(null); }}
                className="mt-2 text-[9px] text-neutral-600 hover:text-neutral-400 w-full text-center"
              >
                Voltar
              </button>
            </div>
          )}

          {error && <p className="text-[10px] text-red-400 text-center">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="mt-1 bg-red-500 hover:bg-red-600 disabled:opacity-60 rounded px-3 py-2.5 text-xs font-semibold text-white transition-colors"
          >
            {loading ? "Aguarde..." : challengeAttemptToken ? "Verificar código" : "Entrar no painel"}
          </button>
        </form>
      </div>
    </div>
  );
}
