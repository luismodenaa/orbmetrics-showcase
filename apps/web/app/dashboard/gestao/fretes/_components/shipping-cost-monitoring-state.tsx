import {
  CircleAlert,
  PackageSearch,
  RefreshCw,
  Store,
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface StateShellProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

function StateShell({
  icon,
  title,
  description,
  action,
}: StateShellProps) {
  return (
    <div className="flex min-h-64 flex-col items-center justify-center px-4 py-12 text-center">
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        {icon}
      </div>
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-muted-foreground">
        {description}
      </p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ShippingCostMonitoringErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <StateShell
      icon={<CircleAlert className="h-5 w-5" />}
      title="Não foi possível carregar o monitoramento"
      description={message}
      action={
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Tentar novamente
        </Button>
      }
    />
  );
}

export function ShippingCostMonitoringUnsupportedState() {
  return (
    <StateShell
      icon={<Store className="h-5 w-5" />}
      title="Monitoramento ainda não disponível"
      description="Nesta primeira versão, a confirmação do custo real de frete está disponível para contas do Mercado Livre. Troque o marketplace ou selecione uma conta compatível."
    />
  );
}

export function ShippingCostMonitoringWarmingState() {
  return (
    <StateShell
      icon={<PackageSearch className="h-5 w-5" />}
      title="Aprendendo o custo habitual dos anúncios"
      description="A OrbMetrics está reunindo vendas elegíveis para formar uma referência confiável. Assim que houver amostra suficiente, as mudanças aparecerão aqui automaticamente."
    />
  );
}

export function ShippingCostMonitoringEmptyState() {
  return (
    <StateShell
      icon={<PackageSearch className="h-5 w-5" />}
      title="Nenhuma alteração encontrada"
      description="Não existem mudanças de frete com os filtros atuais. Amplie o período ou remova filtros para consultar outros eventos."
    />
  );
}
