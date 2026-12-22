import type { AuthChallengeType } from "@prisma/client";

export type CreateAuthChallengeOptions = {
  targetEmail?: string;
};

export type VerifiedAuthChallenge = {
  id: string;
  targetEmail?: string | null;
};

export interface IAuthChallengeService {
  /**
   * Generates a 6-digit code, hashes it, persists the challenge, and returns the plain code.
   * Enforces a 60-second cooldown between consecutive challenges for the same user+type.
   * Invalidates any previous pending challenges before creating a new one.
   */
  createChallenge(
    userId: string,
    type: AuthChallengeType,
    options?: CreateAuthChallengeOptions,
  ): Promise<string>;

  createSubjectChallenge(
    subjectHash: string,
    type: AuthChallengeType,
    options?: CreateAuthChallengeOptions,
  ): Promise<string>;

  /**
   * Validates the plain code against the stored hash.
   * Atomically reserves one of the bounded attempts before validating the code.
   * Marks the challenge as used on success and throws 422 on invalid input.
   */
  verifyChallenge(
    userId: string,
    type: AuthChallengeType,
    code: string,
  ): Promise<VerifiedAuthChallenge>;

  verifySubjectChallenge(
    subjectHash: string,
    type: AuthChallengeType,
    code: string,
  ): Promise<VerifiedAuthChallenge>;
}
