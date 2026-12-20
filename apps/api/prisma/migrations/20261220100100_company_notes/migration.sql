-- A Company Owner's private notes: plain notes, income and expenses.
-- See CompanyNote in schema.prisma.
CREATE TABLE "CompanyNoteCategory" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyNoteCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CompanyNote" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'NOTE',
    "title" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "entryDate" TEXT NOT NULL,
    "amountSum" BIGINT NOT NULL DEFAULT 0,
    "amountUsdCents" BIGINT NOT NULL DEFAULT 0,
    "checklist" JSONB NOT NULL DEFAULT '[]',
    "categoryId" TEXT,
    "restaurantId" TEXT,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "search" TEXT NOT NULL DEFAULT '',
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyNote_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CompanyNoteCategory_authorId_name_key" ON "CompanyNoteCategory"("authorId", "name");
CREATE INDEX "CompanyNote_authorId_entryDate_idx" ON "CompanyNote"("authorId", "entryDate");

ALTER TABLE "CompanyNoteCategory" ADD CONSTRAINT "CompanyNoteCategory_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanyNote" ADD CONSTRAINT "CompanyNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanyNote" ADD CONSTRAINT "CompanyNote_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "CompanyNoteCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CompanyNote" ADD CONSTRAINT "CompanyNote_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
