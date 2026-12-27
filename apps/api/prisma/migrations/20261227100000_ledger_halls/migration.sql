-- Which hall an expense belongs to (utils/ledgerHalls.ts). NULL is "automatic",
-- so every existing row keeps working and is attributed by the bookings of its time.
ALTER TABLE "DayEvent" ADD COLUMN "hall" TEXT;
ALTER TABLE "ProductExpense" ADD COLUMN "hall" TEXT;
ALTER TABLE "SalaryExpense" ADD COLUMN "hall" TEXT;
ALTER TABLE "AdditionalExpense" ADD COLUMN "hall" TEXT;
ALTER TABLE "ServiceExpense" ADD COLUMN "hall" TEXT;
ALTER TABLE "DayExtraExpense" ADD COLUMN "hall" TEXT;
