import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readCustomerMcpConfig } from "@orbmetrics/customer-mcp/bootstrap/customer-mcp.config";

const base = {
  CUSTOMER_MCP_DATABASE_URL: "postgresql://synthetic:synthetic@127.0.0.1:5432/synthetic",
  CUSTOMER_MCP_ALLOWED_HOSTS: " MCP.Example.test, localhost ",
};

describe("readCustomerMcpConfig", () => {
  it("uses safe defaults and normalizes lists", () => {
    assert.deepEqual(readCustomerMcpConfig(base), {
      port: 3345,
      bindAddress: "127.0.0.1",
      allowedHosts: ["mcp.example.test", "localhost"],
      allowedOrigins: [],
      trustedProxyCidrs: [],
    });
  });

  it("accepts an explicit bind address, port and origins", () => {
    const config = readCustomerMcpConfig({
      ...base,
      CUSTOMER_MCP_PORT: "4000",
      CUSTOMER_MCP_BIND_ADDRESS: " 0.0.0.0 ",
      CUSTOMER_MCP_ALLOWED_ORIGINS: "https://app.example.test",
    });
    assert.equal(config.port, 4000);
    assert.equal(config.bindAddress, "0.0.0.0");
    assert.deepEqual(config.allowedOrigins, ["https://app.example.test"]);
  });

  it("fails before opening anything when required values are missing or invalid", () => {
    assert.throws(() => readCustomerMcpConfig({ ...base, CUSTOMER_MCP_PORT: "80" }), /port/);
    assert.throws(() => readCustomerMcpConfig({ ...base, CUSTOMER_MCP_PORT: "abc" }), /port/);
    assert.throws(() => readCustomerMcpConfig({ ...base, CUSTOMER_MCP_ALLOWED_HOSTS: "" }), /ALLOWED_HOSTS/);
    assert.throws(() => readCustomerMcpConfig({ CUSTOMER_MCP_ALLOWED_HOSTS: "a" }), /DATABASE_URL/);
  });

  it("accepts only explicit, bounded trusted proxy addresses", () => {
    assert.deepEqual(
      readCustomerMcpConfig({ ...base, CUSTOMER_MCP_TRUSTED_PROXY_CIDRS: "127.0.0.1/32, 2001:db8::1/128" })
        .trustedProxyCidrs,
      ["127.0.0.1/32", "2001:db8::1/128"],
    );
    for (const value of ["true", "*", "0.0.0.0/0", "::/0", "10.0.0.0/8", "not-an-ip", "127.0.0.1/33", "127.0.0.1/32,"]) {
      assert.throws(
        () => readCustomerMcpConfig({ ...base, CUSTOMER_MCP_TRUSTED_PROXY_CIDRS: value }),
        /TRUSTED_PROXY_CIDRS/,
        `rejects ${value}`,
      );
    }
  });
});
