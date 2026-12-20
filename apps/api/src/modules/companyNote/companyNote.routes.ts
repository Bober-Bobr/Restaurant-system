import { Router } from 'express';
import { CompanyNoteController } from './companyNote.controller.js';

const router = Router();
const controller = new CompanyNoteController();

// Mounted behind requireRole(COMPANY_OWNER) in app.ts. The fixed paths come
// before `/:id`, or "summary" would be read as a note's id.
router.get('/', controller.list.bind(controller));
router.get('/summary', controller.summary.bind(controller));
router.get('/categories', controller.categories.bind(controller));
router.post('/categories', controller.addCategory.bind(controller));
router.delete('/categories/:id', controller.removeCategory.bind(controller));
router.get('/:id', controller.get.bind(controller));
router.put('/:id', controller.save.bind(controller));
router.post('/:id/trash', controller.trash.bind(controller));
router.post('/:id/restore', controller.restore.bind(controller));
router.delete('/:id', controller.destroy.bind(controller));

export { router as companyNoteRouter };
