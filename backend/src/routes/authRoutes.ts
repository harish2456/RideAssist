import { Router } from 'express';
import * as authController from '../controllers/authController';
import { requireAuth } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { authRateLimiter } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import {
    adminChangePasswordSchema,
    adminLoginSchema,
    driverProfileSchema,
    fcmTokenSchema,
    logoutSchema,
    refreshSessionSchema,
    requestOtpSchema,
    verifyOtpSchema,
} from '../models/authSchemas';

const router = Router();

// Public authentication routes
router.post('/request-otp', authRateLimiter, validateBody(requestOtpSchema), authController.requestOtp);
router.post('/verify-otp', authRateLimiter, validateBody(verifyOtpSchema), authController.verifyOtp);
router.post('/refresh', authRateLimiter, validateBody(refreshSessionSchema), authController.refreshSession);
router.post('/admin-login', authRateLimiter, validateBody(adminLoginSchema), authController.adminLogin);

// Authenticated driver/user routes
router.get('/me', requireAuth, authController.getMe);
router.put('/profile', requireAuth, validateBody(driverProfileSchema), authController.upsertProfile);
router.post('/fcm-token', requireAuth, validateBody(fcmTokenSchema), authController.updateFcmToken);
router.post('/logout', requireAuth, validateBody(logoutSchema), authController.logout);
router.post('/logout-all', requireAuth, authController.logoutAll);
router.delete('/account', requireAuth, requireRole('driver'), authController.deleteAccount);
router.get('/sessions', requireAuth, authController.listSessions);

// RBAC verification & password endpoints for admin sessions
router.get('/admin/me', requireAuth, requireRole('admin', 'super_admin'), authController.adminAuthPing);
router.post(
    '/admin/change-password',
    requireAuth,
    requireRole('admin', 'super_admin'),
    validateBody(adminChangePasswordSchema),
    authController.changeAdminPassword
);

export default router;

