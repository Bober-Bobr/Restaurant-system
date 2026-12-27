import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EVENT_TYPE_KEY } from '../utils/eventHistory';
import { translate, type Locale } from '../utils/translate';

const read = (path: string) => readFileSync(join(__dirname, path), 'utf8');
const ledger = read('ExpenseLedgerPage.tsx');
const extras = read('AdditionalExpensesPage.tsx');
const report = read('OwnerHallsSection.tsx');
const LOCALES: Locale[] = ['en', 'ru', 'uz'];

describe('the departments say when, not what', () => {
  it('names the time of day first, in every language', () => {
    expect(LOCALES.map((locale) => ['dept_nahor', 'dept_fotiha', 'dept_tui'].map((key) => translate(key as never, locale)))).toEqual([
      ['Morning (Nakhor)', 'Lunch (Fotiha)', 'Evening (Wedding)'],
      ['Утро (Нахор)', 'Обед (Фотиха)', 'Вечер (Свадьба)'],
      ['Ertalab (Nahor)', 'Tushlik (Fotiha)', 'Kechqurun (Toy)'],
    ]);
  });

  it('leaves the table packages with the event itself', () => {
    const pages = [read('TabletMenuPage.tsx'), read('AdminTableCategoriesPage.tsx'), read('../components/TableCategoriesSlider.tsx')];
    for (const page of pages) {
      expect(page).not.toMatch(/'dept_/);
      expect(page).toContain("'table_event_nahor'");
    }
    expect(translate('table_event_nahor', 'en')).toBe('Nahor');
  });
});

describe('a booking in the ledger', () => {
  const row = ledger.slice(ledger.indexOf('const typeKey ='));
  it('says what it is, and its hall where there are several', () => {
    expect(row).toContain('{t(typeKey)}');
    expect(row).toMatch(/manyHalls && \([\s\S]{0,200}booking\.hallName \?\? t\('ledger_hall_none'\)/);
  });
  it('has a name for every event type the database holds', () => {
    const schema = read('../../../api/prisma/schema.prisma');
    const types = schema.slice(schema.indexOf('enum EventType {')).split('}')[0].split('\n').slice(1)
      .map((line) => line.trim().split(/\s/)[0]).filter((word) => /^[A-Z_]+$/.test(word));
    expect(types.length).toBeGreaterThan(5);
    for (const type of types) expect(EVENT_TYPE_KEY[type], type).toBeTruthy();
  });
});

describe('every expense can name its hall', () => {
  it('has a picker on each row, saved and new', () => {
    // product, new product, line, new line, guests without a booking
    expect(ledger.match(/<HallPicker /g)).toHaveLength(5);
    expect(extras.match(/<HallPicker /g)).toHaveLength(2);
  });
  it('is told what "automatic" means everywhere', () => {
    expect(ledger.match(/auto=\{event\.autoHall\}/g)).toHaveLength(9);
    expect(extras.match(/auto=\{day\.autoHall\}/g)).toHaveLength(2);
  });
});

describe('the owner\'s halls', () => {
  it('never prints spending that nobody recorded as a zero', () => {
    expect(report).toContain("one.hasLedger ? money(one.total.spentCents) : '—'");
    expect(report).toContain('one.hasLedger ? figures.profit.spentCents : null');
  });
  it('shows what belongs to no one hall as a row of its own', () => {
    expect(report).toContain("showNone && row('none', t('rep_no_hall'), one.noHall)");
  });
  it('left nothing asking for the old areas report', () => {
    const sources = readdirSync(join(__dirname, '../services')).map((file) => read(`../services/${file}`));
    expect([...sources, read('OwnerReportsPage.tsx')].join('')).not.toContain('reports/areas');
  });
});
