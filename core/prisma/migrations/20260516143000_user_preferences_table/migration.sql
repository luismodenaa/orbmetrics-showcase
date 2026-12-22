-- Centralização das parametrizações do usuário (digest + futuros campos)
CREATE TABLE "UserPreferences" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "salesDigestMorningEnabled" BOOLEAN NOT NULL DEFAULT false,
    "salesDigestEveningEnabled" BOOLEAN NOT NULL DEFAULT false,
    "salesDigestMorningLocalTime" VARCHAR(5) NOT NULL DEFAULT '08:00',
    "salesDigestEveningLocalTime" VARCHAR(5) NOT NULL DEFAULT '20:00',
    "salesDigestLastMorningSentFor" VARCHAR(10),
    "salesDigestLastEveningSentFor" VARCHAR(10),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserPreferences_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserPreferences_userId_key" ON "UserPreferences"("userId");

ALTER TABLE "UserPreferences" ADD CONSTRAINT "UserPreferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Uma linha por usuário existente (defaults do schema); novos usuários ganham linha via create aninhado na API/core.
INSERT INTO "UserPreferences" ("id", "userId", "createdAt", "updatedAt")
SELECT
    md5(random()::text || clock_timestamp()::text || u."id"),
    u."id",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "User" u;
