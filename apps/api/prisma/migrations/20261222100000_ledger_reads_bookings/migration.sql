-- The expense ledger now READS each booking's invoice instead of keeping a copy
-- of it (utils/ledgerBookings.ts), and what is stored on a department is added to
-- the bookings: guests who came without one. So the copies have to go, or every
-- past booking would be counted twice.
--
-- A department = one manager's day and sitting, in Tashkent time (UTC+5), the
-- way the copy was filed: before 12:00, before 17:00, later.

CREATE TEMP TABLE "_slot" AS
SELECT d.id AS dep, e.status::text AS status, e."customerName" AS name, e."guestCount" AS guests,
       ROUND(COALESCE(c."ratePerPerson", 0) / 100.0)::int AS price, at.moved
  FROM "Event" e
  LEFT JOIN "TableCategory" c ON c.id = e."tableCategoryId"
 CROSS JOIN LATERAL (VALUES (e."eventDate", false), (e."originalEventDate", true)) AS at(day, moved)
  JOIN "AdminUser" m ON m.role = 'RESTAURANT_MANAGER' AND m."restaurantId" = e."restaurantId"
  JOIN "ExpenseDay" x ON x."managerId" = m.id
                     AND x.date = to_char(at.day + interval '5 hours', 'YYYY-MM-DD')
  JOIN "DayEvent" d ON d."dayId" = x.id
                   AND d.type = CASE WHEN extract(hour FROM at.day + interval '5 hours') < 12 THEN 'NAHOR'
                                     WHEN extract(hour FROM at.day + interval '5 hours') < 17 THEN 'FOTIHA'
                                     ELSE 'TUI' END
 WHERE at.day IS NOT NULL;

-- 1. Dollars per guest have no place on an invoice. Keep them as an amount.
UPDATE "DayEvent" d
   SET "manualGuestsUsdCents" = LEAST(d."guestCount"::bigint * d."pricePerGuestUsdCents", 100000000)::int
 WHERE d."manualGuestsUsdCents" IS NULL AND d."guestCount" > 0 AND d."pricePerGuestUsdCents" > 0
   AND EXISTS (SELECT 1 FROM "_slot" s WHERE s.dep = d.id AND NOT s.moved AND s.status <> 'CANCELLED');

-- 2. A department with a live booking whose figure the manager had CORRECTED (it
--    is not a plain copy of any booking there): keep that figure as the
--    hand-typed total. It goes on winning, and the page shows it beside what the
--    bookings say, for the manager to settle.
UPDATE "DayEvent" d
   SET "manualGuestsSum" = LEAST(d."guestCount"::bigint * d."pricePerGuestSum", 1000000000)::int
 WHERE d."manualGuestsSum" IS NULL AND d."guestCount" > 0 AND d."pricePerGuestSum" > 0
   AND EXISTS (SELECT 1 FROM "_slot" s WHERE s.dep = d.id AND NOT s.moved AND s.status <> 'CANCELLED')
   AND NOT EXISTS (SELECT 1 FROM "_slot" s WHERE s.dep = d.id
                    AND s.guests = d."guestCount" AND s.price = d."pricePerGuestSum");

-- 3. Clear the copy: where a live booking stands, and where the one that was
--    copied has been cancelled or moved away and only its copy is left.
UPDATE "DayEvent" d
   SET "bookingName" = NULL, "guestCount" = 0, "pricePerGuestSum" = 0, "pricePerGuestUsdCents" = 0
 WHERE EXISTS (SELECT 1 FROM "_slot" s WHERE s.dep = d.id AND (
         (NOT s.moved AND s.status <> 'CANCELLED')
      OR (d."pricePerGuestUsdCents" = 0 AND trim(s.name) = trim(COALESCE(d."bookingName", ''))
          AND s.guests = d."guestCount" AND s.price = d."pricePerGuestSum")));

DROP TABLE "_slot";
