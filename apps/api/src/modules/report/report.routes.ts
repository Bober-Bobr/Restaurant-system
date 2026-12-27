import { Router } from 'express';
import { ReportController } from './report.controller.js';

const router = Router();
const controller = new ReportController();

// Mounted behind requireRole(OWNER, CHIEF_ADMIN, COMPANY_OWNER) in app.ts, and deliberately NOT
// behind requireRestaurant: an owner's own `restaurantId` is null and they own
// several, so the restaurant is resolved per request from what they actually own
// (report.scope.ts). Reads only, no writes — this router has no POST/PATCH at
// all, which is what makes it safe to hand an owner every system's prices.
router.get('/scope', controller.scope.bind(controller));
router.get('/overview', controller.overview.bind(controller));
router.get('/finance', controller.finance.bind(controller));
router.get('/calendar', controller.calendar.bind(controller));
router.get('/halls', controller.halls.bind(controller));
router.get('/funnel', controller.funnel.bind(controller));
router.get('/menu', controller.menu.bind(controller));
router.get('/staff', controller.staff.bind(controller));

export { router as reportRouter };
