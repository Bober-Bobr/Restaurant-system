import { AdminRole } from '@prisma/client';
import { Router } from 'express';
import { requireRole } from '../../middleware/auth.middleware.js';
import { EventController } from './event.controller.js';

const router = Router();
const controller = new EventController();

// All authenticated roles (incl. EMPLOYEE) can read events
router.get('/', controller.list.bind(controller));
router.get('/:eventId', controller.getById.bind(controller));
// Who did what to this booking. Whoever may change bookings may read it.
router.get('/:eventId/activity', requireRole(AdminRole.CHIEF_ADMIN, AdminRole.MANAGER, AdminRole.OWNER, AdminRole.ADMIN, AdminRole.SUPERVISOR), controller.activity.bind(controller));

// Changing a booking is for admins. SUPERVISOR is in the list on the same footing as
// ADMIN — the Small Banquets section has the same capabilities — and the rows
// it can touch are confined to its own section by `requireRestaurant`, not by
// this line.
//
// EMPLOYEE takes bookings on the banquet tablet, so may CREATE one and change none.
// HOSTESS may create, and update ONLY a booking she took herself: the wizard
// creates it first and writes the menu onto it next (`assertMayChange`).
router.post('/', requireRole(AdminRole.CHIEF_ADMIN, AdminRole.MANAGER, AdminRole.OWNER, AdminRole.ADMIN, AdminRole.SUPERVISOR, AdminRole.HOSTESS, AdminRole.EMPLOYEE), controller.create.bind(controller));
router.patch('/:eventId', requireRole(AdminRole.CHIEF_ADMIN, AdminRole.MANAGER, AdminRole.OWNER, AdminRole.ADMIN, AdminRole.SUPERVISOR, AdminRole.HOSTESS), controller.update.bind(controller));
router.post('/:eventId/reschedule', requireRole(AdminRole.CHIEF_ADMIN, AdminRole.MANAGER, AdminRole.OWNER, AdminRole.ADMIN, AdminRole.SUPERVISOR), controller.reschedule.bind(controller));
router.post('/:eventId/payments', requireRole(AdminRole.CHIEF_ADMIN, AdminRole.MANAGER, AdminRole.OWNER, AdminRole.ADMIN, AdminRole.SUPERVISOR), controller.addPayment.bind(controller));
// Changes to the invoice total — the same roles that take payments.
router.post('/:eventId/adjustments', requireRole(AdminRole.CHIEF_ADMIN, AdminRole.MANAGER, AdminRole.OWNER, AdminRole.ADMIN, AdminRole.SUPERVISOR), controller.addAdjustment.bind(controller));
router.delete('/:eventId/payments/:paymentId', requireRole(AdminRole.CHIEF_ADMIN, AdminRole.MANAGER, AdminRole.OWNER, AdminRole.ADMIN, AdminRole.SUPERVISOR), controller.removePayment.bind(controller));
router.delete('/:eventId', requireRole(AdminRole.CHIEF_ADMIN, AdminRole.MANAGER, AdminRole.OWNER, AdminRole.ADMIN, AdminRole.SUPERVISOR), controller.remove.bind(controller));

export { router as eventRouter };
