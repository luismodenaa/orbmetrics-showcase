import * as assert from "node:assert/strict";
import { after, beforeEach, describe, it } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { AuthChallengeRepository } from "@orbmetrics/core/auth-security/auth-challenge.repository";

const integrationDatabaseUrl = process.env.TEST_DATABASE_URL!;
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: integrationDatabaseUrl }),
});

describe(
  "AuthChallengeRepository (PostgreSQL)",
  () => {
    beforeEach(async () => {
      await prisma.authChallenge.deleteMany({
        where: { userId: { startsWith: "auth-concurrency-" } },
      });
      await prisma.user.deleteMany({
        where: { id: { startsWith: "auth-concurrency-" } },
      });
    });

    after(async () => {
      await prisma.$disconnect();
    });

    it("reserva no máximo maxAttempts sob verificações paralelas", async () => {
      const suffix = randomUUID();
      const userId = `auth-concurrency-${suffix}`;
      const challengeId = `challenge-${suffix}`;
      await prisma!.user.create({
        data: {
          id: userId,
          email: `${suffix}@integration.test`,
          normalizedEmail: `${suffix}@integration.test`,
          name: "Auth concurrency",
          password: null,
        },
      });
      await prisma!.authChallenge.create({
        data: {
          id: challengeId,
          userId,
          type: "LOGIN_CHALLENGE",
          codeHash: "a".repeat(64),
          expiresAt: new Date(Date.now() + 60_000),
          maxAttempts: 5,
        },
      });

      const repository = new AuthChallengeRepository(prisma as never);
      const reservations = await Promise.all(
        Array.from({ length: 100 }, () => repository.reserveAttempt(challengeId)),
      );
      const persisted = await prisma!.authChallenge.findUniqueOrThrow({
        where: { id: challengeId },
      });

      assert.equal(reservations.filter(Boolean).length, 5);
      assert.equal(persisted.attempts, 5);
      assert.equal(await repository.reserveAttempt(challengeId), false);
    });
  },
);
