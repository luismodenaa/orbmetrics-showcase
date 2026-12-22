import {
  Injectable,
  HttpException,
  HttpStatus,
  UnprocessableEntityException,
} from "@nestjs/common";
import * as crypto from "crypto";
import type { AuthChallenge, AuthChallengeType } from "@prisma/client";
import { AuthChallengeRepository } from "./auth-challenge.repository";
import type {
  AuthChallengeSubject,
} from "./interfaces/i-auth-challenge.repository";
import type {
  CreateAuthChallengeOptions,
  IAuthChallengeService,
  VerifiedAuthChallenge,
} from "./interfaces/i-auth-challenge.service";

const CODE_LENGTH = 6;
const CODE_EXPIRY_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 60;
const DEVELOPMENT_EPHEMERAL_HMAC_KEY = crypto.randomBytes(32);

function generateNumericCode(): string {
  const max = 10 ** CODE_LENGTH;
  const num = crypto.randomInt(0, max);
  return num.toString().padStart(CODE_LENGTH, "0");
}

function hashCode(
  subject: string,
  type: AuthChallengeType,
  code: string,
): string {
  const pepper = process.env.AUTH_CHALLENGE_HMAC_KEY;
  const domainSeparatedValue = `auth-challenge\0${type}\0${subject}\0${code}`;
  if (!pepper && process.env.NODE_ENV !== "production") {
    return crypto
      .createHmac("sha256", DEVELOPMENT_EPHEMERAL_HMAC_KEY)
      .update(domainSeparatedValue, "utf8")
      .digest("hex");
  }
  if (!pepper || Buffer.byteLength(pepper, "utf8") < 32) {
    throw new Error(
      "AUTH_CHALLENGE_HMAC_KEY deve conter pelo menos 32 bytes",
    );
  }
  return crypto
    .createHmac("sha256", pepper)
    .update(domainSeparatedValue, "utf8")
    .digest("hex");
}

function hashesMatch(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "hex");
  const rightBuffer = Buffer.from(right, "hex");
  return (
    leftBuffer.length === rightBuffer.length &&
    leftBuffer.length > 0 &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer)
  );
}

@Injectable()
export class AuthChallengeService implements IAuthChallengeService {
  constructor(
    private readonly authChallengeRepository: AuthChallengeRepository,
  ) {}

  async createChallenge(
    userId: string,
    type: AuthChallengeType,
    options?: CreateAuthChallengeOptions,
  ): Promise<string> {
    return this.createForSubject({ userId }, userId, type, options);
  }

  async createSubjectChallenge(
    subjectHash: string,
    type: AuthChallengeType,
    options?: CreateAuthChallengeOptions,
  ): Promise<string> {
    return this.createForSubject(
      { subjectHash },
      `subject:${subjectHash}`,
      type,
      options,
    );
  }

  private async createForSubject(
    subject: AuthChallengeSubject,
    hashSubject: string,
    type: AuthChallengeType,
    options?: CreateAuthChallengeOptions,
  ): Promise<string> {
    // Enforce cooldown to prevent spam
    const cooldownSince = new Date(
      Date.now() - RESEND_COOLDOWN_SECONDS * 1000,
    );
    const recent = await this.authChallengeRepository.findLastCreated(
      subject,
      type,
      cooldownSince,
    );

    if (recent) {
      throw new HttpException(
        "Aguarde antes de solicitar um novo código",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Invalidate any previous pending challenges for this user+type
    await this.authChallengeRepository.invalidatePending(subject, type);

    const code = generateNumericCode();
    const codeHash = hashCode(hashSubject, type, code);
    const expiresAt = new Date(Date.now() + CODE_EXPIRY_MINUTES * 60 * 1000);

    await this.authChallengeRepository.create({
      ...subject,
      type,
      targetEmail: options?.targetEmail ?? null,
      codeHash,
      expiresAt,
    });

    return code;
  }

  async verifyChallenge(
    userId: string,
    type: AuthChallengeType,
    code: string,
  ): Promise<VerifiedAuthChallenge> {
    return this.verifyForSubject({ userId }, userId, type, code);
  }

  async verifySubjectChallenge(
    subjectHash: string,
    type: AuthChallengeType,
    code: string,
  ): Promise<VerifiedAuthChallenge> {
    return this.verifyForSubject(
      { subjectHash },
      `subject:${subjectHash}`,
      type,
      code,
    );
  }

  private async verifyForSubject(
    subject: AuthChallengeSubject,
    hashSubject: string,
    type: AuthChallengeType,
    code: string,
  ): Promise<VerifiedAuthChallenge> {
    const challenge = await this.authChallengeRepository.findLatestActive(
      subject,
      type,
    );

    if (!challenge) {
      throw new UnprocessableEntityException("Código inválido ou expirado");
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      throw new UnprocessableEntityException(
        "Número máximo de tentativas atingido. Solicite um novo código.",
      );
    }

    const attemptReserved =
      await this.authChallengeRepository.reserveAttempt(challenge.id);
    if (!attemptReserved) {
      throw new UnprocessableEntityException(
        "Código inválido ou expirado. Solicite um novo código.",
      );
    }

    const inputHash = hashCode(hashSubject, type, code);

    if (!hashesMatch(inputHash, challenge.codeHash)) {
      throw new UnprocessableEntityException("Código inválido");
    }

    const consumed =
      await this.authChallengeRepository.consumeIfActive(challenge.id);
    if (!consumed) {
      throw new UnprocessableEntityException("Código inválido ou expirado");
    }

    const challengeWithTargetEmail = challenge as AuthChallenge & {
      targetEmail?: string | null;
    };

    return {
      id: challenge.id,
      targetEmail: challengeWithTargetEmail.targetEmail ?? null,
    };
  }

}
