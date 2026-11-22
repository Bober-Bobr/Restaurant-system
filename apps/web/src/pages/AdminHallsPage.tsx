import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { hallService } from '../services/hall.service';
import { useAdminStore } from '../store/admin.store';
import { translate, type TranslationKey } from '../utils/translate';
import type { Hall } from '../types/domain';
import { getPhotoUrl, thumbProps } from '../utils/photoUrl';
import { MAX_HALL_PHOTOS, hallPhotoList, hallPhotoPayload } from '../utils/hallPhotos';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { MoneyInput } from '../components/ui/MoneyInput';
import { PhotoSelector } from '../components/ui/photo-selector';
import { AutosaveStatus } from '../components/ui/AutosaveStatus';
import { useAutosave } from '../hooks/useAutosave';

/**
 * A whole positive count typed by a person, or null.
 *
 * Spaces are stripped before parsing because these fields group their digits by
 * place value now — `Number('1 200')` is NaN, which would have called every
 * four-figure count invalid.
 */
const parsePositiveInt = (value: string): number | null => {
  const trimmed = value.replace(/\s/g, '').trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed <= 0) return null;
  return parsed;
};

/**
 * The cover photo in the list, with how many more there are behind it.
 *
 * A hall with one photo and a hall with nine look identical from a cover alone,
 * so the count is what says a gallery exists at all without opening the editor.
 */
const HallThumb = ({ hall, t }: { hall: Hall; t: (key: TranslationKey, params?: Record<string, string | number>) => string }) => {
  const photos = hallPhotoList(hall);
  if (photos.length === 0) return null;
  return (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <img
        {...thumbProps(getPhotoUrl(photos[0]), 80)}
        alt={hall.name}
        style={{ width: 80, height: 60, objectFit: 'cover', borderRadius: 6, border: '1px solid rgba(var(--lx-w, 255,255,255), 0.08)', display: 'block' }}
      />
      {photos.length > 1 && (
        <span
          title={t('hall_photos_count', { count: photos.length })}
          style={{
            position: 'absolute', bottom: 3, right: 3,
            padding: '1px 5px', borderRadius: 999,
            background: 'rgba(0,0,0,0.65)', color: '#fff',
            fontSize: 10, fontWeight: 700,
          }}
        >
          +{photos.length - 1}
        </span>
      )}
    </div>
  );
};

export const AdminHallsPage = () => {
  const queryClient = useQueryClient();
  const { locale } = useAdminStore();
  const t = (key: Parameters<typeof translate>[0], params?: Record<string, string | number>) => translate(key, locale, params);
  const { data: halls, isLoading, isError } = useQuery({
    queryKey: ['halls'],
    queryFn: () => hallService.list()
  });

  const [name, setName] = useState('');
  const [capacityText, setCapacityText] = useState('100');
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editCapacityText, setEditCapacityText] = useState('100');
  const [editDescription, setEditDescription] = useState('');
  const [editPhotos, setEditPhotos] = useState<string[]>([]);
  const [editIsActive, setEditIsActive] = useState(true);

  const validation = useMemo(() => {
    const errors: string[] = [];

    if (name.trim().length < 1) errors.push('Name is required.');
    if (name.trim().length > 100) errors.push('Name must be 100 characters or less.');

    const capacity = parsePositiveInt(capacityText);
    if (capacity === null) errors.push('Capacity must be a positive integer.');
    if (capacity !== null && capacity > 5000) errors.push('Capacity must be 5000 or less.');

    return { errors, capacity };
  }, [name, capacityText]);

  const editValidation = useMemo(() => {
    const errors: string[] = [];

    if (editName.trim().length < 1) errors.push('Name is required.');
    if (editName.trim().length > 100) errors.push('Name must be 100 characters or less.');

    const capacity = parsePositiveInt(editCapacityText);
    if (capacity === null) errors.push('Capacity must be a positive integer.');
    if (capacity !== null && capacity > 5000) errors.push('Capacity must be 5000 or less.');

    return { errors, capacity };
  }, [editName, editCapacityText]);

  const createMutation = useMutation({
    mutationFn: () => {
      if (validation.errors.length > 0 || validation.capacity === null) {
        throw new Error(validation.errors[0] ?? 'Invalid form');
      }

      return hallService.create({
        name: name.trim(),
        capacity: validation.capacity,
        description: description.trim() ? description.trim() : undefined,
        ...hallPhotoPayload(photos),
        isActive: true
      });
    },
    onSuccess: async () => {
      setName('');
      setCapacityText('100');
      setDescription('');
      // The gallery is cleared with the rest of the form. It was not before —
      // when this field held one photo that was a small annoyance; eight photos
      // of the room just created, pre-attached to the next one, is a mistake
      // waiting to be saved.
      setPhotos([]);
      await queryClient.invalidateQueries({ queryKey: ['halls'] });
    }
  });

  // Autosaved, so the mutation no longer closes the editor: a row saving and the
  // writer being finished with it are no longer the same event.
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => hallService.update(id, data),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['halls'] });
    }
  });

  const deleteMutation = useMutation<void, Error, string>({
    mutationFn: (id) => hallService.remove(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['halls'] });
    }
  });

  const startEditing = (hall: any) => {
    setEditingId(hall.id);
    setEditName(hall.name);
    setEditCapacityText(hall.capacity.toString());
    setEditDescription(hall.description || '');
    setEditPhotos(hallPhotoList(hall));
    setEditIsActive(hall.isActive);
  };

  // What the open editor would write, or null while it is not writable. A
  // capacity of "" on the way to "120" is an unfinished number, not a hall for
  // nobody — and autosave sees every keystroke on the way, where a Save button
  // only ever saw the finished value. Same rule as `patchOf` on the Menu page:
  // omit a half-typed value rather than write it.
  const editPayload = useMemo(() => {
    if (!editingId || editValidation.errors.length > 0 || editValidation.capacity === null) return null;
    return {
      id: editingId,
      data: {
        name: editName.trim(),
        capacity: editValidation.capacity,
        description: editDescription.trim() || undefined,
        ...hallPhotoPayload(editPhotos),
        isActive: editIsActive,
      },
    };
  }, [editingId, editValidation, editName, editDescription, editPhotos, editIsActive]);

  const autosave = useAutosave({
    value: editPayload,
    enabled: editPayload !== null,
    save: (payload) => (payload ? updateMutation.mutateAsync(payload) : Promise.resolve()),
  });

  const closeEdit = () => setEditingId(null);

  const canSubmit = validation.errors.length === 0 && !createMutation.isPending;

  return (
    <main className="tablet-fade-in" style={{ maxWidth: 1280, margin: '0 auto', padding: '28px 20px', position: 'relative', zIndex: 1 }}>
      <h1 className="adm-title" style={{ marginBottom: 20 }}>{t('halls_management')}</h1>

      <section className="adm-card tablet-fade-up adm-section">
        <h3 className="adm-heading" style={{ marginTop: 0, marginBottom: 16 }}>{t('create_hall')}</h3>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!canSubmit || createMutation.isPending) return;
            createMutation.mutate();
          }}
          className="form-grid-2" style={{ alignItems: 'end' }}
        >
          <label style={{ display: 'grid', gap: 6 }}>
            {t('name')}
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('hall_name_placeholder')} />
          </label>
          <label style={{ display: 'grid', gap: 6 }}>
            {t('hall_capacity')}
            <MoneyInput value={capacityText} onChange={setCapacityText} />
          </label>
          <div style={{ display: 'grid', gap: 6, gridColumn: '1 / -1' }}>
            <PhotoSelector
              category="hall"
              multiple
              selectedPhotoUrls={photos}
              onPhotosChange={setPhotos}
              max={MAX_HALL_PHOTOS}
              placeholder={t('select_hall_photos')}
            />
          </div>
          <label style={{ display: 'grid', gap: 6, gridColumn: '1 / -1' }}>
            {t('description_optional')}
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 12, alignItems: 'center' }}>
            <Button type="submit" disabled={!canSubmit}>
              {createMutation.isPending ? t('creating') : t('create_hall_button')}
            </Button>
            {validation.errors.length > 0 ? (
              <span style={{ color: '#b00020' }}>{validation.errors[0]}</span>
            ) : null}
            {createMutation.isError ? (
              <span style={{ color: '#b00020' }}>
                {createMutation.error instanceof Error ? createMutation.error.message : t('failed_to_create_hall')}
              </span>
            ) : null}
          </div>
        </form>
      </section>

      {isLoading ? <p>{t('loading_halls')}</p> : null}
      {isError ? <p>{t('failed_to_load_halls')}</p> : null}
      {halls && (
        <section className="adm-card tablet-fade-up adm-section" style={{ animationDelay: '80ms' }}>
          <h3 className="adm-heading" style={{ marginTop: 0, marginBottom: 16 }}>{t('all_halls')}</h3>
          {halls.length === 0 ? (
            <p className="adm-empty">{t('no_halls_yet')}</p>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {halls.map((hall, idx) => (
                <div
                  key={hall.id}
                  className="adm-card adm-card-hover tablet-fade-up"
                  style={{
                    padding: 14,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    animationDelay: `${idx * 50}ms`,
                  }}
                >
                  {editingId === hall.id ? (
                    <div style={{ flex: 1 }}>
                      <div className="form-grid-4" style={{ alignItems: 'end', marginBottom: 12 }}>
                        <label style={{ display: 'grid', gap: 4 }}>
                          {t('name')}
                          <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
                        </label>
                        <label style={{ display: 'grid', gap: 4 }}>
                          {t('hall_capacity')}
                          <MoneyInput value={editCapacityText} onChange={setEditCapacityText} />
                        </label>
                        <label style={{ display: 'grid', gap: 4 }}>
                          {t('hall_description')}
                          <Input value={editDescription} onChange={(e) => setEditDescription(e.target.value)} />
                        </label>
                        <label style={{ display: 'grid', gap: 4 }}>
                          {t('hall_active')}
                          <input
                            type="checkbox"
                            checked={editIsActive}
                            onChange={(e) => setEditIsActive(e.target.checked)}
                          />
                        </label>
                      </div>
                      <div style={{ marginBottom: 12 }}>
                        <PhotoSelector
                          category="hall"
                          multiple
                          selectedPhotoUrls={editPhotos}
                          onPhotosChange={setEditPhotos}
                          max={MAX_HALL_PHOTOS}
                          placeholder={t('select_hall_photos')}
                        />
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        {/* No Save button: edits are written on their own. What
                            is left is "I am finished with this row", and — when a
                            write fails — the one way back, since autosave
                            deliberately does not re-attempt a payload that just
                            failed. */}
                        <Button variant="secondary" onClick={closeEdit}>
                          {t('done')}
                        </Button>
                        <AutosaveStatus state={autosave.state} onRetry={autosave.retry} t={t} />
                      </div>
                      {editValidation.errors.length > 0 && (
                        <div style={{ gridColumn: '1 / -1', color: '#b00020', fontSize: '0.9em' }}>
                          {editValidation.errors[0]}
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                        <HallThumb hall={hall} t={t} />
                        <div>
                          <strong style={{ color: 'var(--lx-f8fafc, #f8fafc)', fontSize: 15 }}>{hall.name}</strong>
                          <p style={{ margin: '4px 0 0', fontSize: 12, color: 'rgba(var(--lx-s, 226,232,240), calc(0.6 + var(--lx-boost, 0)))' }}>
                            {t('hall_capacity')}: <span style={{ color: 'var(--adm-accent)', fontWeight: 600 }}>{hall.capacity}</span>
                            {hall.description ? <span style={{ color: 'rgba(var(--lx-s, 226,232,240), calc(0.45 + var(--lx-boost, 0)))' }}> · {hall.description}</span> : ''}
                            {!hall.isActive && <span style={{ color: 'var(--lx-fca5a5, #fca5a5)' }}> ({t('hall_inactive')})</span>}
                          </p>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          onClick={() => startEditing(hall)}
                          className="adm-btn-ghost"
                          style={{ fontSize: 12, padding: '5px 12px', color: 'var(--adm-accent)', borderColor: 'rgba(var(--adm-accent-rgb),0.35)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                          </svg>
                          {t('edit')}
                        </button>
                        <button
                          onClick={() => deleteMutation.mutate(hall.id)}
                          disabled={deleteMutation.isPending}
                          className="adm-btn-danger"
                          style={{ fontSize: 12, padding: '5px 12px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                            <path d="M10 11v6M14 11v6" />
                          </svg>
                          {t('delete')}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
};
