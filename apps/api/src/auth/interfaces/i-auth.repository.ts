import type {
  AuthIdentity,
  AuthProvider,
  User,
} from "@prisma/client";
import type { TrialRegistrationData } from "../../users/interfaces/i-users.repository";

export const AUTH_REPOSITORY = Symbol("AUTH_REPOSITORY");

export type ExternalIdentityInput = {
  provider: AuthProvider;
  providerSubject: string;
  providerEmail: string | null;
  emailVerified: boolean;
  isPrivateEmail: boolean;
};

export type PasswordlessUserInput = {
  name: string;
  email: string;
  phoneNumber?: string | null;
  timezone?: string;
};

export type SessionCreationInput = {
  userId: string;
  familyId: string;
  rememberMe: boolean;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  refreshTokenHash: string;
  refreshTokenExpiresAt: Date;
  browserBindingHash: string;
  userAgentHash?: string;
  ipHash?: string;
};

export type RotatedSession = {
  status: "rotated" | "concurrent";
  sessionId: string;
  rememberMe: boolean;
  absoluteExpiresAt: Date;
  user: User;
};

export type RefreshRotationResult =
  | RotatedSession
  | { status: "invalid" | "reused" | "retry" };

export interface IAuthRepository {
  findIdentity(
    provider: AuthProvider,
    providerSubject: string,
  ): Promise<(AuthIdentity & { user: User }) | null>;
  touchIdentity(id: string): Promise<void>;
  linkIdentity(
    userId: string,
    identity: ExternalIdentityInput,
  ): Promise<AuthIdentity>;
  createUserWithTrialAndIdentity(
    data: PasswordlessUserInput,
    trial: TrialRegistrationData,
    identity: ExternalIdentityInput,
  ): Promise<User>;
  completeUnverifiedUserWithTrialAndIdentity(
    userId: string,
    data: Omit<PasswordlessUserInput, "email">,
    trial: TrialRegistrationData,
    identity: ExternalIdentityInput,
  ): Promise<User>;
  createSession(input: SessionCreationInput): Promise<string>;
  rotateRefreshToken(input: {
    currentTokenHash: string;
    replacementTokenHash: string;
    replacementExpiresAt: Date;
    nextIdleExpiresAt: Date;
    browserBindingHash: string;
    ipHash?: string;
    userAgentHash?: string;
  }): Promise<RefreshRotationResult>;
  revokeByRefreshTokenHash(tokenHash: string): Promise<void>;
  isSessionActive(sessionId: string, userId: string, now: Date): Promise<boolean>;
}
