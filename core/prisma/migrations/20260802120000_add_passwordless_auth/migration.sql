-- Passwordless authentication keeps legacy password hashes in place while
-- allowing all newly-created users to exist without a password.
ALTER TABLE "User" ALTER COLUMN "password" DROP NOT NULL;

ALTER TABLE "User" ADD COLUMN "normalizedEmail" VARCHAR(255);

-- Cadastros por e-mail ainda nao comprovados usam um subject HMAC sem criar
-- User parcial. Fluxos existentes continuam usando o FK userId.
ALTER TABLE "AuthChallenge" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "AuthChallenge" ADD COLUMN "subjectHash" CHAR(64);
ALTER TABLE "AuthChallenge"
  ADD CONSTRAINT "AuthChallenge_subject_owner_check"
  CHECK (num_nonnulls("userId", "subjectHash") = 1) NOT VALID;
ALTER TABLE "AuthChallenge"
  VALIDATE CONSTRAINT "AuthChallenge_subject_owner_check";

CREATE FUNCTION "sync_user_normalized_email"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW."normalizedEmail" := lower(btrim(NEW."email"));
  RETURN NEW;
END;
$$;

CREATE TRIGGER "User_sync_normalized_email"
BEFORE INSERT OR UPDATE OF "email" ON "User"
FOR EACH ROW
EXECUTE FUNCTION "sync_user_normalized_email"();

DO $$
BEGIN
  IF EXISTS (
    SELECT lower(btrim("email"))
    FROM "User"
    GROUP BY lower(btrim("email"))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot normalize User.email: case-insensitive duplicates exist';
  END IF;
END $$;

UPDATE "User"
SET "normalizedEmail" = lower(btrim("email"))
WHERE "normalizedEmail" IS NULL;

-- O trigger protege inserts/updates de instancias antigas durante o rollout.
-- O SET NOT NULL e a remocao do trigger ficam para uma migracao contract
-- posterior, depois da retirada completa do codigo antigo.

ALTER TYPE "AuthChallengeType" ADD VALUE IF NOT EXISTS 'SOCIAL_LINK';
ALTER TYPE "AuthChallengeType" ADD VALUE IF NOT EXISTS 'EMAIL_CHANGE_CURRENT';
ALTER TYPE "AuthChallengeType" ADD VALUE IF NOT EXISTS 'ACCOUNT_DELETION';

CREATE TYPE "AuthProvider" AS ENUM ('GOOGLE', 'APPLE');

CREATE TABLE "AuthIdentity" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "provider" "AuthProvider" NOT NULL,
  "providerSubject" VARCHAR(255) NOT NULL,
  "providerEmail" VARCHAR(255),
  "emailVerifiedAt" TIMESTAMP(3),
  "isPrivateEmail" BOOLEAN NOT NULL DEFAULT false,
  "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AuthIdentity_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuthSession" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "familyId" VARCHAR(36) NOT NULL,
  "rememberMe" BOOLEAN NOT NULL DEFAULT false,
  "idleExpiresAt" TIMESTAMP(3) NOT NULL,
  "absoluteExpiresAt" TIMESTAMP(3) NOT NULL,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "userAgentHash" CHAR(64),
  "lastIpHash" CHAR(64),
  "browserBindingHash" CHAR(64) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuthRefreshToken" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "tokenHash" CHAR(64) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthRefreshToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AuthIdentity_provider_providerSubject_key"
  ON "AuthIdentity"("provider", "providerSubject");
CREATE INDEX "AuthIdentity_userId_idx" ON "AuthIdentity"("userId");
CREATE INDEX "AuthSession_userId_revokedAt_idx" ON "AuthSession"("userId", "revokedAt");
CREATE INDEX "AuthSession_absoluteExpiresAt_idx" ON "AuthSession"("absoluteExpiresAt");
CREATE UNIQUE INDEX "AuthRefreshToken_tokenHash_key" ON "AuthRefreshToken"("tokenHash");
CREATE INDEX "AuthRefreshToken_sessionId_usedAt_idx" ON "AuthRefreshToken"("sessionId", "usedAt");
CREATE INDEX "AuthRefreshToken_expiresAt_idx" ON "AuthRefreshToken"("expiresAt");

ALTER TABLE "AuthIdentity"
  ADD CONSTRAINT "AuthIdentity_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuthSession"
  ADD CONSTRAINT "AuthSession_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuthRefreshToken"
  ADD CONSTRAINT "AuthRefreshToken_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "AuthSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
