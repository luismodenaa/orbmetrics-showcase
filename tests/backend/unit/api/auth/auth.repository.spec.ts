import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AuthRepository } from "@orbmetrics/api/auth/auth.repository";

function session(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    id: "session-1",
    userId: "user-1",
    familyId: "family-1",
    rememberMe: true,
    idleExpiresAt: new Date(now + 60_000),
    absoluteExpiresAt: new Date(now + 120_000),
    lastSeenAt: new Date(),
    revokedAt: null,
    userAgentHash: null,
    lastIpHash: null,
    browserBindingHash: "browser-hash",
    createdAt: new Date(),
    updatedAt: new Date(),
    user: { id: "user-1", role: "USER" },
    ...overrides,
  };
}

describe("AuthRepository.rotateRefreshToken", () => {
  it("reivindica o token e limita a substituição à expiração absoluta", async () => {
    const currentSession = session();
    let replacementExpiry: Date | undefined;
    const transaction = {
      authRefreshToken: {
        findUnique: async () => ({
          id: "token-1",
          usedAt: null,
          revokedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
          session: currentSession,
        }),
        updateMany: async () => ({ count: 1 }),
        create: async (input: { data: { expiresAt: Date } }) => {
          replacementExpiry = input.data.expiresAt;
        },
      },
      authSession: {
        update: async () => undefined,
        updateMany: async () => ({ count: 1 }),
      },
    };
    const repository = new AuthRepository({
      $transaction: async (operation: (tx: typeof transaction) => unknown) =>
        operation(transaction),
    } as never);

    const result = await repository.rotateRefreshToken({
      currentTokenHash: "a".repeat(64),
      replacementTokenHash: "b".repeat(64),
      replacementExpiresAt: new Date(Date.now() + 600_000),
      nextIdleExpiresAt: new Date(Date.now() + 600_000),
      browserBindingHash: "browser-hash",
    });

    assert.equal(result.status, "rotated");
    assert.equal(
      replacementExpiry?.getTime(),
      currentSession.absoluteExpiresAt.getTime(),
    );
  });

  it("revoga a família quando um refresh token antigo é reutilizado", async () => {
    let sessionRevocations = 0;
    let tokenRevocations = 0;
    const transaction = {
      authRefreshToken: {
        findUnique: async () => ({
          id: "token-1",
          usedAt: new Date(Date.now() - 30_000),
          revokedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
          session: session(),
        }),
        updateMany: async () => {
          tokenRevocations += 1;
          return { count: 1 };
        },
      },
      authSession: {
        updateMany: async () => {
          sessionRevocations += 1;
          return { count: 1 };
        },
      },
    };
    const repository = new AuthRepository({
      $transaction: async (operation: (tx: typeof transaction) => unknown) =>
        operation(transaction),
    } as never);

    const result = await repository.rotateRefreshToken({
      currentTokenHash: "a".repeat(64),
      replacementTokenHash: "b".repeat(64),
      replacementExpiresAt: new Date(Date.now() + 60_000),
      nextIdleExpiresAt: new Date(Date.now() + 60_000),
      browserBindingHash: "browser-hash",
    });

    assert.equal(result.status, "reused");
    assert.equal(sessionRevocations, 1);
    assert.equal(tokenRevocations, 1);
  });

  it("devolve o sucessor para refresh concorrente do mesmo navegador", async () => {
    const currentSession = session({
      browserBindingHash: "browser-hash",
    });
    let revoked = false;
    const transaction = {
      authRefreshToken: {
        findUnique: async (input: { where: { tokenHash: string } }) =>
          input.where.tokenHash === "a".repeat(64)
            ? {
                id: "token-1",
                usedAt: new Date(Date.now() - 1_000),
                revokedAt: null,
                expiresAt: new Date(Date.now() + 60_000),
                session: currentSession,
              }
            : {
                sessionId: currentSession.id,
                usedAt: null,
                revokedAt: null,
                expiresAt: new Date(Date.now() + 60_000),
              },
        updateMany: async () => {
          revoked = true;
          return { count: 1 };
        },
      },
      authSession: {
        updateMany: async () => {
          revoked = true;
          return { count: 1 };
        },
      },
    };
    const repository = new AuthRepository({
      $transaction: async (operation: (tx: typeof transaction) => unknown) =>
        operation(transaction),
    } as never);

    const result = await repository.rotateRefreshToken({
      currentTokenHash: "a".repeat(64),
      replacementTokenHash: "b".repeat(64),
      replacementExpiresAt: new Date(Date.now() + 60_000),
      nextIdleExpiresAt: new Date(Date.now() + 60_000),
      browserBindingHash: "browser-hash",
    });

    assert.equal(result.status, "concurrent");
    assert.equal(revoked, false);
  });

  it("revoga a família no replay imediato vindo de outro navegador", async () => {
    let revoked = false;
    const transaction = {
      authRefreshToken: {
        findUnique: async () => ({
          id: "token-1",
          usedAt: new Date(Date.now() - 1_000),
          revokedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
          session: session({ browserBindingHash: "victim-browser" }),
        }),
        updateMany: async () => {
          revoked = true;
          return { count: 1 };
        },
      },
      authSession: {
        updateMany: async () => {
          revoked = true;
          return { count: 1 };
        },
      },
    };
    const repository = new AuthRepository({
      $transaction: async (operation: (tx: typeof transaction) => unknown) =>
        operation(transaction),
    } as never);

    const result = await repository.rotateRefreshToken({
      currentTokenHash: "a".repeat(64),
      replacementTokenHash: "b".repeat(64),
      replacementExpiresAt: new Date(Date.now() + 60_000),
      nextIdleExpiresAt: new Date(Date.now() + 60_000),
      browserBindingHash: "attacker-browser",
    });

    assert.equal(result.status, "reused");
    assert.equal(revoked, true);
  });
});
