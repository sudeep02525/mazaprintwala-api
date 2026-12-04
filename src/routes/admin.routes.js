import express from 'express';
import * as adminController from '../controllers/admin.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorize } from '../middleware/rbac.middleware.js';
import { ROLES } from '../constants/roles.constants.js';

const router = express.Router();

router.use(authenticate);

// Dashboard stats (Super Admin & Admin)
router.get('/stats', authorize(ROLES.ADMIN), adminController.getDashboardStats);

// Orders & QC (Orders read: Admin, Support, Production; Status update: Admin, Production)
router.get('/orders', authorize(ROLES.ADMIN, ROLES.SUPPORT, ROLES.PRODUCTION), adminController.getAllOrdersAdmin);
router.patch('/orders/:id/status', authorize(ROLES.ADMIN, ROLES.PRODUCTION), adminController.updateOrderStatus);

// Customers list (Super Admin & Admin)
router.get('/users', authorize(ROLES.ADMIN), adminController.getAllUsersAdmin);

// Team & Roles Management (Super Admin only)
router.get('/team', authorize(ROLES.SUPER_ADMIN), adminController.getTeamUsersAdmin);
router.patch('/users/:id/role', authorize(ROLES.SUPER_ADMIN), adminController.updateUserRoleAdmin);

// Reports & Analytics (Super Admin only)
router.get('/reports', authorize(ROLES.SUPER_ADMIN), adminController.getReportsAdmin);

// Delivery Rules Management (Super Admin only)
router.get('/delivery-rules', authorize(ROLES.SUPER_ADMIN), adminController.getDeliveryRulesAdmin);
router.post('/delivery-rules', authorize(ROLES.SUPER_ADMIN), adminController.createDeliveryRuleAdmin);
router.put('/delivery-rules/:id', authorize(ROLES.SUPER_ADMIN), adminController.updateDeliveryRuleAdmin);
router.delete('/delivery-rules/:id', authorize(ROLES.SUPER_ADMIN), adminController.deleteDeliveryRuleAdmin);

// Store Settings Management (Super Admin only)
router.get('/settings', authorize(ROLES.SUPER_ADMIN), adminController.getSettingsAdmin);
router.put('/settings', authorize(ROLES.SUPER_ADMIN), adminController.updateSettingsAdmin);

// One-Time Setup Tasks (Super Admin only)
router.get('/setup/status', authorize(ROLES.SUPER_ADMIN), adminController.getSetupStatusAdmin);
router.post('/setup/hero-slides', authorize(ROLES.SUPER_ADMIN), adminController.runSetupHeroSlidesAdmin);
router.post('/setup/hindi-names', authorize(ROLES.SUPER_ADMIN), adminController.runSetupHindiNamesAdmin);
router.post('/setup/promote', authorize(ROLES.SUPER_ADMIN), adminController.runSetupPromoteAdmin);
router.post('/setup/delivery-rules', authorize(ROLES.SUPER_ADMIN), adminController.runSetupDeliveryRulesAdmin);

export default router;
