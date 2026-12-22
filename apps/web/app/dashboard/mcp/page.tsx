import { PageHeader } from "../_components/page-header";
import { CustomerMcpSettings } from "./_components/customer-mcp-settings";

export default function CustomerMcpPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        title="Conexões MCP"
        description="Autorize clientes de IA a consultar os dados das contas que você escolher."
      />
      <CustomerMcpSettings />
    </div>
  );
}
