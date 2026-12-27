import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { tableCategoryService } from '../services/tableCategory.service';
import { menuService } from '../services/menu.service';
import { useAdminStore } from '../store/admin.store';
import { translate } from '../utils/translate';
import { getPhotoUrl, thumbProps } from '../utils/photoUrl';
import type { MenuItem, TableCategory, TableEventType } from '../types/domain';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { PhotoSelector } from '../components/ui/photo-selector';
import { Lightbox } from '../components/ui/lightbox';
import { useOwnExcludedCategories } from '../hooks/useExcludedCategories';
import { formatSum, formatSumInput, parseSumToTiyin, parseWholeSum } from '../utils/currency';
import { NumberField } from '../components/ui/NumberField';
import { MoneyInput } from '../components/ui/MoneyInput';
import { AutosaveStatus } from '../components/ui/AutosaveStatus';
import { useAutosave } from '../hooks/useAutosave';

/**
 * How many hot appetizers a table lets a guest pick: at least one, at most
 * twenty, whole numbers only.
 *
 * Clamped on commit rather than on every keystroke. Clamping as the visitor
 * typed is what made the field impossible to edit — a partially typed number is
 * not an invalid number, it is an unfinished one, and forcing it back to 1 put a
 * digit in front of everything typed next.
 */
export function clampHotAppetizers(n: number): number {
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(20, Math.floor(n)));
}

type FoodCategory = MenuItem['category'];

const FOOD_PACKAGE_CATEGORIES: FoodCategory[] = [
  'SOUPS', 'PIZZA', 'COLD_APPETIZERS', 'GRILL', 'PASTRY', 'HOT_APPETIZERS',
  'BEER_SNACKS', 'DESSERT', 'LAMB_DISHES', 'BEEF_DISHES', 'CHICKEN_DISHES',
  'SIDE_DISHES', 'PASTA', 'SOFT_DRINKS', 'STEAKS', 'ENERGY_DRINKS',
  'SALADS_OIL', 'SALADS_MAYO', 'COFFEE', 'SUSHI_ROLLS', 'DRIED_FRUITS', 'CANDIES',
  'FIRST_COURSE', 'SECOND_COURSE', 'THIRD_COURSE', 'SWEETS', 'FRUITS',
  'ALCOHOL', 'LEMONADES', 'NON_ALCOHOLIC_COCKTAILS', 'ALCOHOLIC_COCKTAILS',
  'MILKSHAKES', 'TEA_MENU', 'FRESH_JUICES', 'LIQUEURS',
];

const CATEGORY_LABEL_KEY: Record<FoodCategory, Parameters<typeof translate>[0]> = {
  SOUPS: 'soups',
  PIZZA: 'pizza',
  COLD_APPETIZERS: 'cold_appetizers',
  GRILL: 'grill',
  PASTRY: 'pastry',
  HOT_APPETIZERS: 'hot_appetizers',
  BEER_SNACKS: 'beer_snacks',
  DESSERT: 'dessert',
  LAMB_DISHES: 'lamb_dishes',
  BEEF_DISHES: 'beef_dishes',
  CHICKEN_DISHES: 'chicken_dishes',
  SIDE_DISHES: 'side_dishes',
  PASTA: 'pasta',
  SOFT_DRINKS: 'soft_drinks',
  STEAKS: 'steaks',
  ENERGY_DRINKS: 'energy_drinks',
  SALADS_OIL: 'salads_oil',
  SALADS_MAYO: 'salads_mayo',
  COFFEE: 'coffee',
  SUSHI_ROLLS: 'sushi_rolls',
  DRIED_FRUITS: 'dried_fruits',
  CANDIES: 'candies',
  FIRST_COURSE: 'first_course',
  SECOND_COURSE: 'second_course',
  THIRD_COURSE: 'third_course',
  SWEETS: 'sweets',
  FRUITS: 'fruits',
  ALCOHOL: 'alcohol',
  LEMONADES: 'lemonades',
  NON_ALCOHOLIC_COCKTAILS: 'non_alcoholic_cocktails',
  ALCOHOLIC_COCKTAILS: 'alcoholic_cocktails',
  MILKSHAKES: 'milkshakes',
  TEA_MENU: 'tea_menu',
  FRESH_JUICES: 'fresh_juices',
  LIQUEURS: 'liqueurs',
};

const parseCats = (raw: string): FoodCategory[] =>
  raw
    .split(',')
    .map((s) => s.trim() as FoodCategory)
    .filter((s) => FOOD_PACKAGE_CATEGORIES.includes(s));

const serializeCats = (cats: FoodCategory[]): string => cats.join(',');

// Servings-per-table count. Holds its own text so the field can be emptied while
// typing (deleting the "1" shows a blank box); on blur an empty/invalid value
// snaps back to 1.
function ServingsInput({ value, onChange, title }: { value: number; onChange: (n: number) => void; title: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);

  return (
    <input
      type="number"
      min={1}
      title={title}
      value={text}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const n = Math.floor(Number(raw));
        if (raw !== '' && Number.isFinite(n) && n >= 1) onChange(n);
      }}
      onBlur={() => {
        const n = Math.floor(Number(text));
        if (text === '' || !Number.isFinite(n) || n < 1) { setText('1'); onChange(1); }
        else setText(String(n));
      }}
      style={{
        width: 44, textAlign: 'center', padding: '2px 4px', borderRadius: 6,
        border: '1px solid rgba(var(--adm-accent-rgb),0.4)', background: 'rgba(var(--adm-bg-rgb),0.6)',
        color: 'var(--lx-f8fafc, #f8fafc)', fontSize: 12, outline: 'none', MozAppearance: 'textfield',
      }}
    />
  );
}

// ── Food package section ───────────────────────────────────────────────────
function FoodPackageSection({
  selectedCats,
  onCatsChange,
  selectedItemIds,
  onItemIdsChange,
  servingsById,
  onServingsChange,
  allMenuItems,
  locale,
}: {
  selectedCats: FoodCategory[];
  onCatsChange: (cats: FoodCategory[]) => void;
  selectedItemIds: string[];
  onItemIdsChange: (ids: string[]) => void;
  servingsById: Record<string, number>;
  onServingsChange: (id: string, servings: number) => void;
  allMenuItems: MenuItem[];
  locale: 'en' | 'ru' | 'uz';
}) {
  const t = (key: Parameters<typeof translate>[0]) => translate(key, locale);
  // The section's own list: a supervisor's packages follow Small Banquets'.
  const excluded = useOwnExcludedCategories();
  const categories = FOOD_PACKAGE_CATEGORIES.filter((cat) => !excluded.has(cat));
  // Full-screen preview of a dish photo when its thumbnail is tapped.
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  const grouped = categories.reduce<Record<FoodCategory, MenuItem[]>>(
    (acc, cat) => {
      acc[cat] = allMenuItems.filter((item) => item.isActive && item.category === cat);
      return acc;
    },
    {} as Record<FoodCategory, MenuItem[]>
  );

  const toggleCat = (cat: FoodCategory) => {
    const catItemIds = grouped[cat].map((item) => item.id);
    if (selectedCats.includes(cat)) {
      onCatsChange(selectedCats.filter((c) => c !== cat));
      onItemIdsChange(selectedItemIds.filter((id) => !catItemIds.includes(id)));
    } else {
      onCatsChange([...selectedCats, cat]);
      const toAdd = catItemIds.filter((id) => !selectedItemIds.includes(id));
      onItemIdsChange([...selectedItemIds, ...toAdd]);
    }
  };

  const toggleItem = (id: string, cat: FoodCategory) => {
    if (selectedItemIds.includes(id)) {
      const next = selectedItemIds.filter((i) => i !== id);
      onItemIdsChange(next);
      const remainsInCat = grouped[cat].some((item) => next.includes(item.id));
      if (!remainsInCat) {
        onCatsChange(selectedCats.filter((c) => c !== cat));
      }
    } else {
      onItemIdsChange([...selectedItemIds, id]);
      if (!selectedCats.includes(cat)) {
        onCatsChange([...selectedCats, cat]);
      }
    }
  };

  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {lightboxSrc && <Lightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />}
      <span className="adm-label" style={{ marginBottom: 2 }}>{t('food_package')}</span>

      {categories.map((cat) => (
        <div
          key={cat}
          style={{
            border: '1px solid rgba(var(--lx-w, 255,255,255), 0.08)',
            borderRadius: 10,
            overflow: 'hidden',
            background: 'rgba(var(--adm-bg-rgb),0.4)',
          }}
        >
          <label
            style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '10px 14px',
              background: selectedCats.includes(cat) ? 'rgba(var(--adm-accent-rgb),0.12)' : 'transparent',
              cursor: 'pointer', fontWeight: 600, fontSize: 13,
              color: selectedCats.includes(cat) ? 'var(--adm-accent)' : 'var(--lx-e2e8f0, #e2e8f0)',
              borderBottom: grouped[cat].length > 0 ? '1px solid rgba(var(--lx-w, 255,255,255), 0.06)' : 'none',
              transition: 'all 0.15s',
            }}
          >
            <input
              type="checkbox"
              checked={selectedCats.includes(cat)}
              onChange={() => toggleCat(cat)}
              style={{ accentColor: 'var(--adm-accent)' }}
            />
            {t(CATEGORY_LABEL_KEY[cat])}
            <span style={{ marginLeft: 'auto', fontSize: 11, color: 'rgba(var(--lx-s, 226,232,240), calc(0.45 + var(--lx-boost, 0)))', fontWeight: 500 }}>
              {grouped[cat].length} {grouped[cat].length === 1 ? 'dish' : 'dishes'}
            </span>
          </label>

          {grouped[cat].length > 0 && (
            <div style={{ padding: '10px 14px', display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {grouped[cat].map((item) => {
                const active = selectedItemIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 6,
                      padding: active ? '3px 6px 3px 12px' : '4px 12px', borderRadius: 999,
                      border: `1px solid ${active ? 'rgba(var(--adm-accent-rgb),0.5)' : 'rgba(var(--lx-w, 255,255,255), 0.1)'}`,
                      background: active ? 'rgba(var(--adm-accent-rgb),0.15)' : 'rgba(var(--adm-bg-rgb),0.5)',
                      color: active ? 'var(--adm-accent)' : 'var(--lx-cbd5e1, #cbd5e1)',
                      fontSize: 12, transition: 'all 0.15s',
                    }}
                  >
                    {item.photoUrl && (
                      <button
                        type="button"
                        title={translate('view_photo', locale)}
                        onClick={() => setLightboxSrc(getPhotoUrl(item.photoUrl) ?? null)}
                        style={{
                          width: 24, height: 24, borderRadius: 6, padding: 0, flexShrink: 0,
                          overflow: 'hidden', border: '1px solid rgba(var(--lx-w, 255,255,255), 0.15)',
                          cursor: 'zoom-in', background: 'rgba(var(--adm-bg-rgb),0.5)',
                        }}
                      >
                        <img {...thumbProps(getPhotoUrl(item.photoUrl), 64)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                      </button>
                    )}
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', userSelect: 'none' }}>
                      <input
                        type="checkbox"
                        style={{ display: 'none' }}
                        checked={active}
                        onChange={() => toggleItem(item.id, cat)}
                      />
                      {item.name}
                      <span style={{ color: 'rgba(var(--lx-s, 226,232,240), calc(0.4 + var(--lx-boost, 0)))' }}>{formatSum(item.priceCents)}</span>
                    </label>
                    {active && (
                      <span
                        title={t('servings_per_table')}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 3, paddingLeft: 6, borderLeft: '1px solid rgba(var(--adm-accent-rgb),0.3)' }}
                      >
                        <span style={{ color: 'rgba(var(--lx-s, 226,232,240), calc(0.55 + var(--lx-boost, 0)))' }}>×</span>
                        <ServingsInput
                          title={t('servings_per_table')}
                          value={servingsById[item.id] ?? 1}
                          onChange={(n) => onServingsChange(item.id, n)}
                        />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ── Multi-photo field ──────────────────────────────────────────────────────
function PhotosField({ photoUrls, onChange }: { photoUrls: string[]; onChange: (urls: string[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  return (
    <>
      {lightboxSrc && <Lightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />}
      <div style={{ display: 'grid', gap: 8 }}>
        <span className="adm-label">Photos</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {photoUrls.map((url, i) => (
            <div key={i} style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => setLightboxSrc(getPhotoUrl(url) ?? null)}
                style={{ display: 'block', borderRadius: 8, overflow: 'hidden', border: '1px solid rgba(var(--lx-w, 255,255,255), 0.1)', cursor: 'pointer', padding: 0, background: 'rgba(var(--adm-bg-rgb),0.5)' }}
              >
                <img
                  {...thumbProps(getPhotoUrl(url), 72)}
                  alt=""
                  style={{ width: 72, height: 60, objectFit: 'cover', display: 'block' }}
                />
              </button>
              <button
                type="button"
                onClick={() => onChange(photoUrls.filter((_, j) => j !== i))}
                style={{
                  position: 'absolute', top: -6, right: -6,
                  width: 20, height: 20, borderRadius: '50%',
                  background: '#dc2626', color: 'white', border: '1px solid rgba(var(--lx-w, 255,255,255), 0.2)',
                  cursor: 'pointer', fontSize: 12, fontWeight: 700, lineHeight: 1,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.3)',
                }}
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            style={{
              width: 72, height: 60, borderRadius: 8,
              border: `2px dashed ${adding ? 'rgba(var(--adm-accent-rgb),0.5)' : 'rgba(var(--lx-w, 255,255,255), 0.15)'}`,
              background: adding ? 'rgba(var(--adm-accent-rgb),0.08)' : 'rgba(var(--adm-bg-rgb),0.4)',
              cursor: 'pointer', fontSize: 22, color: adding ? 'var(--adm-accent)' : 'rgba(var(--lx-s, 226,232,240), 0.45)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transition: 'all 0.15s',
            }}
            title="Add photo"
          >
            +
          </button>
        </div>
        {adding && (
          <div style={{ border: '1px solid rgba(var(--lx-w, 255,255,255), 0.08)', borderRadius: 10, padding: 10, background: 'rgba(var(--adm-bg-rgb),0.4)' }}>
            <PhotoSelector
              category="table"
              selectedPhotoUrl={undefined}
              onPhotoSelect={(url: string | undefined) => {
                if (url && !photoUrls.includes(url)) onChange([...photoUrls, url]);
                setAdding(false);
              }}
            />
          </div>
        )}
      </div>
    </>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────
export const AdminTableCategoriesPage = () => {
  const queryClient = useQueryClient();
  const { locale } = useAdminStore();
  const t = (key: Parameters<typeof translate>[0]) => translate(key, locale);

  const { data: categories, isLoading, isError } = useQuery({
    queryKey: ['tableCategories'],
    queryFn: () => tableCategoryService.list(),
  });

  const { data: allMenuItems = [] } = useQuery({
    queryKey: ['menu-items', 'admin', 'all'],
    queryFn: () => menuService.listAllForAdmin(),
  });

  // ── Create form state ──────────────────────────────────────────────────
  const [name, setName] = useState('');
  const [selectedCats, setSelectedCats] = useState<FoodCategory[]>([]);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [servingsById, setServingsById] = useState<Record<string, number>>({});
  const [ratePerPersonText, setRatePerPersonText] = useState('0');
  const [tableType, setTableType] = useState<'ADULT' | 'CHILDREN'>('ADULT');
  const [eventType, setEventType] = useState<TableEventType>('OTHERS');
  const [hotAppetizerCount, setHotAppetizerCount] = useState(3);
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  // The create panel is hidden by default (like the Events page) — this reveals it.
  const [showCreate, setShowCreate] = useState(false);

  // ── Edit state ─────────────────────────────────────────────────────────
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editSelectedCats, setEditSelectedCats] = useState<FoodCategory[]>([]);
  const [editSelectedItemIds, setEditSelectedItemIds] = useState<string[]>([]);
  const [editServingsById, setEditServingsById] = useState<Record<string, number>>({});
  const [editRatePerPersonText, setEditRatePerPersonText] = useState('0');
  const [editTableType, setEditTableType] = useState<'ADULT' | 'CHILDREN'>('ADULT');
  const [editEventType, setEditEventType] = useState<TableEventType>('OTHERS');
  const [editHotAppetizerCount, setEditHotAppetizerCount] = useState(3);
  const [editDescription, setEditDescription] = useState('');
  const [editPhotos, setEditPhotos] = useState<string[]>([]);
  const [editIsActive, setEditIsActive] = useState(true);

  const validation = useMemo(() => {
    const errors: string[] = [];
    if (name.trim().length < 1) errors.push('Name is required.');
    if (name.trim().length > 100) errors.push('Name must be 100 characters or less.');
    // `parseWholeSum`, not `Number`: the field groups its digits now, and
    // `Number('250 000')` is NaN — which would have called every real rate
    // invalid and, with the editor autosaved, refused to write any of them.
    const rate = parseWholeSum(ratePerPersonText);
    if (rate === null) errors.push('Rate per person must be a non-negative number.');
    return { errors };
  }, [name, ratePerPersonText]);

  const editValidation = useMemo(() => {
    const errors: string[] = [];
    if (editName.trim().length < 1) errors.push('Name is required.');
    if (editName.trim().length > 100) errors.push('Name must be 100 characters or less.');
    // `parseWholeSum`, not `Number`: the field groups its digits now, and
    // `Number('250 000')` is NaN — which would have called every real rate
    // invalid and, with the editor autosaved, refused to write any of them.
    const rate = parseWholeSum(editRatePerPersonText);
    if (rate === null) errors.push('Rate per person must be a non-negative number.');
    return { errors };
  }, [editName, editRatePerPersonText]);

  const createMutation = useMutation({
    mutationFn: () => {
      if (validation.errors.length > 0) throw new Error(validation.errors[0]);
      return tableCategoryService.create({
        name: name.trim(),
        includedCategories: serializeCats(selectedCats),
        packageItems: selectedItemIds.map((id) => ({ menuItemId: id, servings: servingsById[id] ?? 1 })),
        ratePerPerson: parseSumToTiyin(ratePerPersonText) ?? 0,
        tableType,
        eventType,
        hotAppetizerCount,
        description: description.trim() || undefined,
        photos,
        isActive: true,
      });
    },
    onSuccess: async () => {
      setName('');
      setSelectedCats([]);
      setSelectedItemIds([]);
      setServingsById({});
      setRatePerPersonText('0');
      setTableType('ADULT');
      setEventType('OTHERS');
      setHotAppetizerCount(3);
      setDescription('');
      setPhotos([]);
      await queryClient.invalidateQueries({ queryKey: ['tableCategories'] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Omit<TableCategory, 'packageItems'>> & { packageItems?: { menuItemId: string; servings: number }[] } }) =>
      tableCategoryService.update(id, data),
    // Autosaved, so a write no longer closes the editor: this form is long
    // enough that being thrown out of it on each save would be unusable.
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tableCategories'] });
    },
  });

  const deleteMutation = useMutation<void, Error, string>({
    mutationFn: (id) => tableCategoryService.remove(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tableCategories'] });
    },
  });

  const startEditing = (category: TableCategory) => {
    setEditingId(category.id);
    setEditName(category.name);
    setEditSelectedCats(parseCats(category.includedCategories));
    setEditSelectedItemIds((category.packageItems ?? []).map((pi) => pi.menuItem.id));
    setEditServingsById(Object.fromEntries((category.packageItems ?? []).map((pi) => [pi.menuItem.id, pi.servings ?? 1])));
    setEditRatePerPersonText(formatSumInput(category.ratePerPerson));
    setEditTableType(category.tableType === 'CHILDREN' ? 'CHILDREN' : 'ADULT');
    // Only NAHOR and OTHERS remain; legacy FOTIHA/TUI collapse into OTHERS.
    setEditEventType(category.eventType === 'NAHOR' ? 'NAHOR' : 'OTHERS');
    setEditHotAppetizerCount(category.hotAppetizerCount ?? 3);
    setEditDescription(category.description || '');
    setEditPhotos(category.photos ?? []);
    setEditIsActive(category.isActive);
  };

  // Null while the package is not writable — an empty name, or a rate that is
  // still being typed. This is a PRICE, and autosave sees every keystroke on the
  // way to it: `parseSumToTiyin('')` is 0, so without the guard, clearing the
  // rate to retype it would publish a free banquet package for a second.
  const editPayload = useMemo(() => {
    if (!editingId || editValidation.errors.length > 0) return null;
    return {
      id: editingId,
      data: {
        name: editName.trim(),
        includedCategories: serializeCats(editSelectedCats),
        packageItems: editSelectedItemIds.map((id) => ({ menuItemId: id, servings: editServingsById[id] ?? 1 })),
        ratePerPerson: parseSumToTiyin(editRatePerPersonText) ?? 0,
        tableType: editTableType,
        eventType: editEventType,
        hotAppetizerCount: editHotAppetizerCount,
        description: editDescription.trim() || undefined,
        photos: editPhotos,
        isActive: editIsActive,
      },
    };
  }, [editingId, editValidation, editName, editSelectedCats, editSelectedItemIds, editServingsById,
      editRatePerPersonText, editTableType, editEventType, editHotAppetizerCount,
      editDescription, editPhotos, editIsActive]);

  const autosave = useAutosave({
    value: editPayload,
    enabled: editPayload !== null,
    save: (payload) => (payload ? updateMutation.mutateAsync(payload) : Promise.resolve()),
  });

  const canSubmit = validation.errors.length === 0 && !createMutation.isPending;

  return (
    <main className="tablet-fade-in" style={{ maxWidth: 1280, margin: '0 auto', padding: '28px 20px', position: 'relative', zIndex: 1 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
        <h1 className="adm-title" style={{ margin: 0 }}>{t('table_categories_management')}</h1>
        {/* The create panel is hidden by default; this button reveals it. */}
        <Button type="button" onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? t('hide_form') : `+ ${t('create_table_category')}`}
        </Button>
      </div>

      {/* ── Create form ── */}
      {showCreate && (
      <section className="adm-card tablet-fade-up adm-section">
        <h3 className="adm-heading" style={{ marginTop: 0, marginBottom: 16 }}>{t('create_table_category')}</h3>
        <form
          onSubmit={(e) => { e.preventDefault(); if (!canSubmit) return; createMutation.mutate(); }}
          style={{ display: 'grid', gap: 14 }}
        >
          <div className="form-grid-2">
            <label style={{ display: 'grid', gap: 6 }}>
              {t('name')}
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('table_category_name_placeholder')} />
            </label>
            <label style={{ display: 'grid', gap: 6 }}>
              {t('rate_per_person')}
              <MoneyInput value={ratePerPersonText} onChange={setRatePerPersonText} />
            </label>
          </div>

          <div className="form-grid-2">
            <label style={{ display: 'grid', gap: 6 }}>
              {t('table_type')}
              <select className="adm-input" value={tableType}
                onChange={(e) => setTableType(e.target.value as 'ADULT' | 'CHILDREN')}>
                <option value="ADULT">{t('table_type_adult')}</option>
                <option value="CHILDREN">{t('table_type_children')}</option>
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6 }}>
              {t('table_event_type')}
              <select className="adm-input" value={eventType}
                onChange={(e) => setEventType(e.target.value as TableEventType)}>
                <option value="NAHOR">{t('table_event_nahor')}</option>
                <option value="OTHERS">{t('table_event_events')}</option>
              </select>
            </label>
          </div>

          <label style={{ display: 'grid', gap: 6, maxWidth: 240 }}>
            {t('hot_appetizer_count')}
            {/* NumberField, not a raw <input>: bound straight to the number and
                clamped on every keystroke, the box could not be emptied — the
                pre-filled "3" survived every backspace, so typing 5 gave 35. */}
            <NumberField min={1} max={20} className="adm-input" value={hotAppetizerCount}
              onChange={(n) => setHotAppetizerCount(clampHotAppetizers(n))} />
          </label>

          <FoodPackageSection
            selectedCats={selectedCats}
            onCatsChange={setSelectedCats}
            selectedItemIds={selectedItemIds}
            onItemIdsChange={setSelectedItemIds}
            servingsById={servingsById}
            onServingsChange={(id, n) => setServingsById((prev) => ({ ...prev, [id]: n }))}
            allMenuItems={allMenuItems}
            locale={locale}
          />

          <PhotosField photoUrls={photos} onChange={setPhotos} />

          <label style={{ display: 'grid', gap: 6 }}>
            {t('description_optional')}
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            <Button type="submit" disabled={!canSubmit}>
              {createMutation.isPending ? t('creating') : t('create_category')}
            </Button>
            {validation.errors.length > 0 && <span style={{ color: '#b00020' }}>{validation.errors[0]}</span>}
            {createMutation.isError && (
              <span style={{ color: '#b00020' }}>
                {createMutation.error instanceof Error ? createMutation.error.message : t('failed_to_create_category')}
              </span>
            )}
          </div>
        </form>
      </section>
      )}

      {isLoading && <p>{t('loading_table_categories')}</p>}
      {isError && <p>{t('failed_to_load_table_categories')}</p>}

      {/* ── List ── */}
      {categories && (
        <section className="adm-card tablet-fade-up adm-section" style={{ animationDelay: '80ms' }}>
          <h3 className="adm-heading" style={{ marginTop: 0, marginBottom: 16 }}>{t('all_categories')}</h3>
          {categories.length === 0 ? (
            <p className="adm-empty">{t('no_table_categories_yet')}</p>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {categories.map((category, idx) => (
                <div key={category.id} className="adm-card adm-card-hover tablet-fade-up" style={{ padding: 14, animationDelay: `${idx * 50}ms` }}>
                  {editingId === category.id ? (
                    // ── Edit form ──
                    <div style={{ display: 'grid', gap: 14 }}>
                      <div className="form-grid-2" style={{ gap: 8 }}>
                        <label style={{ display: 'grid', gap: 4 }}>
                          {t('name')}
                          <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
                        </label>
                        <label style={{ display: 'grid', gap: 4 }}>
                          {t('rate_dollar')}
                          <MoneyInput value={editRatePerPersonText} onChange={setEditRatePerPersonText} />
                        </label>
                      </div>

                      <div className="form-grid-2">
                        <label style={{ display: 'grid', gap: 4 }}>
                          {t('table_type')}
                          <select className="adm-input" value={editTableType}
                            onChange={(e) => setEditTableType(e.target.value as 'ADULT' | 'CHILDREN')}>
                            <option value="ADULT">{t('table_type_adult')}</option>
                            <option value="CHILDREN">{t('table_type_children')}</option>
                          </select>
                        </label>
                        <label style={{ display: 'grid', gap: 4 }}>
                          {t('table_event_type')}
                          <select className="adm-input" value={editEventType}
                            onChange={(e) => setEditEventType(e.target.value as TableEventType)}>
                            <option value="NAHOR">{t('table_event_nahor')}</option>
                            <option value="OTHERS">{t('table_event_events')}</option>
                          </select>
                        </label>
                      </div>

                      <label style={{ display: 'grid', gap: 4, maxWidth: 240 }}>
                        {t('hot_appetizer_count')}
                        <NumberField min={1} max={20} className="adm-input" value={editHotAppetizerCount}
                          onChange={(n) => setEditHotAppetizerCount(clampHotAppetizers(n))} />
                      </label>

                      <FoodPackageSection
                        selectedCats={editSelectedCats}
                        onCatsChange={setEditSelectedCats}
                        selectedItemIds={editSelectedItemIds}
                        onItemIdsChange={setEditSelectedItemIds}
                        servingsById={editServingsById}
                        onServingsChange={(id, n) => setEditServingsById((prev) => ({ ...prev, [id]: n }))}
                        allMenuItems={allMenuItems}
                        locale={locale}
                      />

                      <label style={{ display: 'grid', gap: 4 }}>
                        {t('description')}
                        <Input value={editDescription} onChange={(e) => setEditDescription(e.target.value)} />
                      </label>

                      <PhotosField photoUrls={editPhotos} onChange={setEditPhotos} />

                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.9em' }}>
                        <input type="checkbox" checked={editIsActive} onChange={(e) => setEditIsActive(e.target.checked)} />
                        {t('active')}
                      </label>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <Button variant="secondary" onClick={() => setEditingId(null)}>
                          {t('done')}
                        </Button>
                        <AutosaveStatus state={autosave.state} onRetry={autosave.retry} t={t} />
                      </div>
                      {editValidation.errors.length > 0 && (
                        <div style={{ color: '#b00020', fontSize: '0.9em' }}>{editValidation.errors[0]}</div>
                      )}
                    </div>
                  ) : (
                    // ── Read view ──
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                        {/* Photos strip */}
                        {(category.photos ?? []).length > 0 && (
                          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                            {(category.photos ?? []).slice(0, 4).map((url, i) => (
                              <img
                                key={i}
                                {...thumbProps(getPhotoUrl(url), 56)}
                                alt=""
                                style={{ width: 56, height: 44, objectFit: 'cover', borderRadius: 4 }}
                              />
                            ))}
                            {(category.photos ?? []).length > 4 && (
                              <div style={{
                                width: 56, height: 44, borderRadius: 4,
                                background: 'rgba(var(--adm-bg-rgb),0.6)', display: 'flex',
                                alignItems: 'center', justifyContent: 'center',
                                fontSize: 12, color: 'rgba(var(--lx-s, 226,232,240), calc(0.6 + var(--lx-boost, 0)))', fontWeight: 600,
                                border: '1px solid rgba(var(--lx-w, 255,255,255), 0.08)',
                              }}>
                                +{(category.photos ?? []).length - 4}
                              </div>
                            )}
                          </div>
                        )}
                        <div>
                          <strong style={{ color: 'var(--lx-f8fafc, #f8fafc)', fontSize: 15 }}>
                            {category.name}
                            {category.tableType === 'CHILDREN' && (
                              <span className="adm-badge" style={{ marginLeft: 8, background: 'rgba(236,72,153,0.16)', color: 'var(--lx-f9a8d4, #f9a8d4)', border: '1px solid rgba(236,72,153,0.35)' }}>
                                {t('table_type_children')}
                              </span>
                            )}
                          </strong>
                          <p style={{ margin: '3px 0 0', fontSize: 12, color: 'rgba(var(--lx-s, 226,232,240), calc(0.55 + var(--lx-boost, 0)))' }}>
                            {t('rate')}: <span style={{ color: 'var(--adm-accent)', fontWeight: 600 }}>{formatSum(category.ratePerPerson)}</span>
                            {!category.isActive && <span style={{ color: 'var(--lx-fca5a5, #fca5a5)' }}> • {t('inactive')}</span>}
                          </p>
                          {parseCats(category.includedCategories).length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                              {parseCats(category.includedCategories).map((cat) => (
                                <span key={cat} className="adm-badge" style={{ background: 'rgba(59,130,246,0.15)', color: 'var(--lx-93c5fd, #93c5fd)', border: '1px solid rgba(59,130,246,0.3)' }}>
                                  {t(CATEGORY_LABEL_KEY[cat])}
                                </span>
                              ))}
                            </div>
                          )}
                          {(category.packageItems ?? []).length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                              {(category.packageItems ?? []).map((pi) => (
                                <span key={pi.id} className="adm-badge" style={{ background: 'rgba(34,197,94,0.15)', color: 'var(--lx-86efac, #86efac)', border: '1px solid rgba(34,197,94,0.3)' }}>
                                  {pi.menuItem.name}
                                  <span style={{ marginLeft: 4, color: 'rgba(var(--lx-g, 134,239,172), calc(0.7 + var(--lx-boost, 0)))', fontWeight: 700 }}>× {pi.servings ?? 1}</span>
                                </span>
                              ))}
                            </div>
                          )}
                          {category.description && (
                            <p style={{ margin: '6px 0 0', fontSize: 12, color: 'rgba(var(--lx-s, 226,232,240), calc(0.5 + var(--lx-boost, 0)))' }}>{category.description}</p>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        <button
                          onClick={() => startEditing(category)}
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
                          onClick={() => deleteMutation.mutate(category.id)}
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
                    </div>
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
