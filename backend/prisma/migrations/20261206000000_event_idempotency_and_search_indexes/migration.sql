ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "eventId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "events_eventId_key" ON "events"("eventId");
CREATE INDEX IF NOT EXISTS "players_isBanned_lastSeen_idx" ON "players"("isBanned", "lastSeen");
