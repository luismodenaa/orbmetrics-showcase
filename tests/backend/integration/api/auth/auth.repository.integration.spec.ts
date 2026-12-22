import * as assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { AuthRepository } from "@orbmetrics/api/auth/auth.repository";
import { AuthService } from "@orbmetrics/api/auth/auth.service";

const integrationDatabaseUrl = process.env.TEST_DATABASE_URL!;
const previousHmacKey = process.env.AUTH_CHALLENGE_HMAC_KEY;
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: integrationDatabaseUrl }),
});

describe("AuthRepository refresh reuse (PostgreSQL)", () => {
  beforeEach(async () => {
    await prisma.user.deleteMany({
      where: { id: { startsWith: "refresh-integration-" } },
    });
  });

  after(async () => {
    await prisma.$disconnect();
    if (previousHmacKey === undefined) {
      delete process.env.AUTH_CHALLENGE_HMAC_KEY;
    } else {
      process.env.AUTH_CHALLENGE_HMAC_KEY = previousHmacKey;
    }
  });

  it("mantém o sucessor válido sob refresh concorrente e revoga outro navegador", async () => {
    process.env.AUTH_CHALLENGE_HMAC_KEY =
      "refresh-integration-hmac-key-with-at-least-32-bytes";
    const suffix = randomUUID();
    const userId = `refresh-integration-${suffix}`;
    const email = `${suffix}@integration.test`;
    const currentToken = `${randomUUID()}${randomUUID()}`;
    const currentTokenHash = createHash("sha256")
      .update(currentToken)
      .digest("hex");
    const sessionBinding = `${randomUUID()}${randomUUID()}`;
    const browserBindingHash = createHash("sha256")
      .update(sessionBinding)
      .digest("hex");
    await prisma!.user.create({
      data: { id: userId, email, normalizedEmail: email, name: "Refresh" },
    });
    const session = await prisma!.authSession.create({
      data: {
        userId,
        familyId: randomUUID(),
        rememberMe: true,
        idleExpiresAt: new Date(Date.now() + 60_000),
        absoluteExpiresAt: new Date(Date.now() + 120_000),
        userAgentHash: "a".repeat(64),
        lastIpHash: "b".repeat(64),
        browserBindingHash,
        refreshTokens: {
          create: {
            tokenHash: currentTokenHash,
            expiresAt: new Date(Date.now() + 60_000),
          },
        },
      },
    });
    const repository = new AuthRepository(prisma as never);
    const service = new AuthService(
      {} as never,
      repository,
      {} as never,
      { sign: () => "access-token" } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const context = { ip: "next-container", userAgent: "axios" };

    const [first, second] = await Promise.all([
      service.refreshSession(
        { refreshToken: currentToken, sessionBinding },
        context,
      ),
      service.refreshSession(
        { refreshToken: currentToken, sessionBinding },
        context,
      ),
    ]);
    assert.equal(first.refreshToken, second.refreshToken);
    const replacementHash = createHash("sha256")
      .update(first.refreshToken)
      .digest("hex");

    const [persistedSession, replacement] = await Promise.all([
      prisma!.authSession.findUniqueOrThrow({ where: { id: session.id } }),
      prisma!.authRefreshToken.findUniqueOrThrow({
        where: { tokenHash: replacementHash },
      }),
    ]);
    assert.equal(persistedSession.revokedAt, null);
    assert.equal(replacement.revokedAt, null);
    assert.equal(
      await repository.isSessionActive(session.id, userId, new Date()),
      true,
    );

    await assert.rejects(
      service.refreshSession(
        {
          refreshToken: currentToken,
          sessionBinding: `${randomUUID()}${randomUUID()}`,
        },
        context,
      ),
      /Sessão inválida ou expirada/,
    );
    const revokedSession = await prisma!.authSession.findUniqueOrThrow({
      where: { id: session.id },
    });
    assert.ok(revokedSession.revokedAt);
    assert.equal(
      await repository.isSessionActive(session.id, userId, new Date()),
      false,
    );
  });
});
