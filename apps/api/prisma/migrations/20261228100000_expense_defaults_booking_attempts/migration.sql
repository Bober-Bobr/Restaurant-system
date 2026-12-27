-- Default expenses: what a department starts a new day with (expense.service.ts).
ALTER TABLE "DayEvent" ADD COLUMN "defaultsAt" TIMESTAMP(3);

CREATE TABLE "ExpenseDefault" (
    "id" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ExpenseDefault_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ExpenseDefault_managerId_type_key" ON "ExpenseDefault"("managerId", "type");
ALTER TABLE "ExpenseDefault" ADD CONSTRAINT "ExpenseDefault_managerId_fkey"
    FOREIGN KEY ("managerId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Bookings that were begun: never finished, or deleted afterwards (utils/bookingAttempts.ts).
CREATE TABLE "BookingAttempt" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "section" TEXT NOT NULL DEFAULT 'BANQUET',
    "source" TEXT NOT NULL,
    "step" TEXT,
    "customerName" TEXT,
    "customerPhone" TEXT,
    "eventDate" TIMESTAMP(3),
    "startedBy" TEXT,
    "eventId" TEXT,
    "eventNumber" INTEGER,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BookingAttempt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BookingAttempt_eventId_key" ON "BookingAttempt"("eventId");
CREATE INDEX "BookingAttempt_restaurantId_createdAt_idx" ON "BookingAttempt"("restaurantId", "createdAt");
ALTER TABLE "BookingAttempt" ADD CONSTRAINT "BookingAttempt_restaurantId_fkey"
    FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
