import { AdminRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import createHttpError from 'http-errors';
import { canSetWorkArea, hasWorkArea, isWorkArea, workAreaOf, type WorkArea } from '../../utils/workArea.js';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { AuthRepository } from './auth.repository.js';
import { isServiceRole } from '../performer/performer.kind.js';

const ACCESS_TOKEN_EXPIRY = '15m';
const REFRESH_TOKEN_EXPIRY = '7d';

export type AuthResponse = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  username: string;
  role: AdminRole;
  restaurantId: string | null;
  restaurantName: string | null;
  /** Which floor this person is working — see utils/workArea.ts. */
  workArea: WorkArea;
};

export type DeviceInfo = { userAgent?: string | null; ipAddress?: string | null };

// Roles that only exist because a restaurant bought the matching module. The
// platform roles (CHIEF_ADMIN, COMPANY_OWNER, MANAGER, OWNER, RESTAURANT_MANAGER, NFC_MAKER)
// are not restaurant-scoped and are never gated here.
//
// SUPERVISOR, SMALL_KITCHEN and HOSTESS are deliberately absent: Small Banquets ships
// without an entitlement of its own, so there is no column to gate it on and
// inventing one silently would lock the section behind a switch nobody was told
// to turn on. SMALL_KITCHEN in particular must NOT borrow `moduleBanquet` from
// the KITCHEN role it copies — the two sections are separate products, and a
// restaurant running only Small Banquets would find its cooks locked out by a
// switch belonging to a module it never bought. When the section is sold
// separately, these are the lines that change.
const MODULE_BY_ROLE: Partial<Record<AdminRole, 'moduleBanquet' | 'moduleCatering'>> = {
  [AdminRole.ADMIN]: 'moduleBanquet',
  [AdminRole.EMPLOYEE]: 'moduleBanquet',
  [AdminRole.KITCHEN]: 'moduleBanquet',
  [AdminRole.CATERING_ADMIN]: 'moduleCatering',
  // A waiter belongs to the food-service product, so the same entitlement gates
  // them — on login AND on refresh, so revoking the module ends live sessions.
  [AdminRole.CATERING_EMPLOYEE]: 'moduleCatering',
};

const MODULE_DENIED: Record<'moduleBanquet' | 'moduleCatering', string> = {
  moduleBanquet: 'The banquet module is not active for this restaurant. Contact the platform administrator.',
  moduleCatering: 'The catering module is not active for this restaurant. Contact the platform administrator.',
};

// Food Employees belong to the food-service product and are managed only by the
// people who run it: the platform Chief Admin, the restaurant's Owner, and the
// restaurant's Food Admin. A banquet ADMIN neither creates nor sees them.
//
// Stated once, enforced on BOTH the create path and the list path — hiding a
// role from a dropdown is presentation, not a permission.
const FOOD_EMPLOYEE_MANAGERS: AdminRole[] = [
  AdminRole.CHIEF_ADMIN,
  AdminRole.OWNER,
  AdminRole.CATERING_ADMIN,
];

export function canManageFoodEmployees(role: AdminRole): boolean {
  return FOOD_EMPLOYEE_MANAGERS.includes(role);
}

// The Small Banquets section's own staff: the SUPERVISOR who runs it, the
// SMALL_KITCHEN that cooks for it and the HOSTESS who books it. All are pinned to SMALL_BANQUET by
// `sectionForRole`, and stating them as one list is what stops a third
// small-banquet role being added later with only half these rules applied to it.
const SMALL_BANQUET_ROLES: AdminRole[] = [AdminRole.SUPERVISOR, AdminRole.SMALL_KITCHEN, AdminRole.HOSTESS];

export function isSmallBanquetRole(role: AdminRole): boolean {
  return SMALL_BANQUET_ROLES.includes(role);
}

// A Small Banquets account is created by the platform or by the restaurant's
// owner, and by nobody else — a banquet ADMIN runs the other section and has no
// business over this one. Same shape as the rule above, and enforced on the
// create path AND the list path for the same reason: a banquet ADMIN sharing a
// restaurant with a small-banquet account should not see it at all, rather than
// see one every action on it returns 403 for.
//
// Note what this does NOT say: a banquet ADMIN may create a KITCHEN, and the
// obvious reading of "SMALL_KITCHEN behaves like KITCHEN" would let them create
// one of those too. It must not — that is the other section's staff, and the
// rule here is the section's boundary, not the role's job description.
const SMALL_BANQUET_STAFF_MANAGERS: AdminRole[] = [AdminRole.CHIEF_ADMIN, AdminRole.OWNER];

export function canManageSmallBanquetStaff(role: AdminRole): boolean {
  return SMALL_BANQUET_STAFF_MANAGERS.includes(role);
}

// The two accounts that reach EVERY restaurant on the platform. Only a Chief
// Admin may hand one out, take one away or delete one. Checked on create, on a
// change of role (the role given AND the role the account holds now) and on
// delete — a manager who could do any one of the three could undo the others.
const PLATFORM_WIDE_ROLES: AdminRole[] = [AdminRole.CHIEF_ADMIN, AdminRole.COMPANY_OWNER];

export function canGrantRole(callerRole: AdminRole, role: AdminRole): boolean {
  return callerRole === AdminRole.CHIEF_ADMIN || !PLATFORM_WIDE_ROLES.includes(role);
}

const NOT_GRANTABLE = 'Only the Chief Admin can manage Company Owner and Chief Admin accounts.';

/**
 * Set somebody's work area — their own, or a member of staff's.
 *
 * The rule itself is `canSetWorkArea` in utils/workArea.ts, shared with the web
 * so the control and the endpoint cannot disagree about who may press it. Two
 * refusals, and they are different facts: a role that has no floor at all
 * (400 — there is nothing to set), and somebody else's floor you may not touch
 * (403).
 */
export class AuthService {
  constructor(private readonly authRepository: AuthRepository) {}

  // Gate a restaurant-scoped role on its module. Called on login AND on refresh,
  // so revoking a module ends live sessions within the 15-minute access-token
  // window instead of waiting for the user to sign out.
  private async assertModuleAccess(role: AdminRole, restaurantId: string | null): Promise<void> {
    const required = MODULE_BY_ROLE[role];
    if (!required) return;
    // No restaurant assigned yet — nothing to check; other guards handle it.
    if (!restaurantId) return;
    const restaurant = await this.authRepository.findRestaurantById(restaurantId);
    if (!restaurant) return;
    if (!restaurant[required]) throw createHttpError(403, MODULE_DENIED[required]);
  }

  // Same rule applied when granting a role rather than using one, so the UI
  // refuses up front instead of minting an account that is rejected at login.
  // A null restaurant is allowed through on purpose: the Chief Admin creates
  // staff first and assigns the restaurant in a second step, and that step runs
  // this check too. The login gate is the backstop either way.
  private async assertModuleAssignable(role: AdminRole, restaurantId: string | null): Promise<void> {
    const required = MODULE_BY_ROLE[role];
    if (!required || !restaurantId) return;
    const restaurant = await this.authRepository.findRestaurantById(restaurantId);
    if (!restaurant) throw createHttpError(404, 'Restaurant not found');
    if (!restaurant[required]) throw createHttpError(403, MODULE_DENIED[required]);
  }

  async register(
    username: string,
    password: string,
    options: { restaurantName?: string; role?: AdminRole },
    device: DeviceInfo = {}
  ): Promise<AuthResponse> {
    // This endpoint is PUBLIC. It makes one thing: a restaurant and the ADMIN who
    // runs it. It used to honour whatever role the request named, so anybody
    // could make themselves a Chief Admin. Refused out loud rather than ignored:
    // a caller asking for another role must not be told it worked.
    if (options.role && options.role !== AdminRole.ADMIN) {
      throw createHttpError(403, 'Accounts with this role are created by an administrator.');
    }

    const taken = await this.authRepository.findByUsername(username);
    if (taken) throw createHttpError(409, 'Username already taken');

    if (!options.restaurantName?.trim()) {
      throw createHttpError(400, 'Restaurant name is required.');
    }
    const restaurantName = options.restaurantName.trim();

    const existing = await this.authRepository.findRestaurantByName(restaurantName);
    if (existing) throw createHttpError(409, 'An admin for this restaurant already exists.');

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await this.authRepository.createAdminWithRestaurant(username, passwordHash, restaurantName);
    return this.issueTokenPair(user.id, user.username, user.role, user.restaurantId, { device });
  }

  async login(username: string, password: string, device: DeviceInfo = {}): Promise<AuthResponse> {
    const user = await this.authRepository.findByUsername(username);
    if (!user) throw createHttpError(401, 'Invalid username or password');

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) throw createHttpError(401, 'Invalid username or password');

    await this.assertModuleAccess(user.role, user.restaurantId);

    return this.issueTokenPair(user.id, user.username, user.role, user.restaurantId, { device });
  }

  async refreshAccessToken(sessionId: string, providedRefreshToken: string): Promise<AuthResponse> {
    const session = await this.authRepository.findSessionById(sessionId);
    if (!session) throw createHttpError(401, 'Session not found');

    const valid = await bcrypt.compare(providedRefreshToken, session.refreshTokenHash);
    if (!valid) throw createHttpError(401, 'Invalid or expired refresh token');

    const user = await this.authRepository.findById(session.userId);
    if (!user) throw createHttpError(401, 'User not found');

    await this.assertModuleAccess(user.role, user.restaurantId);

    return this.issueTokenPair(user.id, user.username, user.role, user.restaurantId, { sessionId });
  }

  async logout(sessionId: string): Promise<void> {
    try {
      await this.authRepository.deleteSession(sessionId);
    } catch {
      // Session already gone — treat as success.
    }
  }

  async listSessions(userId: string, currentSessionId: string | null) {
    const sessions = await this.authRepository.listSessionsByUser(userId);
    return sessions.map((s) => ({ ...s, isCurrent: s.id === currentSessionId }));
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const session = await this.authRepository.findSessionById(sessionId);
    if (!session || session.userId !== userId) {
      throw createHttpError(404, 'Session not found');
    }
    await this.authRepository.deleteSession(sessionId);
  }

  async listUsers() {
    return this.authRepository.listAll();
  }

  async createUserAsChief(
    caller: { id: string; role: AdminRole; restaurantId: string | null },
    payload: { username: string; password: string; role: AdminRole; restaurantId?: string | null }
  ) {
    if (!canGrantRole(caller.role, payload.role)) throw createHttpError(403, NOT_GRANTABLE);
    if (caller.role === AdminRole.OWNER) {
      if (
        payload.role === AdminRole.OWNER ||
        payload.role === AdminRole.CHIEF_ADMIN ||
        payload.role === AdminRole.MANAGER
      ) {
        throw createHttpError(403, 'Owners can only create Administrator, Supervisor, Hostess, Small Banquets Kitchen, Food Admin, Restaurant Manager, Employee, or Kitchen accounts.');
      }
      // Any restaurant an owner assigns must be one they actually own.
      if (payload.restaurantId) {
        const ownedIds = await this.authRepository.findRestaurantIdsByOwner(caller.id);
        if (!ownedIds.includes(payload.restaurantId)) {
          throw createHttpError(403, 'You can only assign your own restaurants.');
        }
      }
      // A restaurant manager must be tied to a restaurant so its events feed the ledger.
      if (payload.role === AdminRole.RESTAURANT_MANAGER && !payload.restaurantId) {
        throw createHttpError(400, 'Select a restaurant for the manager.');
      }
      // A Small Banquets account works inside one restaurant's section. Without
      // a restaurant there is nothing for them to work on and every page would
      // fail on `requireRestaurant` — better to refuse here than to mint an
      // account that cannot do anything.
      if (isSmallBanquetRole(payload.role) && !payload.restaurantId) {
        throw createHttpError(400, payload.role === AdminRole.SUPERVISOR
          ? 'Select a restaurant for the supervisor.'
          : payload.role === AdminRole.HOSTESS
          ? 'Select a restaurant for the hostess.'
          : 'Select a restaurant for the Small Banquets kitchen account.');
      }
    }
    // Food Employees are the food-service product's own staff.
    if (payload.role === AdminRole.CATERING_EMPLOYEE && !canManageFoodEmployees(caller.role)) {
      throw createHttpError(403, 'Only the Owner, Chief Admin or Food Admin can create Food Employee accounts.');
    }
    // Small Banquets staff are created by the platform or the restaurant's
    // owner, and by nobody else. Stated here rather than only in the two role
    // dropdowns, because a dropdown is presentation and this is a permission —
    // the ADMIN / CATERING_ADMIN branch below would refuse it anyway, and this
    // gives the caller the actual reason instead of a generic list.
    if (isSmallBanquetRole(payload.role) && !canManageSmallBanquetStaff(caller.role)) {
      throw createHttpError(403, 'Only the Chief Admin or the restaurant Owner can create Small Banquets accounts.');
    }

    if (caller.role === AdminRole.ADMIN || caller.role === AdminRole.CATERING_ADMIN) {
      // A restaurant ADMIN may also create performers and hosts, who are
      // platform-wide and belong to no restaurant. CATERING_ADMIN may not.
      //
      // The two lists do not overlap on staff: a banquet ADMIN staffs the
      // banquet side (EMPLOYEE), a Food Admin staffs the food-service side
      // (CATERING_EMPLOYEE). Neither can create the other's people.
      const allowed: AdminRole[] = caller.role === AdminRole.ADMIN
        ? [AdminRole.EMPLOYEE, AdminRole.KITCHEN, AdminRole.PERFORMER, AdminRole.HOST]
        : [AdminRole.CATERING_EMPLOYEE, AdminRole.KITCHEN];
      if (!allowed.includes(payload.role)) {
        throw createHttpError(403, caller.role === AdminRole.ADMIN
          ? 'Administrators can only create Employee, Kitchen, Performer or Host accounts.'
          : 'Food Admins can only create Food Employee or Kitchen accounts.');
      }
      if (isServiceRole(payload.role)) {
        // Never inherit the creator's restaurant — a performer or host is not
        // staff of the venue that happened to sign them up.
        payload.restaurantId = null;
      } else {
        // Force the new employee into the admin's restaurant
        const restaurantId = caller.restaurantId
          ?? (await this.authRepository.findById(caller.id))?.restaurantId
          ?? null;
        if (!restaurantId) throw createHttpError(400, 'Administrator has no restaurant assigned.');
        payload.restaurantId = restaurantId;
      }
    }
    // Performers and hosts are never restaurant-scoped, whoever creates them.
    if (isServiceRole(payload.role)) payload.restaurantId = null;
    // A Company Owner sees every restaurant and belongs to none.
    if (payload.role === AdminRole.COMPANY_OWNER) payload.restaurantId = null;
    // A banquet/catering role is only assignable where that module is active —
    // otherwise the account would be created and then refused at login.
    await this.assertModuleAssignable(payload.role, payload.restaurantId ?? null);
    const taken = await this.authRepository.findByUsername(payload.username);
    if (taken) throw createHttpError(409, 'Username already taken');
    const passwordHash = await bcrypt.hash(payload.password, 12);
    const created = await this.authRepository.create(payload.username, passwordHash, payload.role, payload.restaurantId ?? undefined);
    // Never the row itself: it carries the password hash.
    return { id: created.id, username: created.username, role: created.role, restaurantId: created.restaurantId };
  }

  async listUsersForOwner(ownerId: string) {
    return this.authRepository.listByOwner(ownerId);
  }

  // `callerRole` decides visibility, not just the restaurant: a banquet ADMIN
  // shares a restaurant with its Food Employees but has no business managing
  // them, and a list they cannot act on is a list that invites 403s.
  async listUsersForRestaurant(restaurantId: string, callerRole?: AdminRole) {
    const users = await this.authRepository.listByRestaurant(restaurantId);
    if (!callerRole) return users;
    const hidden = new Set<AdminRole>();
    if (!canManageFoodEmployees(callerRole)) hidden.add(AdminRole.CATERING_EMPLOYEE);
    // Both of the other section's roles, not just its supervisor: a banquet
    // ADMIN has no more business with its cooks than with the person running it.
    if (!canManageSmallBanquetStaff(callerRole)) for (const role of SMALL_BANQUET_ROLES) hidden.add(role);
    return hidden.size === 0 ? users : users.filter((user) => !hidden.has(user.role));
  }

  async resolveRestaurantId(userId: string, jwtRestaurantId: string | null): Promise<string | null> {
    if (jwtRestaurantId) return jwtRestaurantId;
    const user = await this.authRepository.findById(userId);
    return user?.restaurantId ?? null;
  }

  async deleteUser(callerId: string, callerRole: AdminRole, targetId: string) {
    if (callerId === targetId) {
      throw createHttpError(400, 'Cannot delete your own account.');
    }
    const target = await this.authRepository.findById(targetId);
    if (!target) throw createHttpError(404, 'User not found');
    if (!canGrantRole(callerRole, target.role)) throw createHttpError(403, NOT_GRANTABLE);

    if ((callerRole === AdminRole.ADMIN || callerRole === AdminRole.CATERING_ADMIN) && target.role !== AdminRole.EMPLOYEE && target.role !== AdminRole.KITCHEN) {
      throw createHttpError(403, 'Administrators can only delete Employee or Kitchen accounts.');
    }
    // Floor staff manage nobody. SMALL_KITCHEN is here for the same reason
    // KITCHEN is, and this is exactly the kind of list a new role gets left out
    // of — leaving it out would have handed the section's cook the ability to
    // delete accounts the role it copies cannot touch.
    if (callerRole === AdminRole.EMPLOYEE || callerRole === AdminRole.KITCHEN || callerRole === AdminRole.SMALL_KITCHEN || callerRole === AdminRole.HOSTESS) {
      throw createHttpError(403, 'Forbidden.');
    }
    await this.authRepository.deleteById(targetId);
  }

  async updateUserCredentials(
    caller: { id: string; role: AdminRole; restaurantId: string | null },
    targetId: string,
    payload: { username?: string; password?: string }
  ) {
    if (payload.username === undefined && payload.password === undefined) {
      throw createHttpError(400, 'Username or password must be provided.');
    }

    const target = await this.authRepository.findById(targetId);
    if (!target) throw createHttpError(404, 'User not found.');

    const isSelf = target.id === caller.id;

    if (caller.role === AdminRole.CHIEF_ADMIN) {
      // Chief admin may edit anyone.
    } else if (caller.role === AdminRole.OWNER) {
      if (!isSelf) {
        if (target.role === AdminRole.CHIEF_ADMIN || target.role === AdminRole.OWNER) {
          throw createHttpError(403, 'Owners cannot manage other Owners or Chief Admins.');
        }
        // Performers and hosts belong to no restaurant, so the restaurant check
        // below can never pass for them. Owners may create them, so they must
        // be able to fix a mistyped password afterwards.
        if (!isServiceRole(target.role)) {
          const ownerRestaurantIds = await this.authRepository.findRestaurantIdsByOwner(caller.id);
          if (!target.restaurantId || !ownerRestaurantIds.includes(target.restaurantId)) {
            throw createHttpError(403, 'Cannot manage users outside your restaurants.');
          }
        }
      }
    } else if (caller.role === AdminRole.ADMIN || caller.role === AdminRole.CATERING_ADMIN) {
      if (!isSelf) {
        // A restaurant ADMIN may also create performers and hosts — and so may
        // edit them. CATERING_ADMIN can do neither.
        const canEditPerformer = caller.role === AdminRole.ADMIN && isServiceRole(target.role);
        if (!canEditPerformer) {
          if (target.role !== AdminRole.EMPLOYEE && target.role !== AdminRole.KITCHEN) {
            throw createHttpError(403, 'Administrators can only edit Employee, Kitchen, Performer or Host accounts.');
          }
          const callerRestId =
            caller.restaurantId ?? (await this.authRepository.findById(caller.id))?.restaurantId ?? null;
          if (!callerRestId || target.restaurantId !== callerRestId) {
            throw createHttpError(403, 'Cannot manage users outside your restaurant.');
          }
        }
      }
    } else {
      throw createHttpError(403, 'Forbidden.');
    }

    const updates: { username?: string; passwordHash?: string } = {};
    if (payload.username !== undefined) {
      const taken = await this.authRepository.findByUsername(payload.username);
      if (taken && taken.id !== targetId) {
        throw createHttpError(409, 'Username already taken.');
      }
      updates.username = payload.username;
    }
    if (payload.password !== undefined) {
      updates.passwordHash = await bcrypt.hash(payload.password, 12);
    }

    return this.authRepository.updateCredentials(targetId, updates);
  }

  async updateUserRole(callerRole: AdminRole, targetId: string, newRole: AdminRole) {
    // CHIEF_ADMIN can assign any role. OWNER can only assign ADMIN/EMPLOYEE/KITCHEN.
    if (callerRole !== AdminRole.CHIEF_ADMIN && callerRole !== AdminRole.OWNER) {
      throw createHttpError(403, 'You cannot change user roles.');
    }
    if (callerRole === AdminRole.OWNER) {
      if (newRole === AdminRole.CHIEF_ADMIN || newRole === AdminRole.MANAGER || newRole === AdminRole.OWNER) {
        throw createHttpError(403, 'Owners can only assign Administrator, Food Admin, Employee, or Kitchen roles.');
      }
    }
    const target = await this.authRepository.findById(targetId);
    if (!target) throw createHttpError(404, 'User not found');
    if (!canGrantRole(callerRole, newRole) || !canGrantRole(callerRole, target.role)) {
      throw createHttpError(403, NOT_GRANTABLE);
    }
    await this.assertModuleAssignable(newRole, target.restaurantId);

    const updated = await this.authRepository.updateRole(targetId, newRole);
    if (newRole === AdminRole.COMPANY_OWNER && target.restaurantId) {
      await this.authRepository.updateRestaurant(targetId, null);
    }
    // Promoting an existing account to performer has to create the profile row
    // too, or they never show up in the public performers list.
    await this.authRepository.ensurePerformerProfile(targetId);
    return updated;
  }

  // Chief Admin reassigns which restaurant a staff user is affiliated with.
  // Owners derive their restaurants from ownership, and Chief Admins are
  // system-wide, so neither can be reassigned this way.
  async updateUserRestaurant(callerRole: AdminRole, targetId: string, restaurantId: string | null) {
    if (callerRole !== AdminRole.CHIEF_ADMIN) {
      throw createHttpError(403, 'Only the Chief Admin can reassign a user\'s restaurant.');
    }
    const target = await this.authRepository.findById(targetId);
    if (!target) throw createHttpError(404, 'User not found');
    if (target.role === AdminRole.CHIEF_ADMIN || target.role === AdminRole.OWNER || target.role === AdminRole.COMPANY_OWNER) {
      throw createHttpError(400, 'This user is not affiliated with a restaurant.');
    }
    if (restaurantId) {
      const restaurant = await this.authRepository.findRestaurantById(restaurantId);
      if (!restaurant) throw createHttpError(404, 'Restaurant not found');
    }
    // The pairing only becomes real here, so this is where a banquet/catering
    // role gets checked against the restaurant it is being moved to.
    await this.assertModuleAssignable(target.role, restaurantId);
    return this.authRepository.updateRestaurant(targetId, restaurantId);
  }

  /**
   * Move somebody between floors — their own, or a member of staff's.
   *
   * Three refusals, and they are three different facts:
   *   · an unknown user is 404;
   *   · a role with no floor at all is 400 — there is nothing to set, and
   *     silently storing one would leave a column nobody reads claiming a
   *     banquet admin works the dining room;
   *   · somebody else's floor, without the standing to set it, is 403.
   *
   * The rule is `canSetWorkArea` (utils/workArea.ts), shared with the web, so
   * the switch and the endpoint cannot disagree about who may press it.
   */
  /** The floor somebody is on, read fresh. Used by `/auth/me`. */
  async workAreaOf(userId: string): Promise<WorkArea> {
    const user = await this.authRepository.findById(userId);
    return workAreaOf(user?.workArea);
  }

  async setWorkArea(
    caller: { id: string; role: AdminRole },
    targetId: string,
    workArea: string,
  ) {
    if (!isWorkArea(workArea)) throw createHttpError(400, 'Unknown work area');
    const target = await this.authRepository.findById(targetId);
    if (!target) throw createHttpError(404, 'User not found');
    if (!hasWorkArea(target.role)) {
      throw createHttpError(400, 'This role does not work a service floor.');
    }
    // Including their own: the floor is an assignment, not a preference, so a
    // waiter asking to move themselves is refused here as well as given no
    // control on the screen.
    if (!canSetWorkArea(caller.role, target.role)) {
      throw createHttpError(403, 'Only a manager can change which floor somebody works.');
    }
    return this.authRepository.updateWorkArea(targetId, workArea);
  }

  private async issueTokenPair(
    userId: string,
    username: string,
    role: AdminRole,
    restaurantId: string | null,
    opts: { sessionId?: string; device?: DeviceInfo }
  ): Promise<AuthResponse> {
    // New login → create a session row; refresh → reuse the existing one.
    let sessionId = opts.sessionId;
    if (!sessionId) {
      const session = await this.authRepository.createSession({
        userId,
        refreshTokenHash: '',
        userAgent: opts.device?.userAgent ?? null,
        ipAddress: opts.device?.ipAddress ?? null,
      });
      sessionId = session.id;
    }

    const accessToken = jwt.sign(
      { sub: userId, username, role, restaurantId, sid: sessionId, type: 'access' },
      env.JWT_SECRET,
      { expiresIn: ACCESS_TOKEN_EXPIRY }
    );

    const refreshToken = jwt.sign(
      { sub: userId, sid: sessionId, type: 'refresh' },
      env.JWT_SECRET,
      { expiresIn: REFRESH_TOKEN_EXPIRY }
    );

    const refreshTokenHash = await bcrypt.hash(refreshToken, 12);
    await this.authRepository.updateSessionToken(sessionId, refreshTokenHash);

    const decoded = jwt.decode(accessToken) as { exp?: number } | null;
    const expiresIn = decoded?.exp ? decoded.exp * 1000 - Date.now() : 15 * 60 * 1000;

    const restaurant = restaurantId
      ? await this.authRepository.findRestaurantById(restaurantId)
      : null;
    // Read here rather than threaded through every caller: it is one read by
    // primary key on a path that already does two, and reading it at the one
    // place that builds the reply is what stops a login and a refresh
    // disagreeing about which floor somebody is on.
    const { workArea } = (await this.authRepository.findById(userId)) ?? { workArea: undefined };

    return {
      accessToken, refreshToken, expiresIn, username, role, restaurantId,
      restaurantName: restaurant?.name ?? null,
      // The floor this person is on, so the first paint after signing in is
      // already the right one — the web would otherwise show general dining
      // for a moment to a waiter working small banquets.
      workArea: workAreaOf(workArea),
    };
  }
}
