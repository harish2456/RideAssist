import { Router } from 'express';
import * as subscriptionController from '../controllers/subscriptionController';
import { requireAuth } from '../middleware/auth';
import { validateBody } from '../middleware/validate';
import { cancelSubscriptionSchema } from '../models/phase2Schemas';

const router = Router();

router.get('/plans', subscriptionController.getPlans);

router.use(requireAuth);
router.get('/current', subscriptionController.getCurrentSubscription);
router.get('/history', subscriptionController.getSubscriptionHistory);
router.post('/cancel', validateBody(cancelSubscriptionSchema), subscriptionController.cancelSubscription);

export default router;
