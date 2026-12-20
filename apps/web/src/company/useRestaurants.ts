import { useQuery } from '@tanstack/react-query';
import { reportService } from '../services/report.service';

/** Every restaurant, for the pickers. Shared with the notes, and rarely changes. */
export function useRestaurants(): { id: string; name: string }[] {
  const { data } = useQuery({
    queryKey: ['co-restaurants'],
    queryFn: async () => (await reportService.scope({})).restaurants
      .map((one) => ({ id: one.id, name: one.name || one.company?.name || '—' })),
    staleTime: 10 * 60_000,
  });
  return data ?? [];
}
