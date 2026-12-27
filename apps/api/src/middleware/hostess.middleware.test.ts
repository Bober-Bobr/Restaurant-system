import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hostessGate, hostessMayCall } from './hostess.middleware.js';

/**
 * The hostess's rights are an allow-list, so this reads EVERY route the API has
 * behind a sign-in and checks which ones she can reach. Several routers check no
 * role at all, which is why a hidden menu item would not have been enough.
 */
const SRC = join(__dirname, '..');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

const app = read('app.ts');
const routerFile = new Map([...app.matchAll(/import \{ (\w+) \} from '(\.\/modules\/[^']+)\.js'/g)].map((m) => [m[1], `${m[2]}.ts`]));
const mounts = [...app.matchAll(/protectedApi\.use\('([^']+)',([\s\S]*?)(\w+)\);/g)].map((m) => ({ path: m[1], router: m[3] }));

const routes = mounts.flatMap(({ path, router }) =>
  [...read(routerFile.get(router)!).matchAll(/router\.(get|post|put|patch|delete)\('([^']*)'/g)].map((m) => ({
    method: m[1].toUpperCase(),
    path: `${path}${m[2] === '/' ? '' : m[2]}`,
  })));

/** The same route as a caller would write it. Event numbers are digits, the rest are cuids. */
const asCalled = (path: string) => path.replace(/:eventId/g, '42').replace(/:\w+/g, 'cmabc123def456ghi789jkl0');

describe('what a hostess can reach', () => {
  it('reads the whole protected API', () => {
    expect(readdirSync(join(SRC, 'modules')).length).toBeGreaterThan(20);
    expect(mounts.length).toBeGreaterThan(12);
    expect(routes.length).toBeGreaterThan(80);
  });

  it('is exactly this, and a route added later is closed to her', () => {
    const open = routes.filter((r) => hostessMayCall(r.method, asCalled(r.path))).map((r) => `${r.method} ${r.path}`);
    expect(open.sort()).toEqual([
      'DELETE /floor-map/tables/:id',
      'GET /events',
      'GET /events/:eventId',
      'GET /extra-services',
      'GET /floor-map',
      'GET /floor-map/day',
      'GET /halls',
      'GET /menu-items',
      'GET /restaurants',
      'GET /subcategories',
      'GET /table-categories',
      'PATCH /events/:eventId',
      'PATCH /floor-map/tables/:id',
      'POST /events',
      'POST /floor-map/areas/:id/day-layout',
      'POST /floor-map/tables',
      'POST /floor-map/tables/merge',
      'POST /orders/booking',
      'PUT /booking-attempts/:id',
    ]);
  });

  it('and is not talked round by a trailing slash, a longer path or another method', () => {
    expect(hostessMayCall('GET', '/events/')).toBe(true);
    for (const [method, path] of [
      ['DELETE', '/events/42'], ['POST', '/events/42/payments'], ['POST', '/events/42/adjustments'],
      ['GET', '/events/42/activity'], ['DELETE', '/halls/abc'], ['POST', '/menu-items'], ['PATCH', '/floor-map/areas/abc'],
      ['GET', '/menu-items/admin/all'], ['HEAD', '/events'], ['PUT', '/events/42'], ['GET', '/'],
    ]) expect(hostessMayCall(method, path), `${method} ${path}`).toBe(false);
  });

  it('is asked before any router, on the photo library too, and only of her', () => {
    expect(app.indexOf('protectedApi.use(hostessGate)')).toBeGreaterThan(app.indexOf('protectedApi.use(adminAuthMiddleware)'));
    expect(app.indexOf('protectedApi.use(hostessGate)')).toBeLessThan(app.indexOf("protectedApi.use('/events'"));
    expect(app).toContain("app.use('/api/photos', adminOrInviteAuthMiddleware, hostessGate, photoLibraryGate, photoRoutes)");
    const run = (role: string) => {
      const next = vi.fn();
      const json = vi.fn();
      hostessGate({ admin: { role }, method: 'DELETE', path: '/halls/abc' } as never, { status: () => ({ json }) } as never, next);
      return next.mock.calls.length;
    };
    expect(run('HOSTESS')).toBe(0);
    expect(run('SUPERVISOR')).toBe(1);
  });
});
