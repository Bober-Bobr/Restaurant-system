-- Who created a booking, who took each payment, who changed what.
ALTER TABLE "Event" ADD COLUMN "createdBy" TEXT;
ALTER TABLE "Event" ADD COLUMN "createdById" TEXT;
ALTER TABLE "Event" ADD COLUMN "lastChangedBy" TEXT;
ALTER TABLE "Event" ADD COLUMN "lastChangedAt" TIMESTAMP(3);
ALTER TABLE "EventPayment" ADD COLUMN "createdBy" TEXT;

CREATE TABLE "EventActivity" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "actor" TEXT,
    "actorRole" TEXT,
    "amountCents" BIGINT,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EventActivity_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EventActivity_eventId_createdAt_idx" ON "EventActivity"("eventId", "createdAt");
ALTER TABLE "EventActivity" ADD CONSTRAINT "EventActivity_eventId_fkey"
  FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- What is already on the books, so an older booking's history is not empty.
-- Names were never recorded for bookings and payments (they stay NULL and the
-- page says so); changes to a total did carry one.
INSERT INTO "EventActivity" ("id", "eventId", "kind", "createdAt")
  SELECT gen_random_uuid()::text, "id", 'CREATED', "createdAt" FROM "Event";
INSERT INTO "EventActivity" ("id", "eventId", "kind", "amountCents", "createdAt")
  SELECT gen_random_uuid()::text, "eventId", 'PAYMENT', "amountCents", "createdAt" FROM "EventPayment";
INSERT INTO "EventActivity" ("id", "eventId", "kind", "actor", "amountCents", "detail", "createdAt")
  SELECT gen_random_uuid()::text, "eventId", 'TOTAL_CHANGED', "createdBy", "amountCents",
         jsonb_build_object('comment', "comment"), "createdAt" FROM "EventAdjustment";
UPDATE "Event" e SET "lastChangedBy" = a."createdBy", "lastChangedAt" = a."createdAt"
  FROM (SELECT DISTINCT ON ("eventId") "eventId", "createdBy", "createdAt"
        FROM "EventAdjustment" ORDER BY "eventId", "createdAt" DESC) a
  WHERE a."eventId" = e."id";
