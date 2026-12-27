import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import path from 'path';
import { fileURLToPath } from 'url';
import { AdminRole } from '@prisma/client';
import { adminAuthMiddleware, requireRestaurant, requireRole } from './middleware/auth.middleware.js';
import { hostessGate } from './middleware/hostess.middleware.js';
import { MENU_WRITERS, PACKAGE_WRITERS, photoLibraryGate, writesOnlyBy } from './middleware/writers.js';
import { heicUploads } from './middleware/heicUploads.js';
import { imageThumbs } from './middleware/imageThumbs.js';
import { errorMiddleware } from './middleware/error.middleware.js';
import { notFoundMiddleware } from './middleware/notFound.middleware.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { billRouter } from './modules/bill/bill.routes.js';
import { bookingAttemptRouter } from './modules/bookingAttempt/bookingAttempt.routes.js';
import { eventRouter } from './modules/events/event.routes.js';
import { exportRouter } from './modules/export/export.routes.js';
import { menuRouter } from './modules/menu/menu.routes.js';
import { subcategoryRouter } from './modules/subcategory/subcategory.routes.js';
import { pricingRouter } from './modules/pricing/pricing.routes.js';
import { publicApiRouter } from './modules/public/public.routes.js';
import { tableCategoryRouter } from './modules/tableCategory/tableCategory.routes.js';
import { hallRouter } from './modules/hall/hall.routes.js';
import { extraServiceRouter } from './modules/extraService/extraService.routes.js';
import { floorMapRouter } from './modules/floorMap/floorMap.routes.js';
import { shellSettingsRouter } from './modules/shellSettings/shellSettings.routes.js';
import { orderRouter } from './modules/order/order.routes.js';
import { nfcPlaqueRouter } from './modules/nfcPlaque/nfcPlaque.routes.js';
import { performerRouter } from './modules/performer/performer.routes.js';
import { platformContactRouter } from './modules/platformContact/platformContact.routes.js';
import { photoRoutes } from './modules/photos/photo.routes.js';
import { restaurantRouter } from './modules/restaurant/restaurant.routes.js';
import { companyRouter } from './modules/company/company.routes.js';
import { invitationRouter } from './modules/invitation/invitation.routes.js';
import { guestInvitationRouter } from './modules/guestInvitation/guestInvitation.routes.js';
import { designTemplateRouter } from './modules/designTemplate/designTemplate.routes.js';
import { vinviteRouter } from './modules/vinvite/vinvite.routes.js';
import { telegramRouter } from './modules/telegram/telegram.routes.js';
import { adminOrInviteAuthMiddleware } from './modules/vinvite/vinvite.middleware.js';
import { reviewRouter } from './modules/review/review.routes.js';
import { expenseRouter } from './modules/expense/expense.routes.js';
import { reportRouter } from './modules/report/report.routes.js';
import { companyNoteRouter } from './modules/companyNote/companyNote.routes.js';

export const app = express();

app.use(helmet());
app.use(cors({
  origin: true,
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization', 'x-admin-key'],
}));
app.use(express.json({ limit: '1mb' }));

// Serve uploaded photos statically with absolute path.
// Override Helmet's default Cross-Origin-Resource-Policy: same-origin so the
// frontend (different port) can load images via <img> tags.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.resolve(__dirname, '..', 'uploads');

app.use('/uploads', (_req, res, next) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
},
// Photos uploaded BEFORE HEIC was converted on the way in are still on disk and
// still referenced from a dozen tables and several JSON blobs; this hands them
// back as JPEG so they draw. Ahead of express.static, or the static server would
// answer first with `image/heic` and the browser would show nothing.
// `?w=` asks for a resized WebP; anything else passes straight through.
imageThumbs(uploadsDir),
heicUploads(uploadsDir),
express.static(uploadsDir, {
  maxAge: '1y',
  etag: false
}));

app.get('/', (_request, response) => {
  response.json({ name: 'Banquet API', status: 'ok' });
});

app.get('/health', (_request, response) => {
  response.json({ status: 'ok' });
});

app.use('/api/auth', authRouter);
app.use('/api/public', publicApiRouter);

const protectedApi = express.Router();
protectedApi.use(adminAuthMiddleware);
// A hostess may call the few things on her list and nothing else.
protectedApi.use(hostessGate);
protectedApi.use('/events', requireRestaurant, eventRouter);
protectedApi.use('/booking-attempts', requireRestaurant, bookingAttemptRouter);
// The same bills for the people who are not on a restaurant's floor. No
// requireRestaurant: an owner has several, and both sections (bill.scope).
protectedApi.use('/bills', requireRole(AdminRole.OWNER, AdminRole.RESTAURANT_MANAGER, AdminRole.CHIEF_ADMIN), billRouter);
// Everybody on the staff READS these; only an admin changes them (writers.ts).
protectedApi.use('/menu-items', requireRestaurant, writesOnlyBy(MENU_WRITERS), menuRouter);
protectedApi.use('/subcategories', requireRestaurant, writesOnlyBy(MENU_WRITERS), subcategoryRouter);
protectedApi.use('/pricing', requireRestaurant, pricingRouter);
protectedApi.use('/exports', requireRestaurant, exportRouter);
protectedApi.use('/table-categories', requireRestaurant, writesOnlyBy(PACKAGE_WRITERS), tableCategoryRouter);
protectedApi.use('/halls', requireRestaurant, writesOnlyBy(MENU_WRITERS), hallRouter);
protectedApi.use('/extra-services', requireRestaurant, writesOnlyBy(PACKAGE_WRITERS), extraServiceRouter);
// The tablet's and the catering site's visual effects. Which of the two a
// request reaches is decided from the role inside (shellSettings.rules.ts).
protectedApi.use('/shell-settings', requireRestaurant, shellSettingsRouter);
// The Small Banquets floor map. The supervisor who runs the section, plus the
// platform roles that may name a section. NOT the kitchen and not the banquet
// ADMIN: the map is where tables are created and moved, and requireRestaurant
// would scope a banquet ADMIN to the other section's halls anyway. The hostess
// is here because taking a booking is picking tables on this map; she may move
// one day's tables, never the standing plan or an area (`dayOnly`).
protectedApi.use('/floor-map', requireRestaurant,
  requireRole(AdminRole.SUPERVISOR, AdminRole.HOSTESS, AdminRole.CHIEF_ADMIN, AdminRole.OWNER), floorMapRouter);
// Food-service orders (waiter side). Restaurant-scoped: the claim-by-code
// lookup is confined to the caller's own restaurant.
protectedApi.use('/orders', requireRestaurant, orderRouter);
protectedApi.use('/restaurants', restaurantRouter);
// Restaurant Manager expense ledger — scoped to the calling manager, not a restaurant.
protectedApi.use('/expenses', requireRole(AdminRole.RESTAURANT_MANAGER, AdminRole.CHIEF_ADMIN), expenseRouter);
// The owner's Reports page. No requireRestaurant: an OWNER is a platform role
// whose own `restaurantId` is null and who owns several restaurants, so the
// scope is resolved from what they actually own — see report.scope.ts. Read-only,
// which is what makes it safe for this to be the one place all three systems'
// prices are shown side by side.
protectedApi.use('/reports', requireRole(AdminRole.OWNER, AdminRole.CHIEF_ADMIN, AdminRole.COMPANY_OWNER), reportRouter);
// A Company Owner's private notes. No other role, the Chief Admin included.
protectedApi.use('/company-notes', requireRole(AdminRole.COMPANY_OWNER), companyNoteRouter);
protectedApi.use('/companies', companyRouter);
// Performers and hosts: not tied to a restaurant, so no requireRestaurant. Each
// route inside is PERFORMER/HOST-only and scoped to the caller's own id.
protectedApi.use('/performers', performerRouter);
// Invitations: auth middleware is applied inside the router (it's outside the auto-mounted protected API
// because routes use roles directly without requireRestaurant).
app.use('/api/invitations', invitationRouter);
app.use('/api/guest-invitations', guestInvitationRouter);
app.use('/api/design-templates', designTemplateRouter);
app.use('/api/nfc-plaques', nfcPlaqueRouter);
app.use('/api/platform-contacts', platformContactRouter);
// v-invite.uz — standalone invitation-builder product (own users/auth, mixed
// public + authenticated routes handled inside the router).
app.use('/api/vinvite', vinviteRouter);
// Telegram bot: public webhook + manager-facing per-flyer connection endpoints.
app.use('/api/telegram', telegramRouter);
// Photo/audio uploads are shared infrastructure: both v-menu admins and
// v-invite users may upload (the controller tolerates a missing admin context).
app.use('/api/photos', adminOrInviteAuthMiddleware, hostessGate, photoLibraryGate, photoRoutes);
app.use('/api/reviews', reviewRouter);

app.use('/api', protectedApi);

app.use(notFoundMiddleware);
app.use(errorMiddleware);
