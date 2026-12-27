import { AdminRole } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../../middleware/auth.middleware.js';
import { ATTEMPT_SOURCES, ATTEMPT_STEPS, saveAttempt } from '../../utils/bookingAttempts.js';
import { DEFAULT_SECTION } from '../../utils/section.js';

const router = Router();

const attemptSchema = z.object({
  source: z.enum(ATTEMPT_SOURCES),
  step: z.enum(ATTEMPT_STEPS).optional(),
  customerName: z.string().trim().max(120).optional(),
  customerPhone: z.string().trim().max(40).optional(),
  eventDate: z.string().datetime().optional().transform((value) => (value ? new Date(value) : undefined)),
});

// The roles that may create a booking (event.routes.ts): they are the ones who begin one.
router.put('/:id', requireRole(AdminRole.CHIEF_ADMIN, AdminRole.MANAGER, AdminRole.OWNER, AdminRole.ADMIN, AdminRole.SUPERVISOR, AdminRole.HOSTESS, AdminRole.EMPLOYEE), async (request, response) => {
  const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
  await saveAttempt(request.restaurantId!, request.section ?? DEFAULT_SECTION, id, attemptSchema.parse(request.body), request.admin!.username);
  response.status(204).send();
});

export { router as bookingAttemptRouter };
