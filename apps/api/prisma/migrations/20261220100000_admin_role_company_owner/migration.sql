-- Company Owner: sees every restaurant, read-only, and keeps private notes.
--
-- On its own for the same reason as the SMALL_KITCHEN migration: a new enum
-- value may not be USED in the transaction that adds it.
ALTER TYPE "AdminRole" ADD VALUE IF NOT EXISTS 'COMPANY_OWNER';
