"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuthStore } from "@/store/auth.store";
import { AuthShowcasePanel } from "@/components/auth/auth-showcase-panel";
import { AuthStatusMessage } from "@/components/auth/auth-status-message";

const schema = z.object({
  code: z.string().length(6, "O código deve ter 6 dígitos").regex(/^\d+$/, "Apenas números"),
});

export default function LinkAccountPage() {
  const router = useRouter();
  const setUser = useAuthStore((state) => state.setUser);
  const [meta, setMeta] = useState<{ provider: string; maskedEmail: string } | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { code: "" },
  });

  useEffect(() => {
    fetch("/api/auth/oauth/link", { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error();
        setMeta(data);
      })
      .catch(() => router.replace("/login?oauth_error=expired"));
  }, [router]);

  async function submit(data: z.infer<typeof schema>) {
    setServerError(null);
    try {
      const response = await fetch("/api/auth/oauth/link/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await response.json();
      if (!response.ok) {
        setServerError(result.message ?? result.error ?? "Código inválido ou expirado.");
        return;
      }
      setUser(result.user);
      router.push(result.next ?? "/dashboard");
    } catch {
      setServerError("Erro de conexão. Tente novamente.");
    }
  }

  if (!meta) return (
    <>
      <div className="orb-auth-panel flex min-w-0 flex-1 items-center justify-center lg:flex-[0_0_50%]"><Loader2 className="size-5 animate-spin text-white/42" aria-label="Carregando vínculo" /></div>
      <AuthShowcasePanel />
    </>
  );
  const provider = meta.provider === "apple" ? "Apple" : "Google";
  return (
    <>
      <main className="orb-auth-panel relative flex min-w-0 flex-1 flex-col px-5 py-12 sm:px-10 lg:flex-[0_0_50%] lg:px-16 lg:py-16 xl:px-20">
        <div className="orb-auth-form mx-auto w-full max-w-[420px]">
          <div className="mb-5 flex size-12 items-center justify-center rounded-2xl border border-violet-300/15 bg-violet-300/[0.08]"><Link2 className="size-5 text-violet-300" aria-hidden /></div>
          <h1 className="mb-2 text-3xl font-semibold tracking-[-0.04em] text-white">Conectar {provider}</h1>
          <p className="mb-8 text-sm leading-6 text-white/48">Encontramos uma conta existente. Digite o código enviado para <span className="font-medium text-white/82">{meta.maskedEmail}</span>.</p>
          <form onSubmit={form.handleSubmit(submit)} className="space-y-5">
            {serverError && <AuthStatusMessage>{serverError}</AuthStatusMessage>}
            <div className="space-y-1.5">
              <Label htmlFor="linkCode" className="text-white/72">Código de confirmação</Label>
              <Input id="linkCode" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" className="text-center text-lg tracking-widest" autoFocus {...form.register("code")} />
              {form.formState.errors.code && <p className="text-xs text-destructive">{form.formState.errors.code.message}</p>}
            </div>
            <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting && <Loader2 className="mr-2 size-4 animate-spin" />}Conectar e entrar</Button>
          </form>
          <AuthStatusMessage tone="info" className="mt-5 text-xs">O vínculo só é criado depois da confirmação. Nenhuma conta é mesclada apenas pelo e-mail.</AuthStatusMessage>
        </div>
      </main>
      <AuthShowcasePanel />
    </>
  );
}
