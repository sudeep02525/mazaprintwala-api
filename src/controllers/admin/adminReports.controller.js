import Order from '../../models/Order.js';
import SearchLog from '../../models/SearchLog.js';
import { sendSuccess } from '../../utils/response.util.js';
import { STATUS_CODES } from '../../constants/error.constants.js';

export const getReportsAdmin = async (req, res, next) => {
  try {
    const totalOrders = await Order.countDocuments();
    const paidOrders = await Order.find({ paymentStatus: 'PAID' });
    const totalRevenue = paidOrders.reduce((sum, o) => sum + (o.finalPayableAmount || 0), 0);
    const avgOrderValue = paidOrders.length > 0 ? Math.round(totalRevenue / paidOrders.length) : 0;

    const statusCounts = await Order.aggregate([
      { $group: { _id: '$fulfilmentStatus', count: { $sum: 1 }, revenue: { $sum: '$finalPayableAmount' } } },
    ]);

    const paymentCounts = await Order.aggregate([
      { $group: { _id: '$paymentStatus', count: { $sum: 1 } } },
    ]);

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const dailySales = await Order.aggregate([
      // Revenue here too, not every order: unpaid checkouts must not appear as sales.
      { $match: { createdAt: { $gte: thirtyDaysAgo }, paymentStatus: { $in: ['PAID', 'PARTIALLY_REFUNDED'] } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          orders: { $sum: 1 },
          revenue: { $sum: '$finalPayableAmount' },
        },
      },
      { $sort: { _id: 1 } },
    ]);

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
