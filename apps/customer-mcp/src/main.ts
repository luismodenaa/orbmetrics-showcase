import { startCustomerMcp } from "./bootstrap/start-customer-mcp";

export { startCustomerMcp };

if (require.main === module) {
  void startCustomerMcp().catch(() => {
    process.stderr.write("Customer MCP startup failed\n");
    process.exitCode = 1;
  });
}
