import { AdminRole } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { requireRole } from './auth.middleware.js';

/**
 * Who may CHANGE a restaurant's own set-up: its dishes, halls, table packages,
 * paid services and photo library.
 *
 * Those routers were written when every restaurant account was an admin's and
 * checked no role, so a waiter's or a cook's login could rewrite the menu. The
 * pages never offered it; the server did not refuse it. Reading stays open to
 * every restaurant account: the kitchen names dishes and halls, and the tablet
 * draws them.
 *
 * Positive lists, so a role added later can change nothing until it is named.
 */
const PLATFORM: AdminRole[] = [AdminRole.CHIEF_ADMIN, AdminRole.MANAGER, AdminRole.OWNER];

/** Dishes, subcategories, halls and the photo library: every restaurant-side admin. */
export const MENU_WRITERS: AdminRole[] = [...PLATFORM, AdminRole.ADMIN, AdminRole.SUPERVISOR, AdminRole.CATERING_ADMIN];

/** Table packages and paid services: the two banquet sections' admins. The food side sells neither. */
export const PACKAGE_WRITERS: AdminRole[] = [...PLATFORM, AdminRole.ADMIN, AdminRole.SUPERVISOR];

/** Putting a file in the library, which the plaque builder does as well. */
export const PHOTO_UPLOADERS: AdminRole[] = [...MENU_WRITERS, AdminRole.NFC_MAKER];

/** Reads pass; anything else needs one of these roles. */
export const writesOnlyBy = (roles: AdminRole[]) => {
  const guard = requireRole(...roles);
  return (request: Request, response: Response, next: NextFunction): void => {
    if (request.method === 'GET' || request.method === 'HEAD') { next(); return; }
    guard(request, response, next);
  };
};

/**
 * The photo library is shared with v-invite.uz, whose users have no v-menu role.
 * They may add their own pictures. REMOVING one takes a menu admin: a file is
 * named in the address and carries no owner, so nobody else can be shown to
 * have put it there.
 */
export const photoLibraryGate = (request: Request, response: Response, next: NextFunction): void => {
  if (request.method === 'GET' || request.method === 'HEAD') { next(); return; }
  if (request.inviteUser && request.method === 'POST') { next(); return; }
  const allowed = request.method === 'POST' ? PHOTO_UPLOADERS : MENU_WRITERS;
  if (request.admin && allowed.includes(request.admin.role)) { next(); return; }
  response.status(403).json({ message: 'Forbidden' });
};
