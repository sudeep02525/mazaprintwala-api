import express from 'express';
import {
  initiatePayment,
  verifyRazorpayPayment,
  handleRazorpayWebhook,
  confirmPaymentDemo,
  reconcilePending,
} from '../controllers/payment.controller.js';
import { optionalAuth, authenticate } from '../middleware/auth.middleware.js';
import { authorize } from '../middleware/rbac.middleware.js';
import { ROLES } from '../constants/roles.constants.js';

const router = express.Router();

// Webhook route (must receive raw body for HMAC signature verification)
router.post('/webhook/razorpay', express.json(), handleRazorpayWebhook);

// Protected/Session routes
router.use(optionalAuth);

router.post('/initiate', initiatePayment);
router.post('/verify-razorpay', verifyRazorpayPayment);
router.post('/confirm-demo', confirmPaymentDemo);
// Recovery job: it walks every pending attempt and creates orders, so it must not
// be callable by anyone who finds the URL.
router.post('/reconcile', authenticate, authorize(ROLES.SUPER_ADMIN), reconcilePending);

export default router;
