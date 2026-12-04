import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TableCategory } from '../types/domain';
import { tableCategoryPhotos, visibleTableCategories } from './TableCategoriesSlider';

const tc = (over: Partial<TableCategory>): TableCategory => ({
  id: 'x', name: 'X', includedCategories: '', ratePerPerson: 0, isActive: true, ...over,
});

describe('View tables slider', () => {
  it('shows active packages only, in the section order', () => {
    const list = [
      tc({ id: 'c', sortOrder: 2 }),
      tc({ id: 'off', sortOrder: 0, isActive: false }),
      tc({ id: 'a', sortOrder: 0 }),
      tc({ id: 'b', sortOrder: 1 }),
    ];
    expect(visibleTableCategories(list).map((one) => one.id)).toEqual(['a', 'b', 'c']);
  });

  it('uses the gallery, else the single photo, else nothing', () => {
    expect(tableCategoryPhotos({ photos: ['1.jpg', '2.jpg'], photoUrl: '0.jpg' })).toEqual(['1.jpg', '2.jpg']);
    expect(tableCategoryPhotos({ photos: [], photoUrl: '0.jpg' })).toEqual(['0.jpg']);
    expect(tableCategoryPhotos({})).toEqual([]);
    // A Json column can hold anything; a string must not spread into letters.
    expect(tableCategoryPhotos({ photos: 'oops' as unknown as string[] })).toEqual([]);
  });

  it('sits beside New booking in the Small Banquets header and leads on to /book', () => {
    const layout = readFileSync(join(__dirname, '../app/SupervisorLayout.tsx'), 'utf8');
    const tables = layout.indexOf('className="svr-tables"');
    const book = layout.indexOf('className="svr-book"');
    expect(tables).toBeGreaterThan(0);
    expect(book).toBeGreaterThan(tables);
    expect(layout).toMatch(/onNewBooking=\{\(\) => \{ setTablesOpen\(false\); navigate\('\/book'\); \}\}/);
  });

  it('is portalled and offers Back and New booking', () => {
    const src = readFileSync(join(__dirname, 'TableCategoriesSlider.tsx'), 'utf8');
    expect(src).toContain('createPortal(');
    expect(src).toContain("className=\"tcs-back\" onClick={onClose}");
    expect(src).toContain("className=\"tcs-book\" onClick={onNewBooking}");
  });
});
