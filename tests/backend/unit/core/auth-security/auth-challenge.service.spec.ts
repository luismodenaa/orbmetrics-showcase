import * as assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createHash, createHmac } from "crypto";
import { AuthChallengeService } from "@orbmetrics/core/auth-security/auth-challenge.service";

const HMAC_KEY = "auth-challenge-test-key-with-at-least-32-bytes";
const previousKey = process.env.AUTH_CHALLENGE_HMAC_KEY;

before(() => {
  process.env.AUTH_CHALLENGE_HMAC_KEY = HMAC_KEY;
});

after(() => {
  if (previousKey === undefined) delete process.env.AUTH_CHALLENGE_HMAC_KEY;
  else process.env.AUTH_CHALLENGE_HMAC_KEY = previousKey;
});

describe("AuthChallengeService", () => {
  it("gera código numérico e persiste somente o HMAC dedicado", async () => {
    let persisted: { codeHash: string } | undefined;
    const service = new AuthChallengeService({
      findLastCreated: async () => null,
      invalidatePending: async () => undefined,
      create: async (data: { codeHash: string }) => {
        persisted = data;
        return {};
      },
    } as never);

    const code = await service.createChallenge("user-1", "LOGIN_CHALLENGE");

    assert.match(code, /^\d{6}$/);
    assert.equal(
      persisted?.codeHash,
      createHmac("sha256", HMAC_KEY)
        .update(`auth-challenge\0LOGIN_CHALLENGE\0user-1\0${code}`)
        .digest("hex"),
    );
    assert.notEqual(
      persisted?.codeHash,
      createHash("sha256").update(code).digest("hex"),
    );
  });

  it("gera challenge de cadastro sem depender de um User persistido", async () => {
    const subjectHash = "b".repeat(64);
    let persisted: { subjectHash?: string; userId?: string; codeHash: string } | undefined;
    const service = new AuthChallengeService({
      findLastCreated: async () => null,
      invalidatePending: async () => undefined,
      create: async (data: {
        subjectHash?: string;
        userId?: string;
        codeHash: string;
      }) => {
        persisted = data;
        return {};
      },
    } as never);

    const code = await service.createSubjectChallenge(
      subjectHash,
      "EMAIL_VERIFICATION",
    );

    assert.equal(persisted?.subjectHash, subjectHash);
    assert.equal(persisted?.userId, undefined);
    assert.equal(
      persisted?.codeHash,
      createHmac("sha256", HMAC_KEY)
        .update(
          `auth-challenge\0EMAIL_VERIFICATION\0subject:${subjectHash}\0${code}`,
        )
        .digest("hex"),
    );
  });

  it("consome atomicamente um código válido", async () => {
    const code = "123456";
    let consumed = false;
    let attempts = 0;
    const service = new AuthChallengeService({
      findLatestActive: async () => ({
        id: "challenge-1",
        userId: "user-1",
        type: "LOGIN_CHALLENGE",
        targetEmail: null,
        codeHash: createHmac("sha256", HMAC_KEY)
          .update(`auth-challenge\0LOGIN_CHALLENGE\0user-1\0${code}`)
          .digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
        attempts: 0,
        maxAttempts: 5,
        usedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      reserveAttempt: async () => {
        if (consumed || attempts >= 5) return false;
        attempts += 1;
        return true;
      },
      consumeIfActive: async () => {
        if (consumed) return false;
        consumed = true;
        return true;
      },
    } as never);

    await service.verifyChallenge("user-1", "LOGIN_CHALLENGE", code);
    await assert.rejects(
      service.verifyChallenge("user-1", "LOGIN_CHALLENGE", code),
      /inválido ou expirado/,
    );
  });

  it("reserva uma única tentativa sem consumir quando o código é inválido", async () => {
    let attemptsReserved = 0;
    const service = new AuthChallengeService({
      findLatestActive: async () => ({
        id: "challenge-1",
        userId: "user-1",
        type: "LOGIN_CHALLENGE",
        targetEmail: null,
        codeHash: createHmac("sha256", HMAC_KEY)
          .update(`auth-challenge\0LOGIN_CHALLENGE\0user-1\0${"123456"}`)
          .digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
        attempts: 0,
        maxAttempts: 5,
        usedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      reserveAttempt: async () => {
        attemptsReserved += 1;
        return true;
      },
    } as never);

    await assert.rejects(
      service.verifyChallenge("user-1", "LOGIN_CHALLENGE", "000000"),
      (error: { getStatus: () => number; message: string; name: string }) => {
        assert.equal(error.name, "UnprocessableEntityException");
        assert.equal(error.getStatus(), 422);
        assert.match(error.message, /Código inválido/);
        return true;
      },
    );
    assert.equal(attemptsReserved, 1);
  });

  it("não valida o mesmo código sob outro usuário ou tipo", async () => {
    const code = "123456";
    const service = new AuthChallengeService({
      findLatestActive: async () => ({
        id: "challenge-1",
        userId: "user-1",
        type: "LOGIN_CHALLENGE",
        targetEmail: null,
        codeHash: createHmac("sha256", HMAC_KEY)
          .update(`auth-challenge\0LOGIN_CHALLENGE\0user-1\0${code}`)
          .digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
        attempts: 0,
        maxAttempts: 5,
        usedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      reserveAttempt: async () => true,
    } as never);

    await assert.rejects(
      service.verifyChallenge("user-2", "LOGIN_CHALLENGE", code),
      /Código inválido/,
    );
  });
});
