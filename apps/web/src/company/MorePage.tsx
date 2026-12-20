import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DevicesPanel } from '../components/DevicesPanel';
import { companyNoteService } from '../services/companyNote.service';
import { useT } from './strings';

export default function MorePage({ onSignOut }: { onSignOut: () => void }) {
  const { t, locale } = useT();
  const queryClient = useQueryClient();
  const categories = useQuery({ queryKey: ['co-categories'], queryFn: companyNoteService.categories });
  const remove = useMutation({
    mutationFn: companyNoteService.removeCategory,
    onSuccess: () => {
      for (const key of ['co-categories', 'co-notes', 'co-note', 'co-summary']) void queryClient.invalidateQueries({ queryKey: [key] });
    },
  });

  return (
    <div className="co-stack co-narrow">
      <section className="adm-card co-panel">
        <h2 className="co-h2">{t('categories')}</h2>
        {categories.data?.length === 0 && <p className="co-hint">{t('no_categories')}</p>}
        <ul className="co-plain">
          {categories.data?.map((one) => (
            <li key={one.id} className="co-line">
              <span className="co-clip">{one.name}</span>
              <button type="button" className="co-icon" aria-label={`${t('delete')}: ${one.name}`} disabled={remove.isPending}
                onClick={() => { if (window.confirm(t('confirm_category', { name: one.name }))) remove.mutate(one.id); }}>✕</button>
            </li>
          ))}
        </ul>
        {remove.isError && <p className="co-error" role="alert">{t('action_failed')}</p>}
      </section>
      <DevicesPanel locale={locale} />
      <button type="button" className="adm-btn-danger co-wide" onClick={onSignOut}>{t('sign_out')}</button>
    </div>
  );
}
