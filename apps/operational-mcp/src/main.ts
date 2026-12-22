import { startOperationalMcp } from "./bootstrap/start-operational-mcp";

export { startOperationalMcp };

if (require.main === module) {
  void startOperationalMcp().catch(() => {
    process.stderr.write("Operational MCP startup failed\n");
    process.exitCode = 1;
  });
}
