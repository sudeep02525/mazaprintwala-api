import Order from '../../models/Order.js';
import Notification from '../../models/Notification.js';
import emailService from '../../services/email.service.js';
import { sendSuccess, sendError } from '../../utils/response.util.js';
import { STATUS_CODES } from '../../constants/error.constants.js';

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
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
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
      note: note || '',
    });

    await order.save();

    emailService.sendOrderStatusUpdateEmail(order, order.fulfilmentStatus, note).catch((err) => {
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
