"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, RefreshCw, WalletCards } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "../../_components/page-header";

export function SubscriptionLoadError({ status }: { status?: number }) {
  const router = useRouter();
  const [isRetrying, startTransition] = useTransition();
  const rateLimited = status === 429;

  function retry() {
    startTransition(() => router.refresh());
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={WalletCards}
        title="Assinatura"
        description="Gerencie seu plano, pagamentos e renovação."
      />

      <Card className="border-amber-500/30 bg-amber-500/5">
        <CardHeader>
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-400">
              <AlertTriangle className="size-5" />
            </div>
            <div>
              <CardTitle className="text-base">
                Não foi possível carregar sua assinatura
              </CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                {rateLimited
                  ? "Recebemos muitas tentativas seguidas. Aguarde alguns segundos e tente novamente."
                  : "O servidor não conseguiu responder agora. Seus dados continuam seguros; tente novamente em instantes."}
              </p>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Button type="button" variant="outline" onClick={retry} disabled={isRetrying}>
            {isRetrying ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            Tentar novamente
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
