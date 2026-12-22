-- Add requester identity to support tickets.
-- userId remains the marketplace owner/account scope; requesterUserId is who opened the ticket.
ALTER TABLE "SupportTicket" ADD COLUMN "requesterUserId" TEXT;

UPDATE "SupportTicket"
SET "requesterUserId" = "userId"
WHERE "requesterUserId" IS NULL;

CREATE INDEX "SupportTicket_requesterUserId_idx" ON "SupportTicket"("requesterUserId");

ALTER TABLE "SupportTicket"
ADD CONSTRAINT "SupportTicket_requesterUserId_fkey"
FOREIGN KEY ("requesterUserId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
