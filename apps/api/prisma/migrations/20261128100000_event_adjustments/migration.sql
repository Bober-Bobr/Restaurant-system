-- Invoice total adjustments (up or down), each with a comment and the total
-- before and after. See EventAdjustment in schema.prisma.
CREATE TABLE "EventAdjustment" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "amountCents" BIGINT NOT NULL,
    "previousTotalCents" BIGINT NOT NULL,
    "newTotalCents" BIGINT NOT NULL,
    "comment" TEXT NOT NULL,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventAdjustment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EventAdjustment_eventId_idx" ON "EventAdjustment"("eventId");

ALTER TABLE "EventAdjustment" ADD CONSTRAINT "EventAdjustment_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
