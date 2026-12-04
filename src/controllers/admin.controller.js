import mongoose from 'mongoose';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import User from '../models/User.js';
import Category from '../models/Category.js';
import DeliveryRule from '../models/DeliveryRule.js';
import SearchLog from '../models/SearchLog.js';
import Notification from '../models/Notification.js';
import Settings from '../models/Settings.js';
import Address from '../models/Address.js';
import Cart from '../models/Cart.js';
import CheckoutDraft from '../models/CheckoutDraft.js';
import DesignProject from '../models/DesignProject.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import Review from '../models/Review.js';
import SupportRequest from '../models/SupportRequest.js';
import emailService from '../services/email.service.js';
import {
  getSetupStatus,
  seedHeroSlidesSetup,
  fillHindiProductNamesSetup,
  promoteSuperAdminSetup,
  ensureDeliveryRulesSetup,
} from '../services/setup.service.js';
import { sendSuccess, sendError } from '../utils/response.util.js';
import { STATUS_CODES } from '../constants/error.constants.js';
import { ROLES, STAFF_ROLES } from '../constants/roles.constants.js';

export const getDashboardStats = async (req, res, next) => {
  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
      totalOrders,
      totalProducts,
      totalUsers,
      totalCategories,
      recentOrders,
      todayOrders,
      pendingArtworkReviews,
      ordersWithRevenue,
      revenueTodayOrders,
      revenueMonthOrders,
      ordersThisWeek,
      ordersLastWeek,
      revenueThisWeekOrders,
      revenueLastWeekOrders,
      usersThisWeek,
      usersLastWeek,
      activeProducts,
      draftProducts,
      outOfStockProducts,
      statusAgg,
      dailySales,
    ] = await Promise.all([
      Order.countDocuments(),
      Product.countDocuments(),
      User.countDocuments({ role: 'USER' }),
      Category.countDocuments(),
      Order.find().sort({ createdAt: -1 }).limit(8).populate('user', 'name email'),
      Order.countDocuments({ createdAt: { $gte: startOfToday } }),
      Order.countDocuments({ 'items.artworkStatus': 'PENDING_REVIEW' }),
      Order.find({ paymentStatus: { $in: ['PAID', 'PARTIALLY_REFUNDED'] } }),
      Order.find({ createdAt: { $gte: startOfToday }, paymentStatus: { $in: ['PAID', 'PARTIALLY_REFUNDED'] } }),
      Order.find({ createdAt: { $gte: startOfMonth }, paymentStatus: { $in: ['PAID', 'PARTIALLY_REFUNDED'] } }),
      Order.countDocuments({ createdAt: { $gte: sevenDaysAgo } }),
      Order.countDocuments({ createdAt: { $gte: fourteenDaysAgo, $lt: sevenDaysAgo } }),
      Order.find({ createdAt: { $gte: sevenDaysAgo }, paymentStatus: { $in: ['PAID', 'PARTIALLY_REFUNDED'] } }),
      Order.find({ createdAt: { $gte: fourteenDaysAgo, $lt: sevenDaysAgo }, paymentStatus: { $in: ['PAID', 'PARTIALLY_REFUNDED'] } }),
      User.countDocuments({ role: 'USER', createdAt: { $gte: sevenDaysAgo } }),
      User.countDocuments({ role: 'USER', createdAt: { $gte: fourteenDaysAgo, $lt: sevenDaysAgo } }),
      Product.countDocuments({
        $or: [
          { status: 'ACTIVE' },
          { status: { $exists: false }, isActive: true },
          { status: null, isActive: true },
        ],
      }),
      Product.countDocuments({
        $or: [
          { status: 'DRAFT' },
          { status: { $exists: false }, isActive: false },
          { status: null, isActive: false },
        ],
      }),
      Product.countDocuments({ status: 'OUT_OF_STOCK' }),
      Order.aggregate([{ $group: { _id: '$fulfilmentStatus', count: { $sum: 1 } } }]),
      Order.aggregate([
        { $match: { createdAt: { $gte: thirtyDaysAgo } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            orders: { $sum: 1 },
            revenue: { $sum: '$finalPayableAmount' },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    const totalRevenue = ordersWithRevenue.reduce((acc, order) => acc + (order.finalPayableAmount || 0), 0);
    const revenueToday = revenueTodayOrders.reduce((acc, order) => acc + (order.finalPayableAmount || 0), 0);
    const revenueThisMonth = revenueMonthOrders.reduce((acc, order) => acc + (order.finalPayableAmount || 0), 0);
    const revenueThisWeek = revenueThisWeekOrders.reduce((acc, order) => acc + (order.finalPayableAmount || 0), 0);
    const revenueLastWeek = revenueLastWeekOrders.reduce((acc, order) => acc + (order.finalPayableAmount || 0), 0);

    const calcGrowth = (curr, prev) => {
      if (prev === 0) return curr > 0 ? 100 : 0;
      return Number((((curr - prev) / prev) * 100).toFixed(1));
    };

    const statusBreakdown = {
      NEW: 0,
      ARTWORK_REVIEW: 0,
      PRODUCTION: 0,
      DISPATCH_READY: 0,
      DELIVERED: 0,
      CANCELLED: 0,
    };

    statusAgg.forEach((item) => {
      const s = item._id || '';
      if (!s) return;
      statusBreakdown[s] = (statusBreakdown[s] || 0) + item.count;

      if (s === 'ORDER_RECEIVED' || s === 'NEW') {
        statusBreakdown.NEW = (statusBreakdown.NEW || 0) + item.count;
      } else if (s === 'ARTWORK_REVIEW' || s === 'ARTWORK_CHANGES_REQUIRED' || s === 'ARTWORK_APPROVED') {
        statusBreakdown.ARTWORK_REVIEW = (statusBreakdown.ARTWORK_REVIEW || 0) + item.count;
      } else if (s === 'PRINTING' || s === 'QUEUED_FOR_PRINTING' || s === 'PRODUCTION' || s === 'QUALITY_CHECK') {
        statusBreakdown.PRODUCTION = (statusBreakdown.PRODUCTION || 0) + item.count;
      } else if (s === 'READY_FOR_DISPATCH' || s === 'DISPATCHED' || s === 'DISPATCH_READY') {
        statusBreakdown.DISPATCH_READY = (statusBreakdown.DISPATCH_READY || 0) + item.count;
      } else if (s === 'DELIVERED') {
        statusBreakdown.DELIVERED = (statusBreakdown.DELIVERED || 0) + item.count;
      } else if (s === 'CANCELLED') {
        statusBreakdown.CANCELLED = (statusBreakdown.CANCELLED || 0) + item.count;
      }
    });

    return sendSuccess(res, STATUS_CODES.OK, 'Admin stats fetched successfully', {
      stats: {
        totalOrders,
        totalProducts,
        totalUsers,
        totalCategories,
        totalRevenue,
        pendingArtworkReviews,
        todayOrders,
        statusBreakdown,
        revenueToday,
        revenueThisMonth,
        growth: {
          orders: calcGrowth(ordersThisWeek, ordersLastWeek),
          revenue: calcGrowth(revenueThisWeek, revenueLastWeek),
          customers: calcGrowth(usersThisWeek, usersLastWeek),
          ordersThisWeek,
          ordersLastWeek,
          revenueThisWeek,
          revenueLastWeek,
          usersThisWeek,
          usersLastWeek,
        },
        productStatus: {
          active: activeProducts,
          outOfStock: outOfStockProducts,
          draft: draftProducts,
        },
      },
      dailySales,
      recentOrders,
    });
  } catch (error) {
    next(error);
  }
};

export const getAllOrdersAdmin = async (req, res, next) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 50;
    const skip = (page - 1) * limit;

    const orders = await Order.find()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('user', 'name email phone')
      .lean();
      
    const total = await Order.countDocuments();
    
    return sendSuccess(res, STATUS_CODES.OK, 'All orders fetched successfully', { 
      orders, 
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    next(error);
  }
};

export const updateOrderStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status, note } = req.body;

    const order = await Order.findById(id);
    if (!order) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Order not found');
    }

    const oldStatus = order.fulfilmentStatus;
    order.fulfilmentStatus = status || order.fulfilmentStatus;
    
    order.statusHistory.push({
       previousStatus: oldStatus,
       newStatus: order.fulfilmentStatus,
       actorType: 'ADMIN',
       note: note || ''
    });
    
    await order.save();

    // Trigger Notification for user
    emailService.sendOrderStatusUpdateEmail(order, order.fulfilmentStatus, note).catch(err => {
      console.error('[Admin] Failed to dispatch order status update email:', err.message);
    });

    if (order.user || order.deliveryAddress?.phone) {
      Notification.create({
        user: order.user,
        recipient: order.deliveryAddress?.phone || order.orderNumber,
        channel: 'IN_APP',
        subject: `Order #${order.orderNumber} Status Updated`,
        message: `Your order status has changed to ${order.fulfilmentStatus.replace(/_/g, ' ')}. ${note || ''}`.trim(),
        status: 'SENT',
        metadata: {
          orderId: String(order._id),
          orderNumber: String(order.orderNumber),
          fulfilmentStatus: order.fulfilmentStatus,
        },
      }).catch((err) => console.error('Status notification error:', err));
    }

    return sendSuccess(res, STATUS_CODES.OK, 'Order status updated successfully', { order });
  } catch (error) {
    next(error);
  }
};

const escapeRegex = (val) => String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const getAllUsersAdmin = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 100));
    const skip = (page - 1) * limit;
    const search = String(req.query.search || '').trim();
    const statusFilter = String(req.query.status || '').toUpperCase();

    const filter = { role: ROLES.USER };
    if (statusFilter === 'ACTIVE') {
      filter.isActive = { $ne: false };
    } else if (statusFilter === 'INACTIVE') {
      filter.isActive = false;
    }

    if (search) {
      const regex = new RegExp(escapeRegex(search), 'i');
      filter.$or = [
        { name: regex },
        { email: regex },
        { phone: regex },
        { companyName: regex },
        { gstin: regex },
      ];
    }

    const [rawUsers, total] = await Promise.all([
      User.find(filter)
        .select('-password -refreshToken -previousRefreshToken -previousRefreshTokenExpiresAt -resetPasswordToken -resetPasswordExpire')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    const userIds = rawUsers.map((u) => u._id);
    const orderStats = userIds.length > 0
      ? await Order.aggregate([
          { $match: { user: { $in: userIds } } },
          {
            $group: {
              _id: '$user',
              orderCount: { $sum: 1 },
              totalSpent: {
                $sum: {
                  $cond: [
                    { $in: ['$paymentStatus', ['PAID', 'PARTIALLY_REFUNDED']] },
                    { $ifNull: ['$finalPayableAmount', 0] },
                    0,
                  ],
                },
              },
            },
          },
        ])
      : [];

    const statsMap = new Map(orderStats.map((s) => [String(s._id), s]));
    const users = rawUsers.map((u) => {
      const st = statsMap.get(String(u._id));
      return {
        ...u,
        isActive: u.isActive !== false,
        orderCount: st?.orderCount || 0,
        totalSpent: st?.totalSpent || 0,
      };
    });

    return sendSuccess(res, STATUS_CODES.OK, 'Customers fetched successfully', {
      users,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (error) {
    next(error);
  }
};

export const getUserDetailAdmin = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Invalid customer ID');
    }

    const user = await User.findById(id)
      .select('-password -refreshToken -previousRefreshToken -previousRefreshTokenExpiresAt -resetPasswordToken -resetPasswordExpire')
      .lean();

    if (!user) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Customer not found');
    }

    if (user.role !== ROLES.USER) {
      return sendError(
        res,
        STATUS_CODES.FORBIDDEN,
        'Staff accounts are managed in Team & Roles, not on the Customers screen.'
      );
    }

    const [aggResult, recentOrdersRaw] = await Promise.all([
      Order.aggregate([
        { $match: { user: user._id } },
        {
          $group: {
            _id: null,
            orderCount: { $sum: 1 },
            totalSpent: {
              $sum: {
                $cond: [
                  { $in: ['$paymentStatus', ['PAID', 'PARTIALLY_REFUNDED']] },
                  { $ifNull: ['$finalPayableAmount', 0] },
                  0,
                ],
              },
            },
          },
        },
      ]),
      Order.find({ user: user._id })
        .sort({ createdAt: -1 })
        .limit(25)
        .select('orderNumber createdAt finalPayableAmount paymentStatus fulfilmentStatus orderStatus items')
        .lean(),
    ]);

    const orderCount = aggResult[0]?.orderCount || 0;
    const totalSpent = aggResult[0]?.totalSpent || 0;
    const isActive = user.isActive !== false;

    const recentOrders = recentOrdersRaw.map((o) => ({
      _id: o._id,
      orderNumber: o.orderNumber,
      createdAt: o.createdAt,
      finalPayableAmount: o.finalPayableAmount || 0,
      paymentStatus: o.paymentStatus,
      fulfilmentStatus: o.fulfilmentStatus || o.orderStatus,
      itemCount: Array.isArray(o.items) ? o.items.length : 0,
    }));

    return sendSuccess(res, STATUS_CODES.OK, 'Customer details fetched successfully', {
      customer: { ...user, isActive },
      stats: { orderCount, totalSpent, isActive },
      recentOrders,
    });
  } catch (error) {
    next(error);
  }
};

export const updateUserStatusAdmin = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Invalid customer ID');
    }

    if (typeof req.body?.isActive !== 'boolean') {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'isActive must be a boolean');
    }

    const user = await User.findById(id);
    if (!user) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Customer not found');
    }

    if (user.role !== ROLES.USER) {
      return sendError(
        res,
        STATUS_CODES.BAD_REQUEST,
        'Staff accounts cannot be deactivated here. Use Team & Roles instead.'
      );
    }

    user.isActive = req.body.isActive;
    if (!user.isActive) {
      user.refreshToken = undefined;
      user.previousRefreshToken = undefined;
      user.previousRefreshTokenExpiresAt = undefined;
    }
    await user.save();

    return sendSuccess(
      res,
      STATUS_CODES.OK,
      user.isActive ? 'Customer account activated' : 'Customer account deactivated',
      {
        customer: {
          _id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          companyName: user.companyName,
          gstin: user.gstin,
          role: user.role,
          isActive: user.isActive,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
        },
      }
    );
  } catch (error) {
    next(error);
  }
};

export const deleteCustomerAdmin = async (req, res, next) => {
  try {
    if (req.user?.role !== ROLES.SUPER_ADMIN) {
      return sendError(res, STATUS_CODES.FORBIDDEN, 'Only a Super Admin can delete a customer account.');
    }

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Invalid customer ID');
    }

    const user = await User.findById(id).select('name email role');
    if (!user) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Customer not found');
    }

    if (user.role !== ROLES.USER) {
      return sendError(
        res,
        STATUS_CODES.BAD_REQUEST,
        'Staff accounts cannot be deleted from Customers. Use Team & Roles to change their role.'
      );
    }

    const orderCount = await Order.countDocuments({ user: user._id });
    if (orderCount > 0) {
      return sendError(
        res,
        STATUS_CODES.CONFLICT,
        `Cannot delete ${user.name || user.email} because they have ${orderCount} ${orderCount === 1 ? 'order' : 'orders'} on record. Deactivate the account instead to preserve order and revenue history.`
      );
    }

    await Promise.all([
      Address.deleteMany({ user: user._id }),
      Cart.deleteMany({ user: user._id }),
      CheckoutDraft.deleteMany({ user: user._id }),
      DesignProject.deleteMany({ user: user._id }),
      Notification.deleteMany({ user: user._id }),
      Review.deleteMany({ user: user._id }),
      SupportRequest.deleteMany({ user: user._id }),
      PaymentAttempt.deleteMany({ user: user._id }),
      User.findByIdAndDelete(user._id),
    ]);

    return sendSuccess(res, STATUS_CODES.OK, 'Customer account deleted permanently.');
  } catch (error) {
    next(error);
  }
};

export const getTeamUsersAdmin = async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim();
    const filter = { role: { $in: STAFF_ROLES } };
    if (search) {
      const regex = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ name: regex }, { email: regex }, { phone: regex }];
    }

    const users = await User.find(filter)
      .select('name email phone role createdAt updatedAt')
      .sort({ createdAt: -1 })
      .limit(250)
      .lean();

    const roleOrder = {
      [ROLES.SUPER_ADMIN]: 0,
      [ROLES.ADMIN]: 1,
      [ROLES.SUPPORT]: 2,
      [ROLES.PRODUCTION]: 3,
    };

    users.sort((a, b) => {
      const rankDiff = (roleOrder[a.role] ?? 99) - (roleOrder[b.role] ?? 99);
      if (rankDiff !== 0) return rankDiff;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

    const roleCounts = await User.aggregate([
      { $match: { role: { $in: STAFF_ROLES } } },
      { $group: { _id: '$role', count: { $sum: 1 } } },
    ]);

    const summary = {
      SUPER_ADMIN: 0,
      ADMIN: 0,
      SUPPORT: 0,
      PRODUCTION: 0,
    };
    roleCounts.forEach((entry) => {
      if (entry._id && summary[entry._id] !== undefined) {
        summary[entry._id] = entry.count;
      }
    });

    return sendSuccess(res, STATUS_CODES.OK, 'Team members fetched successfully', {
      users,
      summary,
    });
  } catch (error) {
    next(error);
  }
};

export const createTeamMemberAdmin = async (req, res, next) => {
  try {
    if (req.user?.role !== ROLES.SUPER_ADMIN) {
      return sendError(res, STATUS_CODES.FORBIDDEN, 'Only a Super Admin can create staff accounts.');
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const role = String(req.body?.role || ROLES.ADMIN).trim();
    const rawName = String(req.body?.name || '').trim();

    if (!email || !email.includes('@')) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Please provide a valid email address.');
    }
    if (password.length < 6) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Password must be at least 6 characters.');
    }
    if (!STAFF_ROLES.includes(role)) {
      return sendError(
        res,
        STATUS_CODES.BAD_REQUEST,
        `Invalid staff role. Allowed roles: ${STAFF_ROLES.join(', ')}`
      );
    }

    const existing = await User.findOne({ email }).select('_id');
    if (existing) {
      return sendError(res, STATUS_CODES.CONFLICT, `An account with ${email} already exists.`);
    }

    const fallbackName = email.split('@')[0] || 'Staff Member';
    const created = await User.create({
      name: rawName || fallbackName,
      email,
      password,
      role,
    });

    return sendSuccess(res, STATUS_CODES.CREATED, `${created.name} created as ${role}`, {
      user: {
        _id: created._id,
        name: created.name,
        email: created.email,
        phone: created.phone,
        role: created.role,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateUserRoleAdmin = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    if (!STAFF_ROLES.includes(role)) {
      return sendError(
        res,
        STATUS_CODES.BAD_REQUEST,
        `Invalid staff role. Allowed roles: ${STAFF_ROLES.join(', ')}`
      );
    }

    const actorId = String(req.user?._id || req.user?.id || '');
    if (actorId && actorId === String(id)) {
      return sendError(res, STATUS_CODES.FORBIDDEN, 'You cannot change your own role.');
    }

    const targetUser = await User.findById(id).select('name email role');
    if (!targetUser) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Staff member not found');
    }

    if (!STAFF_ROLES.includes(targetUser.role)) {
      return sendError(
        res,
        STATUS_CODES.BAD_REQUEST,
        'Customer accounts cannot be modified in Team & Roles.'
      );
    }

    if (targetUser.role === ROLES.SUPER_ADMIN && role !== ROLES.SUPER_ADMIN) {
      const superAdminCount = await User.countDocuments({ role: ROLES.SUPER_ADMIN });
      if (superAdminCount <= 1) {
        return sendError(res, STATUS_CODES.BAD_REQUEST, 'Cannot demote the last Super Admin.');
      }
    }

    const updatedUser = await User.findByIdAndUpdate(
      targetUser._id,
      { $set: { role } },
      { new: true, runValidators: true }
    ).select('name email phone role createdAt updatedAt');

    return sendSuccess(res, STATUS_CODES.OK, 'Staff role updated successfully', {
      user: updatedUser,
    });
  } catch (error) {
    next(error);
  }
};

export const getDeliveryRulesAdmin = async (req, res, next) => {
  try {
    const rules = await DeliveryRule.find().sort({ createdAt: -1 });
    return sendSuccess(res, STATUS_CODES.OK, 'Delivery rules fetched successfully', { rules });
  } catch (error) {
    next(error);
  }
};

export const createDeliveryRuleAdmin = async (req, res, next) => {
  try {
    const { name, pinCodePrefixes, deliveryMethod, charge, freeDeliveryThreshold, estimatedDaysMin, estimatedDaysMax, isActive } = req.body;
    if (!name) {
      return sendError(res, STATUS_CODES.BAD_REQUEST, 'Rule name is required');
    }

    const prefixes = Array.isArray(pinCodePrefixes)
      ? pinCodePrefixes
      : (pinCodePrefixes ? String(pinCodePrefixes).split(',').map((s) => s.trim()) : []);

    const rule = await DeliveryRule.create({
      name,
      pinCodePrefixes: prefixes,
      deliveryMethod: deliveryMethod || 'STANDARD',
      charge: Number(charge) || 0,
      freeDeliveryThreshold: freeDeliveryThreshold ? Number(freeDeliveryThreshold) : undefined,
      estimatedDaysMin: Number(estimatedDaysMin) || 3,
      estimatedDaysMax: Number(estimatedDaysMax) || 7,
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      isDemoData: false,
    });

    return sendSuccess(res, STATUS_CODES.CREATED, 'Delivery rule created successfully', { rule });
  } catch (error) {
    next(error);
  }
};

export const updateDeliveryRuleAdmin = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, pinCodePrefixes, deliveryMethod, charge, freeDeliveryThreshold, estimatedDaysMin, estimatedDaysMax, isActive } = req.body;

    const prefixes = pinCodePrefixes !== undefined
      ? (Array.isArray(pinCodePrefixes) ? pinCodePrefixes : String(pinCodePrefixes).split(',').map((s) => s.trim()))
      : undefined;

    const updateData = {};
    if (name) updateData.name = name;
    if (prefixes) updateData.pinCodePrefixes = prefixes;
    if (deliveryMethod) updateData.deliveryMethod = deliveryMethod;
    if (charge !== undefined) updateData.charge = Number(charge);
    if (freeDeliveryThreshold !== undefined) updateData.freeDeliveryThreshold = freeDeliveryThreshold ? Number(freeDeliveryThreshold) : undefined;
    if (estimatedDaysMin !== undefined) updateData.estimatedDaysMin = Number(estimatedDaysMin);
    if (estimatedDaysMax !== undefined) updateData.estimatedDaysMax = Number(estimatedDaysMax);
    if (isActive !== undefined) updateData.isActive = Boolean(isActive);

    const rule = await DeliveryRule.findByIdAndUpdate(id, updateData, { new: true });
    if (!rule) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Delivery rule not found');
    }

    return sendSuccess(res, STATUS_CODES.OK, 'Delivery rule updated successfully', { rule });
  } catch (error) {
    next(error);
  }
};

export const deleteDeliveryRuleAdmin = async (req, res, next) => {
  try {
    const { id } = req.params;
    const rule = await DeliveryRule.findByIdAndDelete(id);
    if (!rule) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Delivery rule not found');
    }
    return sendSuccess(res, STATUS_CODES.OK, 'Delivery rule deleted successfully');
  } catch (error) {
    next(error);
  }
};

export const getReportsAdmin = async (req, res, next) => {
  try {
    const totalOrders = await Order.countDocuments();
    const paidOrders = await Order.find({ paymentStatus: 'PAID' });
    const totalRevenue = paidOrders.reduce((sum, o) => sum + (o.finalPayableAmount || 0), 0);
    const avgOrderValue = paidOrders.length > 0 ? Math.round(totalRevenue / paidOrders.length) : 0;

    // Status breakdown
    const statusCounts = await Order.aggregate([
      { $group: { _id: '$fulfilmentStatus', count: { $sum: 1 }, revenue: { $sum: '$finalPayableAmount' } } }
    ]);

    // Payment breakdown
    const paymentCounts = await Order.aggregate([
      { $group: { _id: '$paymentStatus', count: { $sum: 1 } } }
    ]);

    // Recent 30 days daily sales
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const dailySales = await Order.aggregate([
      // Revenue here too, not every order: unpaid checkouts must not appear as sales.
      { $match: { createdAt: { $gte: thirtyDaysAgo }, paymentStatus: { $in: ['PAID', 'PARTIALLY_REFUNDED'] } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          orders: { $sum: 1 },
          revenue: { $sum: '$finalPayableAmount' }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    // Search analytics
    const topSearches = await SearchLog.find().sort({ count: -1 }).limit(10).lean();

    return sendSuccess(res, STATUS_CODES.OK, 'Admin reports fetched successfully', {
      summary: {
        totalOrders,
        paidOrdersCount: paidOrders.length,
        totalRevenue,
        avgOrderValue,
      },
      statusBreakdown: statusCounts,
      paymentBreakdown: paymentCounts,
      dailySales,
      topSearches,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Settings Management (Store Policies, Brand, Logistics, and Tax)
 */
export const getSettingsAdmin = async (req, res, next) => {
  try {
    let s = await Settings.findOne({ key: 'store' });
    if (!s) s = await Settings.create({ key: 'store' });
    return sendSuccess(res, STATUS_CODES.OK, 'Settings fetched', { settings: s });
  } catch (e) {
    next(e);
  }
};

export const updateSettingsAdmin = async (req, res, next) => {
  try {
    const s = await Settings.findOneAndUpdate(
      { key: 'store' },
      { $set: req.body },
      { new: true, upsert: true }
    );
    return sendSuccess(res, STATUS_CODES.OK, 'Settings saved', { settings: s });
  } catch (e) {
    next(e);
  }
};

export const getPublicSettings = async (req, res, next) => {
  try {
    let s = await Settings.findOne({ key: 'store' }).lean();
    if (!s) s = await Settings.create({ key: 'store' });
    return sendSuccess(res, STATUS_CODES.OK, 'Store settings fetched', { settings: s });
  } catch (e) {
    next(e);
  }
};

export const getSetupStatusAdmin = async (req, res, next) => {
  try {
    const status = await getSetupStatus();
    return sendSuccess(res, STATUS_CODES.OK, 'Setup status fetched', status);
  } catch (err) {
    next(err);
  }
};

export const runSetupHeroSlidesAdmin = async (req, res, next) => {
  try {
    const overwrite = Boolean(req.body?.overwrite);
    const result = await seedHeroSlidesSetup({ overwrite });
    return sendSuccess(res, STATUS_CODES.OK, 'Hero banners initialized', result);
  } catch (err) {
    next(err);
  }
};

export const runSetupHindiNamesAdmin = async (req, res, next) => {
  try {
    const overwrite = Boolean(req.body?.overwrite);
    const result = await fillHindiProductNamesSetup({ overwrite });
    return sendSuccess(res, STATUS_CODES.OK, 'Hindi and Marathi product names updated', result);
  } catch (err) {
    next(err);
  }
};

export const runSetupPromoteAdmin = async (req, res, next) => {
  try {
    const result = await promoteSuperAdminSetup(req.body?.email);
    return sendSuccess(
      res,
      STATUS_CODES.OK,
      result.alreadySuperAdmin
        ? `${result.user.email} is already a Super Admin`
        : `${result.user.email} promoted to Super Admin`,
      result
    );
  } catch (err) {
    if (err.statusCode) {
      return sendError(res, err.statusCode, err.message);
    }
    next(err);
  }
};

export const runSetupDeliveryRulesAdmin = async (req, res, next) => {
  try {
    const result = await ensureDeliveryRulesSetup();
    return sendSuccess(res, STATUS_CODES.OK, 'Default delivery rules checked', result);
  } catch (err) {
    next(err);
  }
};



