import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AdminRole } from '@prisma/client';
import { MENU_WRITERS, PACKAGE_WRITERS, photoLibraryGate, writesOnlyBy } from './writers.js';

const SRC = join(__dirname, '..');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

type Caller = { role?: string; invite?: boolean };
const run = (gate: (...args: never[]) => void, method: string, { role, invite }: Caller) => {
  let status = 200;
  const response = { status: (s: number) => { status = s; return { json: () => {} }; } };
  gate({ method, admin: role ? { role } : undefined, inviteUser: invite ? { id: 'i' } : undefined } as never, response as never, (() => {}) as never);
  return status;
};
const refused = (gate: (...args: never[]) => void, method: string) =>
  Object.values(AdminRole).filter((role) => run(gate, method, { role }) === 403);

describe('the restaurant\'s set-up is changed by its admins and read by everybody', () => {
  const STAFF = ['EMPLOYEE', 'KITCHEN', 'SMALL_KITCHEN', 'CATERING_EMPLOYEE', 'HOSTESS'];

  it('no floor or kitchen role may change dishes, halls or packages', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      for (const roles of [MENU_WRITERS, PACKAGE_WRITERS]) {
        expect(refused(writesOnlyBy(roles) as never, method), method).toEqual(expect.arrayContaining(STAFF));
      }
    }
  });

  it('and all of them may still read, or the kitchen could not name a dish', () => {
    for (const method of ['GET', 'HEAD']) expect(refused(writesOnlyBy(MENU_WRITERS) as never, method)).toEqual([]);
  });

  it('every admin keeps the pages they have', () => {
    expect([...MENU_WRITERS].sort()).toEqual(['ADMIN', 'CATERING_ADMIN', 'CHIEF_ADMIN', 'MANAGER', 'OWNER', 'SUPERVISOR']);
    // The Food Admin has no page for table packages or paid services.
    expect([...PACKAGE_WRITERS].sort()).toEqual(['ADMIN', 'CHIEF_ADMIN', 'MANAGER', 'OWNER', 'SUPERVISOR']);
  });

  it('the photo library: uploads also from the plaque builder and v-invite, removal by an admin only', () => {
    const gate = photoLibraryGate as never;
    expect(run(gate, 'POST', { role: 'NFC_MAKER' })).toBe(200);
    expect(run(gate, 'POST', { invite: true })).toBe(200);
    expect(run(gate, 'GET', { invite: true })).toBe(200);
    expect(run(gate, 'DELETE', { role: 'SUPERVISOR' })).toBe(200);
    for (const who of [{ invite: true }, { role: 'NFC_MAKER' }, { role: 'KITCHEN' }, {}]) expect(run(gate, 'DELETE', who), JSON.stringify(who)).toBe(403);
    expect(run(gate, 'POST', { role: 'CATERING_EMPLOYEE' })).toBe(403);
  });
});

describe('no route behind the sign-in changes anything without asking who is calling', () => {
  // The gap this closes was invisible because nothing looked for it: a router
  // mounted with no role, whose handlers checked none either.
  const app = read('app.ts');
  const files = new Map([...app.matchAll(/import \{ (\w+) \} from '(\.\/modules\/[^']+)\.js'/g)].map((m) => [m[1], `${m[2]}.ts`]));
  const mounts = [...app.matchAll(/protectedApi\.use\('([^']+)',([\s\S]*?)(\w+)\);/g)];

  // Decided inside, and covered by their own tests.
  const OWN_RULE: Record<string, string> = { '/shell-settings': 'resolveShellSystem' };

  for (const [, path, middle, router] of mounts) {
    it(path, () => {
      const source = read(files.get(router)!);
      if (OWN_RULE[path]) { expect(source).toContain(OWN_RULE[path]); return; }
      if (/requireRole\(|writesOnlyBy\(/.test(middle)) return;
      // Otherwise every changing route names its roles itself: requireRole, or a
      // const made from it.
      const named = [...source.matchAll(/const (\w+) = requireRole\(/g)].map((m) => m[1]);
      const open = source.split('\n')
        .filter((line) => /^router\.(post|put|patch|delete)\(/.test(line))
        .filter((line) => !line.includes('requireRole(') && !named.some((n) => line.includes(`${n},`)));
      expect(open).toEqual([]);
    });
  }

  it('and it did look at them all', () => {
    expect(mounts.length).toBeGreaterThan(12);
    expect(app).toContain('hostessGate, photoLibraryGate, photoRoutes');
  });
});
