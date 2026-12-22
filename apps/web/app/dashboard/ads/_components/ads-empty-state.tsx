import { Megaphone } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

export function AdsEmptyState() {
  return (
    <Card>
      <CardContent className="flex flex-col items-center justify-center py-16 gap-3">
        <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
          <Megaphone className="w-6 h-6 text-muted-foreground" />
        </div>
        <p className="text-base font-semibold text-foreground">Nenhuma campanha ativa encontrada</p>
        <p className="text-sm text-muted-foreground text-center max-w-xs">
          Configure Product Ads no marketplace conectado para visualizar suas métricas de publicidade aqui.
        </p>
      </CardContent>
    </Card>
  );
}
