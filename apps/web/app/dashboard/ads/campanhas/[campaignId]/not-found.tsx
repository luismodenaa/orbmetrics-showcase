import Link from "next/link";
import { ArrowLeft, SearchX } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

const backLinkClassName =
  "mt-6 inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-primary px-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/80 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

export default function CampaignNotFound() {
  return (
    <Card>
      <CardContent className="flex min-h-80 flex-col items-center justify-center px-6 py-12 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <SearchX className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-xl font-semibold text-foreground">
          Campanha não encontrada
        </h1>
        <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
          Esta campanha não existe nas contas disponíveis para o seu usuário ou
          deixou de fazer parte do escopo selecionado.
        </p>
        <Link
          href="/dashboard/ads/campanhas"
          className={backLinkClassName}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Voltar para campanhas
        </Link>
      </CardContent>
    </Card>
  );
}
