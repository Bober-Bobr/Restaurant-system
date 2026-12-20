import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma.js';

/**
 * Every method takes the AUTHOR and puts them in the WHERE. Notes are private to
 * whoever wrote them, so there is deliberately no "by id" lookup here that a
 * caller could forget to check afterwards.
 */

const noteSelect = {
  id: true, kind: true, title: true, body: true, entryDate: true, amountSum: true, amountUsdCents: true,
  checklist: true, categoryId: true, restaurantId: true, pinned: true, deletedAt: true, updatedAt: true,
} satisfies Prisma.CompanyNoteSelect;

export type NoteRow = Prisma.CompanyNoteGetPayload<{ select: typeof noteSelect }>;
export type NoteData = {
  kind: string; title: string; body: string; entryDate: string; amountSum: bigint; amountUsdCents: bigint;
  checklist: Prisma.InputJsonValue; categoryId: string | null; restaurantId: string | null;
  pinned: boolean; search: string;
};
export type NoteFilter = {
  search?: string; kind?: string; categoryId?: string; restaurantId?: string; deleted: boolean;
};
export type SummaryRow = {
  month: string; kind: string; categoryId: string | null; count: number; sum: number; usdCents: number;
};

/** LIKE's own wildcards, so a search for "50%" looks for "50%". */
const literal = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);

export class CompanyNoteRepository {
  list(authorId: string, filter: NoteFilter, take: number, cursor?: string): Promise<NoteRow[]> {
    return prisma.companyNote.findMany({
      where: {
        authorId,
        deletedAt: filter.deleted ? { not: null } : null,
        ...(filter.search ? { search: { contains: literal(filter.search) } } : {}),
        ...(filter.kind ? { kind: filter.kind } : {}),
        ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
        ...(filter.restaurantId ? { restaurantId: filter.restaurantId } : {}),
      },
      // `id` last, so two notes of one moment cannot swap between two pages.
      orderBy: filter.deleted
        ? [{ deletedAt: 'desc' }, { id: 'desc' }]
        : [{ pinned: 'desc' }, { entryDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      take,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: noteSelect,
    });
  }

  find(authorId: string, id: string): Promise<NoteRow | null> {
    return prisma.companyNote.findFirst({ where: { id, authorId }, select: noteSelect });
  }

  /** How many rows it touched: 0 means "no such note OF THIS AUTHOR". */
  async update(authorId: string, id: string, data: Partial<NoteData> & { deletedAt?: Date | null }): Promise<number> {
    return (await prisma.companyNote.updateMany({ where: { id, authorId }, data })).count;
  }

  /** False when the id is already taken, by anybody. */
  async create(authorId: string, id: string, data: NoteData): Promise<boolean> {
    try {
      await prisma.companyNote.create({ data: { ...data, id, authorId } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return false;
      throw error;
    }
  }

  /** Only out of "Recently deleted": a live note is never destroyed in one step. */
  async destroy(authorId: string, id: string): Promise<number> {
    return (await prisma.companyNote.deleteMany({ where: { id, authorId, deletedAt: { not: null } } })).count;
  }

  /**
   * Money per month, kind and category, over every note that is not deleted.
   *
   * The whole history at once: it is a few rows a month, and having them all is
   * what lets the page step between months without asking again.
   */
  async summary(authorId: string): Promise<SummaryRow[]> {
    const rows = await prisma.$queryRaw<{
      month: string; kind: string; categoryId: string | null; count: bigint; sum: bigint; usd: bigint;
    }[]>`
      SELECT substring("entryDate" from 1 for 7)     AS month,
             kind,
             "categoryId",
             COUNT(*)                                AS count,
             COALESCE(SUM("amountSum"), 0)::bigint      AS sum,
             COALESCE(SUM("amountUsdCents"), 0)::bigint AS usd
        FROM "CompanyNote"
       WHERE "authorId" = ${authorId} AND "deletedAt" IS NULL AND kind <> 'NOTE'
       GROUP BY 1, 2, 3
       ORDER BY 1 DESC
    `;
    return rows.map((row) => ({
      month: row.month, kind: row.kind, categoryId: row.categoryId,
      count: Number(row.count), sum: Number(row.sum), usdCents: Number(row.usd),
    }));
  }

  categories(authorId: string) {
    return prisma.companyNoteCategory.findMany({
      where: { authorId }, orderBy: { name: 'asc' }, select: { id: true, name: true },
    });
  }

  /** The existing one when the name is already there: pressing a suggestion twice is not an error. */
  addCategory(authorId: string, name: string) {
    return prisma.companyNoteCategory.upsert({
      where: { authorId_name: { authorId, name } }, create: { authorId, name }, update: {},
      select: { id: true, name: true },
    });
  }

  async removeCategory(authorId: string, id: string): Promise<number> {
    return (await prisma.companyNoteCategory.deleteMany({ where: { id, authorId } })).count;
  }

  async ownsCategory(authorId: string, id: string): Promise<boolean> {
    return (await prisma.companyNoteCategory.count({ where: { id, authorId } })) > 0;
  }

  async restaurantExists(id: string): Promise<boolean> {
    return (await prisma.restaurant.count({ where: { id } })) > 0;
  }
}
