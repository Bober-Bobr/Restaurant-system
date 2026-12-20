import { httpClient } from './http';

/** A Company Owner's private notes. The server scopes every call to the signed-in author. */

export type NoteKind = 'NOTE' | 'INCOME' | 'EXPENSE';
export type ChecklistItem = { id: string; text: string; done: boolean };

export type NoteInput = {
  kind: NoteKind;
  title: string;
  body: string;
  /** The author's own calendar day, `YYYY-MM-DD`. */
  entryDate: string;
  /** Whole so'm. Never added to the dollars beside it (utils/ledgerMoney.ts). */
  amountSum: number;
  amountUsdCents: number;
  checklist: ChecklistItem[];
  categoryId: string | null;
  restaurantId: string | null;
  pinned: boolean;
};
export type Note = NoteInput & { id: string; deletedAt: string | null; updatedAt: string };
export type NoteCategory = { id: string; name: string };
export type NotePage = { notes: Note[]; nextCursor: string | null };
export type NoteFilters = { q?: string; kind?: NoteKind; categoryId?: string; restaurantId?: string; deleted?: boolean };
export type SummaryRow = {
  month: string; kind: 'INCOME' | 'EXPENSE'; categoryId: string | null; count: number; sum: number; usdCents: number;
};

const BASE = '/company-notes';

export const companyNoteService = {
  async list({ deleted, ...filters }: NoteFilters, cursor?: string): Promise<NotePage> {
    const { data } = await httpClient.get<NotePage>(BASE, {
      params: { ...filters, ...(deleted ? { deleted: '1' } : {}), ...(cursor ? { cursor } : {}) },
    });
    return data;
  },
  async summary(): Promise<SummaryRow[]> {
    return (await httpClient.get<SummaryRow[]>(`${BASE}/summary`)).data;
  },
  async get(id: string): Promise<Note> {
    return (await httpClient.get<Note>(`${BASE}/${id}`)).data;
  },
  /** Creates or updates: the id is made here, so sending it twice is still one note. */
  async save(id: string, input: NoteInput): Promise<Note> {
    return (await httpClient.put<Note>(`${BASE}/${id}`, input)).data;
  },
  async trash(id: string) { await httpClient.post(`${BASE}/${id}/trash`); },
  async restore(id: string) { await httpClient.post(`${BASE}/${id}/restore`); },
  async destroy(id: string) { await httpClient.delete(`${BASE}/${id}`); },
  async categories(): Promise<NoteCategory[]> {
    return (await httpClient.get<NoteCategory[]>(`${BASE}/categories`)).data;
  },
  async addCategory(name: string): Promise<NoteCategory> {
    return (await httpClient.post<NoteCategory>(`${BASE}/categories`, { name })).data;
  },
  async removeCategory(id: string) { await httpClient.delete(`${BASE}/categories/${id}`); },
};
