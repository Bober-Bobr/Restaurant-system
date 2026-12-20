import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CompanyNoteRepository, NoteData } from './companyNote.repository.js';
import { listNotesSchema, noteIdSchema, noteSchema, type NoteInput } from './companyNote.schema.js';
import { CompanyNoteService, PAGE_SIZE, searchText } from './companyNote.service.js';

// ── Notes are private, and a save is safe to repeat ─────────────────────────

type Row = NoteData & { id: string; authorId: string; deletedAt: Date | null; updatedAt: Date };

/** In memory, keyed the way the table is: the id alone is unique, across authors. */
class FakeRepo {
  rows = new Map<string, Row>();
  mine = (authorId: string, id: string) => {
    const row = this.rows.get(id);
    return row?.authorId === authorId ? row : undefined;
  };
  async find(authorId: string, id: string) { return this.mine(authorId, id) ?? null; }
  async list(authorId: string, filter: { deleted: boolean }, take: number) {
    return [...this.rows.values()]
      .filter((row) => row.authorId === authorId && !!row.deletedAt === filter.deleted).slice(0, take);
  }
  async update(authorId: string, id: string, data: object) {
    const row = this.mine(authorId, id);
    if (!row) return 0;
    Object.assign(row, data);
    return 1;
  }
  async create(authorId: string, id: string, data: NoteData) {
    if (this.rows.has(id)) return false;
    this.rows.set(id, { ...data, id, authorId, deletedAt: null, updatedAt: new Date() });
    return true;
  }
  async destroy(authorId: string, id: string) {
    const row = this.mine(authorId, id);
    if (!row?.deletedAt) return 0;
    this.rows.delete(id);
    return 1;
  }
  async ownsCategory(_authorId: string, id: string) { return id === 'cat'; }
  async restaurantExists(id: string) { return id === 'rest'; }
}

const ID = 'note-0000-0000-0001';
const note = (over: Partial<NoteInput> = {}): NoteInput => ({
  kind: 'EXPENSE', title: 'Rent', body: '', entryDate: '2026-10-04', amountSum: 12_000_000, amountUsdCents: 5_000,
  checklist: [], categoryId: null, restaurantId: null, pinned: false, ...over,
});

let repo: FakeRepo;
let service: CompanyNoteService;
beforeEach(() => {
  repo = new FakeRepo();
  service = new CompanyNoteService(repo as unknown as CompanyNoteRepository);
});

describe('saving', () => {
  it('makes one note however many times the save is sent', async () => {
    await service.save('me', ID, note());
    const again = await service.save('me', ID, note({ title: 'Office rent' }));
    expect(repo.rows.size).toBe(1);
    expect(again.title).toBe('Office rent');
  });

  it('answers with numbers, which JSON can carry', async () => {
    const saved = await service.save('me', ID, note());
    expect(JSON.parse(JSON.stringify(saved))).toMatchObject({ amountSum: 12_000_000, amountUsdCents: 5_000 });
  });

  it('keeps no hidden amount on a plain note', async () => {
    await service.save('me', ID, note());
    const plain = await service.save('me', ID, note({ kind: 'NOTE' }));
    expect([plain.amountSum, plain.amountUsdCents]).toEqual([0, 0]);
  });

  it('drops a category or restaurant that is gone instead of refusing the note', async () => {
    const saved = await service.save('me', ID, note({ categoryId: 'deleted', restaurantId: 'rest' }));
    expect(saved.categoryId).toBeNull();
    expect(saved.restaurantId).toBe('rest');
  });

  it('a late save does not bring a deleted note back', async () => {
    await service.save('me', ID, note());
    await service.trash('me', ID);
    await service.save('me', ID, note({ title: 'late' }));
    expect((await service.list('me', {})).notes).toHaveLength(0);
  });
});

describe('another author’s note does not exist', () => {
  beforeEach(() => service.save('them', ID, note({ title: 'Secret' })));
  const refused = { status: 404 };

  it('for reading, saving, deleting, restoring or destroying', async () => {
    await expect(service.get('me', ID)).rejects.toMatchObject(refused);
    await expect(service.save('me', ID, note({ title: 'Mine now' }))).rejects.toMatchObject(refused);
    await expect(service.trash('me', ID)).rejects.toMatchObject(refused);
    await service.trash('them', ID);
    await expect(service.restore('me', ID)).rejects.toMatchObject(refused);
    await expect(service.destroy('me', ID)).rejects.toMatchObject(refused);
    expect(repo.rows.get(ID)).toMatchObject({ authorId: 'them', title: 'Secret' });
  });

  it('and is not in the list', async () => {
    expect((await service.list('me', {})).notes).toEqual([]);
  });

  it('every query names the author', () => {
    // The rule lives in the WHERE; one method without it is the whole leak.
    const file = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'companyNote.repository.ts'), 'utf8');
    const methods = file.slice(file.indexOf('export class')).split(/\n  (?=(?:async )?[a-zA-Z]+\()/).slice(1);
    expect(methods.length).toBeGreaterThan(9);
    for (const method of methods.filter((one) => !one.includes('restaurantExists'))) {
      expect(method.split('(')[1], method).toContain('authorId');
      expect(method.slice(method.indexOf('{')), method).toContain('authorId');
    }
  });
});

describe('deleting', () => {
  it('needs two steps before anything is really gone', async () => {
    await service.save('me', ID, note());
    await expect(service.destroy('me', ID)).rejects.toMatchObject({ status: 404 });
    await service.trash('me', ID);
    await service.restore('me', ID);
    expect((await service.list('me', {})).notes).toHaveLength(1);
    await service.trash('me', ID);
    await service.destroy('me', ID);
    expect(repo.rows.size).toBe(0);
  });
});

describe('the list', () => {
  it('says where the next page starts, and stops at the end', async () => {
    for (let i = 0; i <= PAGE_SIZE; i += 1) await service.save('me', `note-0000-0000-${1000 + i}`, note());
    const page = await service.list('me', {});
    expect(page.notes).toHaveLength(PAGE_SIZE);
    expect(page.nextCursor).toBe(page.notes[PAGE_SIZE - 1].id);
    await service.trash('me', 'note-0000-0000-1000');
    expect((await service.list('me', {})).nextCursor).toBeNull();
  });

  it('searches the title, the text and the checklist, in any case', () => {
    const text = searchText(note({ title: 'АРЕНДА', body: 'Sangizar', checklist: [{ id: '1', text: 'Чек', done: false }] }));
    for (const word of ['аренда', 'sangizar', 'чек']) expect(text).toContain(word);
  });
});

describe('what a note may hold', () => {
  it('refuses a day that does not exist, a negative amount and a fraction', () => {
    expect(noteSchema.safeParse(note({ entryDate: '2026-02-31' })).success).toBe(false);
    expect(noteSchema.safeParse(note({ amountSum: -1 })).success).toBe(false);
    expect(noteSchema.safeParse(note({ amountSum: 1.5 })).success).toBe(false);
    expect(noteSchema.safeParse(note({ amountSum: 5_000_000_000 })).success).toBe(true);
  });

  it('refuses an id that could be something else', () => {
    expect(noteIdSchema.safeParse({ id: 'summary' }).success).toBe(false);
    expect(noteIdSchema.safeParse({ id: crypto.randomUUID() }).success).toBe(true);
    expect(listNotesSchema.safeParse({ kind: 'SECRET' }).success).toBe(false);
  });
});
