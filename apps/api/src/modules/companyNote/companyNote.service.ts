import createHttpError from 'http-errors';
import type { ListNotes, NoteInput } from './companyNote.schema.js';
import type { CompanyNoteRepository, NoteData, NoteRow } from './companyNote.repository.js';

export const PAGE_SIZE = 50;

/** "Not yours" and "not there" answer alike, or the status would tell them apart. */
const notFound = () => createHttpError(404, 'Note not found');

const present = (row: NoteRow) => ({
  ...row,
  // BigInt columns; JSON.stringify throws on a bigint. The schema's caps keep
  // both far inside what a number holds exactly.
  amountSum: Number(row.amountSum),
  amountUsdCents: Number(row.amountUsdCents),
});

/** What the search looks in. Lower-cased here AND on the query, so Cyrillic folds the same way. */
export function searchText(input: Pick<NoteInput, 'title' | 'body' | 'checklist'>): string {
  return [input.title, input.body, ...input.checklist.map((item) => item.text)].join('\n').toLowerCase();
}

export class CompanyNoteService {
  constructor(private readonly repo: CompanyNoteRepository) {}

  async list(authorId: string, query: ListNotes) {
    const rows = await this.repo.list(authorId, {
      search: query.q?.toLowerCase() || undefined,
      kind: query.kind,
      categoryId: query.categoryId || undefined,
      restaurantId: query.restaurantId || undefined,
      deleted: query.deleted === '1',
    }, PAGE_SIZE + 1, query.cursor || undefined);
    const page = rows.slice(0, PAGE_SIZE);
    return { notes: page.map(present), nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null };
  }

  async get(authorId: string, id: string) {
    const row = await this.repo.find(authorId, id);
    if (!row) throw notFound();
    return present(row);
  }

  /**
   * Create or update, whichever the id calls for.
   *
   * One call for both because the first save of a new note is sent by a timer: a
   * lost reply is sent again, and with a separate "create" that would be a second
   * note. An id that belongs to somebody else is 404, like one that is not there.
   */
  async save(authorId: string, id: string, input: NoteInput) {
    const money = input.kind !== 'NOTE';
    const data: NoteData = {
      kind: input.kind, title: input.title, body: input.body, entryDate: input.entryDate,
      // A plain note has no money, or an amount nobody can see would stay behind
      // after an expense was turned back into a note.
      amountSum: BigInt(money ? input.amountSum : 0),
      amountUsdCents: BigInt(money ? input.amountUsdCents : 0),
      checklist: input.checklist,
      // A category or restaurant deleted meanwhile is dropped, not refused: a
      // refusal would stop the whole note from saving over a label.
      categoryId: input.categoryId && await this.repo.ownsCategory(authorId, input.categoryId) ? input.categoryId : null,
      restaurantId: input.restaurantId && await this.repo.restaurantExists(input.restaurantId) ? input.restaurantId : null,
      pinned: input.pinned,
      search: searchText(input),
    };
    if (await this.repo.update(authorId, id, data) === 0 && !await this.repo.create(authorId, id, data)) {
      // Taken between the two calls: by this author's own repeated save, or by
      // somebody else's note. Only the first of those can be updated.
      if (await this.repo.update(authorId, id, data) === 0) throw notFound();
    }
    return this.get(authorId, id);
  }

  async trash(authorId: string, id: string) {
    if (await this.repo.update(authorId, id, { deletedAt: new Date() }) === 0) throw notFound();
  }

  async restore(authorId: string, id: string) {
    if (await this.repo.update(authorId, id, { deletedAt: null }) === 0) throw notFound();
  }

  async destroy(authorId: string, id: string) {
    if (await this.repo.destroy(authorId, id) === 0) throw notFound();
  }

  summary(authorId: string) {
    return this.repo.summary(authorId);
  }

  categories(authorId: string) {
    return this.repo.categories(authorId);
  }

  addCategory(authorId: string, name: string) {
    return this.repo.addCategory(authorId, name);
  }

  async removeCategory(authorId: string, id: string) {
    if (await this.repo.removeCategory(authorId, id) === 0) throw createHttpError(404, 'Category not found');
  }
}
