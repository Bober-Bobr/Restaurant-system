-- The Small Banquets hostess: calendar, table packages, new bookings.
-- On its own, like the other role migrations: a new enum value cannot be used
-- in the transaction that adds it.
ALTER TYPE "AdminRole" ADD VALUE IF NOT EXISTS 'HOSTESS';
