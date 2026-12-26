import mongoose from 'mongoose';
import Order from '../../models/Order.js';
import User from '../../models/User.js';
import Notification from '../../models/Notification.js';
import Address from '../../models/Address.js';
import Cart from '../../models/Cart.js';
import CheckoutDraft from '../../models/CheckoutDraft.js';
import DesignProject from '../../models/DesignProject.js';
import PaymentAttempt from '../../models/PaymentAttempt.js';
import Review from '../../models/Review.js';
import SupportRequest from '../../models/SupportRequest.js';
import { sendSuccess, sendError } from '../../utils/response.util.js';
import { STATUS_CODES } from '../../constants/error.constants.js';
import { ROLES, STAFF_ROLES } from '../../constants/roles.constants.js';

const escapeRegex = (val) => String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const aggregateUserSpend = (matchFilter) =>
  Order.aggregate([
    { $match: matchFilter },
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
  ]);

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
    const orderStats = userIds.length > 0 ? await aggregateUserSpend({ user: { $in: userIds } }) : [];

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
      aggregateUserSpend({ user: user._id }),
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
