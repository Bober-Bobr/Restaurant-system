import { Router, type Request } from 'express';
import { z } from 'zod';
import type { Actor } from '../events/event.activity.js';
import { addAdjustmentSchema, addPaymentSchema } from '../events/event.schema.js';
import { BillService } from './bill.service.js';

// Mounted behind requireRole(OWNER, RESTAURANT_MANAGER, CHIEF_ADMIN) in app.ts.
// WHICH bills is decided per call, from the database (billRestaurants).
const router = Router();
const service = new BillService();

const uidOf = (request: Request) => z.object({ uid: z.string().cuid() }).parse(request.params).uid;
const actorOf = (request: Request): Actor => ({ id: request.admin!.id, username: request.admin!.username, role: request.admin!.role });

router.get('/', async (request, response) => {
  const { restaurantId } = z.object({ restaurantId: z.string().trim().optional() }).parse(request.query);
  response.json(await service.list(request.admin!, restaurantId || undefined));
});
router.get('/:uid/activity', async (request, response) => {
  response.json(await service.activity(request.admin!, uidOf(request)));
});
router.get('/:uid/print', async (request, response) => {
  response.json(await service.printData(request.admin!, uidOf(request)));
});
router.post('/:uid/payments', async (request, response) => {
  const { amountCents, note } = addPaymentSchema.parse(request.body);
  await service.addPayment(request.admin!, uidOf(request), amountCents, note, actorOf(request));
  response.status(204).send();
});
router.delete('/:uid/payments/:paymentId', async (request, response) => {
  const { paymentId } = z.object({ paymentId: z.string().cuid() }).parse(request.params);
  await service.removePayment(request.admin!, uidOf(request), paymentId, actorOf(request));
  response.status(204).send();
});
router.post('/:uid/adjustments', async (request, response) => {
  const { amountCents, comment } = addAdjustmentSchema.parse(request.body);
  await service.adjust(request.admin!, uidOf(request), amountCents, comment, actorOf(request));
  response.status(204).send();
});
router.put('/:uid/deadline', async (request, response) => {
  const { debtDeadline } = z.object({ debtDeadline: z.string().datetime().nullable() }).parse(request.body);
  await service.setDeadline(request.admin!, uidOf(request), debtDeadline ? new Date(debtDeadline) : null, actorOf(request));
  response.status(204).send();
});
router.post('/:uid/close', async (request, response) => {
  await service.close(request.admin!, uidOf(request), actorOf(request));
  response.status(204).send();
});

export { router as billRouter };
