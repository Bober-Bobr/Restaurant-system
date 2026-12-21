import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// ── What a phone downloads to open company.v-menu.uz ────────────────────────
const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel: string) => fs.readFileSync(path.join(WEB, rel), 'utf8');

/** Every file reached by static imports: what arrives before anything is drawn. */
function reach(...roots: string[]): Set<string> {
  const seen = new Set<string>();
  const walk = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) return;
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm)) {
      const base = path.resolve(path.dirname(file), m[1]);
      const hit = [base, `${base}.ts`, `${base}.tsx`].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
      if (hit) walk(hit);
    }
  };
  for (const root of roots) walk(path.join(WEB, root));
  return new Set([...seen].map((f) => path.relative(WEB, f)));
}

const HEAVY = ['src/app/App.tsx', 'src/utils/translate.ts', 'src/pages/OwnerReportsPage.tsx', 'src/components/DevicesPanel.tsx'];
const CHARTS = 'src/components/charts/Charts.tsx';

describe('the Company Owner’s app arrives alone', () => {
  it('its shell and its notes bring neither the admin app, the dictionary nor the charts', () => {
    const files = reach('src/appMain.tsx', 'src/company/CompanyRoot.tsx', 'src/company/NotesPage.tsx');
    expect(files).toContain('src/company/NoteEditor.tsx');
    expect(files).toContain('src/services/http.ts');
    for (const one of [...HEAVY, CHARTS]) expect(files.has(one), one).toBe(false);
  });

  it('the overview adds the charts and nothing else heavy', () => {
    const files = reach('src/company/OverviewPage.tsx');
    expect(files).toContain(CHARTS);
    for (const one of HEAVY) expect(files.has(one), one).toBe(false);
  });

  it('opens on the notes, under the logo', () => {
    const root = read('src/company/CompanyRoot.tsx');
    expect(root).toContain('<Navigate to="/notes" replace />');
    expect(root.indexOf("to: '/notes'")).toBeLessThan(root.indexOf("to: '/overview'"));
    expect(root).toMatch(/<img className="co-logo" src=\{logoSrc\}/);
    // The bare address asks for the notes' own files, not the overview's.
    expect(read('vite.config.ts')).toMatch(/\^\\\\\/overview[^\n]*companyOverview\)\)\}:\$\{JSON\.stringify\(filesOf\(ROOTS\.company\)/);
  });

  it('is picked by host, and its files are asked for from index.html', () => {
    expect(read('src/appMain.tsx')).toContain("isCompanyHost() ? lazy(() => import('./company/CompanyRoot'))");
    expect(read('vite.config.ts')).toContain("'/src/company/CompanyRoot.tsx', '/src/company/NotesPage.tsx'");
    // 26 typefaces that block the first paint, for the designers only.
    expect(read('index.html')).toMatch(/page \|\| \/\^company\\\.\/\.test\(host\)/);
  });

  it('nothing in it loops or blurs', () => {
    const css = read('src/company/company.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toContain('infinite');
    expect(css.replace(/backdrop-filter: none/g, '')).not.toContain('backdrop-filter');
  });
});

describe('a Company Owner is sent to their own address', () => {
  it('from the login page, with the session, and from the root', () => {
    expect(read('src/pages/LoginPage.tsx')).toMatch(/role === 'COMPANY_OWNER'\) \{\s+window\.location\.href = buildSubdomainUrl\('company', \{\s+_at:/);
    expect(read('src/app/App.tsx')).toMatch(/role === 'COMPANY_OWNER'[\s\S]{0,90}\{\s+window\.location\.href = buildSubdomainBase\('company'\)/);
  });

  it('and only the Chief Admin’s page offers the role', () => {
    expect(read('src/pages/ChiefAdminPage.tsx')).toContain("['COMPANY_OWNER', ");
    // Named in the Users page's two label maps and nowhere on the owner's page,
    // whose labels come from utils/roleLabels.ts.
    expect(read('src/pages/AdminUsersPage.tsx').match(/COMPANY_OWNER/g)).toHaveLength(2);
    expect(read('src/pages/OwnerCabinetPage.tsx')).not.toContain('COMPANY_OWNER');
  });
});
