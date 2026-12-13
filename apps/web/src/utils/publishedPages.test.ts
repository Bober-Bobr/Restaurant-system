import { describe, expect, it, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fetchPublished, PublishedError, type PublishedPage } from './published';
import { PUBLIC_RU } from '../blocks/publicStrings';
import { translate } from './translate';

// The two pages a guest opens cold — a plaque behind an NFC tag and an
// invitation — are recognised by index.html and given roots of their own.
// Nothing here is visible when it breaks: a page that silently falls back to
// the whole product still draws, only slower. So these pin it down.

const WEB = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');

/** Runs index.html's own recognising script against an address. */
function recognise(href: string) {
  // The recognising script and the font script after it, which reads its answer.
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter((s) => s.includes('__PUBLISHED__'));
  if (!scripts.some((s) => s.includes('__PUBLISHED__ = page'))) throw new Error('index.html no longer sets __PUBLISHED__');
  const url = new URL(href);
  const fetched: string[] = [];
  const written: string[] = [];
  const appended: string[] = [];
  const ctx: Record<string, unknown> = {
    location: { hostname: url.hostname, pathname: url.pathname },
    fetch: (u: string) => { fetched.push(u); return Promise.resolve({ ok: true, json: () => Promise.resolve({ ok: 1 }) }); },
    document: {
      write: (s: string) => written.push(s),
      createElement: () => ({}),
      head: { appendChild: (l: { href?: string }) => appended.push(l.href ?? '') },
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const script of scripts) vm.runInContext(script.replace('%VITE_API_URL%', 'https://api.example/api'), ctx);
  return { page: ctx.__PUBLISHED__ as PublishedPage | null, fetched, blockingFonts: written.length, lazyFonts: appended.length };
}

describe('index.html recognises a published page before anything loads', () => {
  it.each([
    ['https://v-connect.uz/cafe-nur', 'plaque', 'cafe-nur', 'https://api.example/api/public/nfc-plaques/cafe-nur'],
    ['https://www.v-connect.uz/cafe-nur/', 'plaque', 'cafe-nur', 'https://api.example/api/public/nfc-plaques/cafe-nur'],
    ['https://v-invite.uz/aziz-va-madina', 'invite', 'aziz-va-madina', 'https://api.example/api/vinvite/public/aziz-va-madina'],
    ['http://v-invite.local/x', 'invite', 'x', 'https://api.example/api/vinvite/public/x'],
    ['https://event.v-menu.uz/navruz-2027', 'flyer', 'navruz-2027', 'https://api.example/api/public/invitations/navruz-2027'],
  ])('%s is a %s', (href, kind, slug, api) => {
    const r = recognise(href);
    expect(r.page).toMatchObject({ kind, slug });
    // Its data is already being asked for — beside the scripts, not after them.
    expect(r.fetched).toEqual([api]);
    // And it is not handed the designers' 26 families as a blocking stylesheet.
    expect(r.blockingFonts).toBe(0);
  });

  it.each([
    'https://v-connect.uz/', 'https://v-connect.uz/login', 'https://nfc.v-connect.uz/plaques',
    // Every one-segment route of the v-invite APP, which must not be taken for an invitation.
    ...['login', 'main', 'pricing', 'templates', 'notifications', 'devices', 'profile', 'settings'].map((r) => `https://v-invite.uz/${r}`),
    'https://v-invite.uz/', 'https://v-invite.uz/projects/abc',
    'https://banquet.v-menu.uz/sangizar', 'https://v-menu.uz/sangizar',
    // The bare flyer host, and the old <name>.event form, which the app still serves.
    'https://event.v-menu.uz/', 'https://navruz.event.v-menu.uz/',
  ])('%s is not', (href) => {
    const r = recognise(href);
    expect(r.page).toBeNull();
    expect(r.fetched).toEqual([]);
  });

  it('keeps the font list for everything else, and the marketing page its short one', () => {
    expect(recognise('https://banquet.v-menu.uz/x').blockingFonts).toBe(1);
    const main = recognise('https://v-invite.uz/main');
    expect(main.blockingFonts).toBe(0);
    expect(main.lazyFonts).toBe(1);
  });

  it('agrees with the v-invite router about which one-segment paths are its own', () => {
    const app = fs.readFileSync(path.join(WEB, 'src/vinvite/VInviteApp.tsx'), 'utf8');
    const own = [...app.matchAll(/<Route path="\/([a-z-]+)"/g)].map((m) => m[1]);
    const reserved = /\(login\|main\|pricing\|templates\|notifications\|devices\|profile\|settings\)/.exec(html)?.[0];
    expect(reserved, 'index.html list moved').toBeTruthy();
    for (const r of own) expect(reserved, `v-invite route /${r} would be read as an invitation`).toContain(r);
  });
});

describe('fetchPublished', () => {
  afterEach(() => { delete (globalThis as { window?: unknown }).window; });
  const withPage = (page: PublishedPage | null) => { (globalThis as { window?: unknown }).window = { __PUBLISHED__: page }; };

  it('uses the early request once, then asks again', async () => {
    withPage({ kind: 'plaque', slug: 'a', data: Promise.resolve({ v: 'early' }) });
    const fallback = vi.fn(async () => ({ v: 'late' }));
    expect(await fetchPublished('plaque', 'a', fallback)).toEqual({ v: 'early' });
    expect(fallback).not.toHaveBeenCalled();
    expect(await fetchPublished('plaque', 'a', fallback)).toEqual({ v: 'late' });
  });

  it('does not hand one page the other\'s data', async () => {
    withPage({ kind: 'invite', slug: 'a', data: Promise.resolve({ v: 'early' }) });
    expect(await fetchPublished('plaque', 'a', async () => ({ v: 'late' }))).toEqual({ v: 'late' });
    expect(await fetchPublished('invite', 'b', async () => ({ v: 'late' }))).toEqual({ v: 'late' });
  });

  it('takes a 404 as the answer, and a lost request as a reason to ask again', async () => {
    const missing = Promise.reject({ status: 404 });
    missing.catch(() => {});
    withPage({ kind: 'plaque', slug: 'a', data: missing });
    await expect(fetchPublished('plaque', 'a', async () => ({}))).rejects.toBeInstanceOf(PublishedError);

    const lost = Promise.reject(new TypeError('Failed to fetch'));
    lost.catch(() => {});
    withPage({ kind: 'plaque', slug: 'a', data: lost });
    expect(await fetchPublished('plaque', 'a', async () => ({ v: 'retried' }))).toEqual({ v: 'retried' });
  });
});

// ── What each published root may download ───────────────────────────────────
// Follows the STATIC imports from a root (type-only and dynamic ones are not
// downloaded with it) and fails on anything that would put a product back on
// the page.
function reach(root: string): Set<string> {
  const seen = new Set<string>();
  const walk = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    if (!/\.(tsx?)$/.test(file)) return;
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/^import\s+(?!type\b)([^'"]*?)\s*from\s*['"]([^'"]+)['"]|^import\s+['"]([^'"]+)['"]/gm)) {
      const names = m[1] ?? '';
      const spec = m[2] ?? m[3];
      if (/^\{\s*(type\s+\w+\s*,?\s*)+\}$/.test(names.trim())) continue;
      if (!spec.startsWith('.')) { seen.add(`pkg:${spec}`); continue; }
      const base = path.resolve(path.dirname(file), spec.replace(/\?raw$/, ''));
      const hit = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
      if (hit) walk(hit);
    }
  };
  walk(path.join(WEB, root));
  return new Set([...seen].map((f) => f.replace(`${WEB}/`, '')));
}

describe('a published page downloads only itself', () => {
  // Mounted with React alone: none of what the products share may come back.
  const PRODUCT = [
    'src/app/App.tsx', 'src/appMain.tsx', 'src/index.css', 'src/utils/translate.ts', 'src/services/http.ts',
    'src/store/auth.store.ts', 'pkg:axios', 'pkg:@tanstack/react-query', 'pkg:react-router-dom',
  ];

  it.each([
    ['src/vconnect/PlaqueRoot.tsx', 'src/vconnect/PublicPlaquePage.tsx', ['src/vinvite/i18n.ts']],
    ['src/pages/FlyerRoot.tsx', 'src/pages/PublicInvitationPage.tsx', ['src/vinvite/i18n.ts']],
    ['src/vinvite/PublishedInviteRoot.tsx', 'src/vinvite/PublicVInvitePage.tsx',
      ['src/vinvite/VInviteApp.tsx', 'src/vinvite/LandingPage.tsx', 'src/vinvite/templates/index.ts', 'src/vinvite/api.ts']],
  ])('%s reaches its page and nothing of the products', (root, page, own) => {
    const files = reach(root);
    expect(files).toContain(page);
    expect(files).toContain('src/published.css');
    for (const banned of [...PRODUCT, ...own]) {
      expect(files.has(banned), `${banned} is back on a page a guest opens`).toBe(false);
    }
  });

  it('the entry itself reaches nothing but the dispatch', () => {
    const files = [...reach('src/main.tsx')].filter((f) => !f.startsWith('pkg:'));
    expect(files.sort()).toEqual(['src/main.tsx', 'src/utils/published.ts']);
  });

  it('main.tsx picks the roots from what index.html recognised', () => {
    const main = fs.readFileSync(path.join(WEB, 'src/main.tsx'), 'utf8');
    expect(main).toMatch(/kind === 'plaque'\) void import\('\.\/vconnect\/PlaqueRoot'\)/);
    expect(main).toMatch(/kind === 'flyer'\) void import\('\.\/pages\/FlyerRoot'\)/);
    expect(main).toMatch(/kind === 'invite'\) void import\('\.\/vinvite\/PublishedInviteRoot'\)/);
    expect(main).toMatch(/else void import\('\.\/appMain'\)/);
    const vite = fs.readFileSync(path.join(WEB, 'vite.config.ts'), 'utf8');
    expect(vite).toContain("'/src/vconnect/PlaqueRoot.tsx'");
    expect(vite).toContain("'/src/vinvite/PublishedInviteRoot.tsx'");
    expect(vite).toContain("'/src/pages/FlyerRoot.tsx'");
    // The preload script is written in where index.html marks, above the font list.
    expect(html.indexOf('<!-- preload-root:')).toBeGreaterThan(html.indexOf('__PUBLISHED__ = page'));
    expect(html.indexOf('<!-- preload-root:')).toBeLessThan(html.indexOf('document.write'));
  });
});

describe('the six words a plaque prints', () => {
  it('match translate.ts', () => {
    for (const [key, value] of Object.entries(PUBLIC_RU)) {
      expect(value, key).toBe(translate(key as Parameters<typeof translate>[0], 'ru'));
    }
  });
});
