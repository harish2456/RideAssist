import { Router } from 'express';
import * as adminController from '../controllers/adminController';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { validateBody } from '../middleware/validate';
import {
  adminRefundSchema,
  adminRespondTicketSchema,
  adminToggleDriverSchema,
  adminUpdatePlatformSchema,
  adminUpdateSubscriptionSchema,
} from '../models/phase2Schemas';

const router = Router();

router.use(requireAuth, requireRole('admin', 'super_admin'));

router.get('/overview', adminController.getOverview);
router.get('/drivers', adminController.listDrivers);
router.patch(
  '/drivers/:userId/status',
  validateBody(adminToggleDriverSchema),
  adminController.toggleDriverStatus
);

router.get('/subscriptions', adminController.listSubscriptions);
router.patch(
  '/subscriptions/:subscriptionId',
  validateBody(adminUpdateSubscriptionSchema),
  adminController.updateSubscription
);

router.get('/payments', adminController.listPayments);
router.post(
  '/payments/:transactionId/refund',
  validateBody(adminRefundSchema),
  adminController.refundPayment
);

router.get('/platforms', adminController.listPlatforms);
router.patch(
  '/platforms/:platformId',
  validateBody(adminUpdatePlatformSchema),
  adminController.updatePlatform
);

router.get('/support-tickets', adminController.listSupportTickets);
router.patch(
  '/support-tickets/:ticketId',
  validateBody(adminRespondTicketSchema),
  adminController.respondSupportTicket
);

export default router;
