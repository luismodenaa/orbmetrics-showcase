"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export function LogoutRedirect({ to }: { to: string }) {
  const router = useRouter();

  useEffect(() => {
    void fetch("/api/auth/logout", { method: "POST" }).finally(() => {
      router.replace(to);
    });
  }, [router, to]);

  return (
    <div className="flex min-h-[50vh] items-center justify-center px-6">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Sessão encerrada. Redirecionando…
      </p>
    </div>
  );
}
