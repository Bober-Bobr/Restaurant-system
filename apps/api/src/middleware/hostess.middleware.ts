import type { NextFunction, Request, Response } from 'express';

/**
 * What a HOSTESS may call — an ALLOW-LIST, so everything else is closed.
 *
 * She sees the calendar and the table packages and takes new bookings. Hiding
 * the other pages would not be enough, and the per-role lists elsewhere say who
 * may CHANGE things, not who may read them. A route added later is closed to her until
 * it is written here.
 *
 * Two rules need the row and live in the services: she may change only a
 * booking she took herself, and only a DAY's tables, never the standing plan.
 */
const ALLOWED: [method: string, path: RegExp][] = [
  ['GET', /^\/events(\/\d+)?$/],
  ['POST', /^\/events$/],
  ['PATCH', /^\/events\/\d+$/],
  ['PUT', /^\/booking-attempts\/[^/]+$/],
  ['GET', /^\/(halls|table-categories|menu-items|subcategories|extra-services|restaurants)$/],
  ['GET', /^\/floor-map(\/day)?$/],
  ['POST', /^\/floor-map\/areas\/[^/]+\/day-layout$/],
  ['POST', /^\/floor-map\/tables(\/merge)?$/],
  ['PATCH', /^\/floor-map\/tables\/[^/]+$/],
  ['DELETE', /^\/floor-map\/tables\/[^/]+$/],
  ['POST', /^\/orders\/booking$/],
];

export function hostessMayCall(method: string, path: string): boolean {
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return ALLOWED.some(([m, re]) => m === method && re.test(clean));
}

export const hostessGate = (request: Request, response: Response, next: NextFunction): void => {
  if (request.admin?.role === 'HOSTESS' && !hostessMayCall(request.method, request.path)) {
    response.status(403).json({ message: 'Forbidden' });
    return;
  }
  next();
};
