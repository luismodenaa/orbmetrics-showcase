import type { AuthChallenge, AuthChallengeType } from "@prisma/client";

export type { AuthChallenge };

export type AuthChallengeSubject =
  | { userId: string; subjectHash?: never }
  | { userId?: never; subjectHash: string };

export type CreateAuthChallengeData = AuthChallengeSubject & {
  type: AuthChallengeType;
  targetEmail?: string | null;
  codeHash: string;
  expiresAt: Date;
};

export interface IAuthChallengeRepository {
  create(data: CreateAuthChallengeData): Promise<AuthChallenge>;
  findLatestActive(
    subject: AuthChallengeSubject,
    type: AuthChallengeType,
  ): Promise<AuthChallenge | null>;
  findLastCreated(
    subject: AuthChallengeSubject,
    type: AuthChallengeType,
    since: Date,
  ): Promise<AuthChallenge | null>;
  reserveAttempt(id: string): Promise<boolean>;
  consumeIfActive(id: string): Promise<boolean>;
  invalidatePending(
    subject: AuthChallengeSubject,
    type: AuthChallengeType,
  ): Promise<void>;
}
