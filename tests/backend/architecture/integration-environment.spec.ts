import * as assert from "node:assert/strict";
import { describe, it } from "node:test";

const { assertIntegrationEnvironment } = require("../../integration-environment.cjs") as {
  assertIntegrationEnvironment(environment: NodeJS.ProcessEnv): {
    databaseUrl: string;
    redisUrl: string;
  };
};

describe("ambiente de integração", () => {
  it("aceita somente PostgreSQL de teste e Redis explícitos", () => {
    const result = assertIntegrationEnvironment({
      TEST_DATABASE_URL:
        "postgresql://user:secret@localhost:5435/orbmetrics_test?schema=public",
      TEST_REDIS_URL: "redis://localhost:6381/15",
    });

    assert.equal(result.databaseUrl.includes("orbmetrics_test"), true);
    assert.equal(result.redisUrl, "redis://localhost:6381/15");
  });

  it("recusa banco sem identidade de teste", () => {
    assert.throws(
      () =>
        assertIntegrationEnvironment({
          TEST_DATABASE_URL:
            "postgresql://user:secret@production:5432/orbmetrics",
          TEST_REDIS_URL: "redis://production:6379/0",
        }),
      /nome do banco precisa conter "test"/,
    );
  });

  it("falha cedo quando uma dependência está ausente", () => {
    assert.throws(
      () =>
        assertIntegrationEnvironment({
          TEST_DATABASE_URL:
            "postgresql://user:secret@localhost:5435/orbmetrics_test",
        }),
      /TEST_REDIS_URL é obrigatória/,
    );
  });
});
