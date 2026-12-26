import express from 'express';
import { getDashboardStats } from '../controllers/admin/adminDashboard.controller.js';
import { getAllOrdersAdmin, updateOrderStatus } from '../controllers/admin/adminOrders.controller.js';
import {
  getAllUsersAdmin,
  getUserDetailAdmin,
  updateUserStatusAdmin,
  deleteCustomerAdmin,
  getTeamUsersAdmin,
  createTeamMemberAdmin,
  updateUserRoleAdmin,
} from '../controllers/admin/adminUsers.controller.js';
import { getReportsAdmin } from '../controllers/admin/adminReports.controller.js';
import {
  getDeliveryRulesAdmin,
  createDeliveryRuleAdmin,
  updateDeliveryRuleAdmin,
  deleteDeliveryRuleAdmin,
} from '../controllers/admin/adminDelivery.controller.js';
import { getSettingsAdmin, updateSettingsAdmin } from '../controllers/admin/adminSettings.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { authorize } from '../middleware/rbac.middleware.js';
import { ROLES } from '../constants/roles.constants.js';

const router = express.Router();

router.use(authenticate);

// Dashboard stats (Super Admin & Admin)
router.get('/stats', authorize(ROLES.ADMIN), getDashboardStats);

// Orders & QC (Orders read: Admin, Support, Production; Status update: Admin, Production)
router.get('/orders', authorize(ROLES.ADMIN, ROLES.SUPPORT, ROLES.PRODUCTION), getAllOrdersAdmin);
router.patch('/orders/:id/status', authorize(ROLES.ADMIN, ROLES.PRODUCTION), updateOrderStatus);

// Customers management (List, View, Status: Super Admin & Admin; Delete: Super Admin only)
router.get('/users', authorize(ROLES.ADMIN), getAllUsersAdmin);
router.get('/users/:id', authorize(ROLES.ADMIN), getUserDetailAdmin);
router.patch('/users/:id/status', authorize(ROLES.ADMIN), updateUserStatusAdmin);
router.delete('/users/:id', authorize(ROLES.SUPER_ADMIN), deleteCustomerAdmin);

// Team & Roles Management (Super Admin only)
router.get('/team', authorize(ROLES.SUPER_ADMIN), getTeamUsersAdmin);
router.post('/team', authorize(ROLES.SUPER_ADMIN), createTeamMemberAdmin);
router.patch('/users/:id/role', authorize(ROLES.SUPER_ADMIN), updateUserRoleAdmin);

// Reports & Analytics (Super Admin only)
router.get('/reports', authorize(ROLES.SUPER_ADMIN), getReportsAdmin);

// Delivery Rules Management (Super Admin only)
router.get('/delivery-rules', authorize(ROLES.SUPER_ADMIN), getDeliveryRulesAdmin);
router.post('/delivery-rules', authorize(ROLES.SUPER_ADMIN), createDeliveryRuleAdmin);
router.put('/delivery-rules/:id', authorize(ROLES.SUPER_ADMIN), updateDeliveryRuleAdmin);
router.delete('/delivery-rules/:id', authorize(ROLES.SUPER_ADMIN), deleteDeliveryRuleAdmin);

// Store Settings Management (Super Admin only)
router.get('/settings', authorize(ROLES.SUPER_ADMIN), getSettingsAdmin);
router.put('/settings', authorize(ROLES.SUPER_ADMIN), updateSettingsAdmin);

export default router;
