import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useCallback } from 'react';
import { companyNoteService, type Note, type NoteFilters, type NotePage } from '../services/companyNote.service';

export function useNoteList(filters: NoteFilters) {
  return useInfiniteQuery({
    queryKey: ['co-notes', filters],
    queryFn: ({ pageParam }) => companyNoteService.list(filters, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: (previous) => previous,
    staleTime: 15_000,
  });
}

export const useSummary = () => useQuery({ queryKey: ['co-summary'], queryFn: companyNoteService.summary, staleTime: 15_000 });
export const useCategories = () => useQuery({ queryKey: ['co-categories'], queryFn: companyNoteService.categories, staleTime: 5 * 60_000 });

/** What decides where a note sits in the list, and what it adds to the totals. */
const place = (note: Note) => `${note.pinned}|${note.entryDate}|${note.kind}|${note.categoryId}|${note.restaurantId}`;

/**
 * Put a saved note into what is already on screen.
 *
 * Autosave writes about once a second while somebody types, and asking for every
 * list again each time would be most of the traffic. The note is replaced where
 * it stands; the lists are asked for again only when it is new or has moved.
 */
export function useNoteSaved() {
  const client = useQueryClient();
  return useCallback((saved: Note) => {
    client.setQueryData(['co-note', saved.id], saved);
    let before: Note | undefined;
    client.setQueriesData<InfiniteData<NotePage>>({ queryKey: ['co-notes'] }, (data) => data && {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        notes: page.notes.map((note) => {
          if (note.id !== saved.id) return note;
          before = note;
          return saved;
        }),
      })),
    });
    const moved = !before || place(before) !== place(saved);
    if (moved) void client.invalidateQueries({ queryKey: ['co-notes'] });
    if (moved || before!.amountSum !== saved.amountSum || before!.amountUsdCents !== saved.amountUsdCents) {
      void client.invalidateQueries({ queryKey: ['co-summary'] });
    }
  }, [client]);
}

/** After a delete, a restore: the lists and the totals both change. */
export function useNotesChanged() {
  const client = useQueryClient();
  return useCallback(() => Promise.all([
    client.invalidateQueries({ queryKey: ['co-notes'] }),
    client.invalidateQueries({ queryKey: ['co-summary'] }),
  ]), [client]);
}
