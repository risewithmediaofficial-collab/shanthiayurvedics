import { recordScope } from '../utils/recordScope.js';
import { pagination, escapeSearch, dateRange } from '../utils/queryHelpers.js';
import mongoose from 'mongoose';
import { businessDateBoundaries } from '../utils/businessTime.js';
import { Order } from '../models/Order.js';
import { OrderStatusHistory } from '../models/OrderStatusHistory.js';
import { Inventory } from '../models/Inventory.js';
import { Lead } from '../models/Lead.js';
import { Shipment } from '../models/Shipment.js';
import { SHIPPING_STATUS } from '../constants/shippingStates.js';
import { OrderService } from '../services/orderService.js';
import { Msg91WhatsAppService } from '../services/msg91WhatsAppService.js';
import { ApiResponse } from '../utils/apiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { NotFoundError } from '../utils/errors.js';
import { ROLES } from '../constants/roles.js';

const normalizeOrderCod = (ord) => {
  if (!ord) return ord;
  if (ord.paymentMethod === 'COD' || ord.paymentMethod === 'CASH_ON_DELIVERY') {
    const adv = Math.max(0, Number(ord.advanceAmount) || 0);
    const grand = Math.max(0, Number(ord.grandTotal) || 0);
    const maxCod = Math.max(0, grand - adv);
    if (adv > 0) {
      if (ord.codAmount === undefined || ord.codAmount === null || ord.codAmount > maxCod || ord.codAmount >= grand) {
        ord.codAmount = maxCod;
      }
    } else {
      if (ord.codAmount === undefined || ord.codAmount === null || ord.codAmount === 0) {
        ord.codAmount = grand;
      }
    }
  } else {
    ord.codAmount = 0;
  }
  return ord;
};

export const getOrders = asyncHandler(async (req, res) => {
  const { page, limit } = pagination(req.query);
  const status = req.query.status;
  const district = req.query.district?.trim();
  const startDate = req.query.startDate;
  const endDate = req.query.endDate;
  const search = req.query.search ? escapeSearch(req.query.search.trim()) : '';
  const paymentMethod = req.query.paymentMethod;
  const telecallerId = req.query.telecallerId;
  const sortBy = req.query.sortBy || 'createdAt';
  const sortOrder = req.query.sortOrder === 'asc' || req.query.sortOrder === '1' ? 1 : -1;

  const query = recordScope(req.user, req, 'telecallerId');
  if (!req.branchScope.isGlobal && req.branchScope.branchId && req.branchScope.branchId !== 'MAIN' && req.branchScope.branchId !== 'ALL') {
    if (mongoose.Types.ObjectId.isValid(req.branchScope.branchId)) {
      query.branchId = req.branchScope.branchId;
    }
  }

  if (req.user.role === ROLES.TELECALLER) {
    const uId = req.user.id || req.user._id;
    if (uId && uId !== 'undefined' && uId !== 'null') {
      query.telecallerId = uId;
    }
    if (req.user.name && req.user.name.trim()) {
      const tcNameRegex = new RegExp(`^${escapeSearch(req.user.name.trim())}$`, 'i');
      query.$and = [
        ...(query.$and || []),
        {
          $or: [
            { telecallerName: { $exists: false } },
            { telecallerName: null },
            { telecallerName: '' },
            { telecallerName: tcNameRegex }
          ]
        }
      ];
    }
  } else if (telecallerId && telecallerId !== 'ALL' && telecallerId !== 'undefined' && telecallerId !== 'null') {
    if (mongoose.Types.ObjectId.isValid(telecallerId)) {
      query.telecallerId = telecallerId;
    }
  }

  if (status && status !== 'ALL') {
    const s = status.trim().toUpperCase();
    if (s === 'IN_TRANSIT' || s === 'TRANSIT' || s === 'SHIPPED' || s === 'DISPATCHED') {
      query.status = { $in: ['DISPATCHED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'] };
    } else if (status.includes(',')) {
      query.status = { $in: status.split(',').map((item) => item.trim()).filter(Boolean) };
    } else {
      query.status = status;
    }
  }

  const orderChannel = req.query.orderChannel || req.query.channel;
  const isOfficeSaleParam = req.query.isOfficeSale;
  const isCounterSaleFilter = orderChannel === 'COUNTER_SALE' || isOfficeSaleParam === 'true' || isOfficeSaleParam === true;

  if (district && district !== 'ALL') {
    query['deliveryAddress.district'] = { $regex: district, $options: 'i' };
  }

  if (paymentMethod && paymentMethod !== 'ALL') {
    query.paymentMethod = paymentMethod;
  }

  const dateFilter = (startDate || endDate) ? dateRange(startDate, endDate) : null;
  if (dateFilter) {
    query.createdAt = dateFilter;
  }

  if (isCounterSaleFilter) {
    const offlineConditions = [
      { orderChannel: 'COUNTER_SALE' },
      { isOfficeSale: true },
      { courierName: /counter/i },
      { 'deliveryAddress.street': /counter|walk-in/i },
      { notes: /counter|walk-in|office sale/i }
    ];
    query.$or = offlineConditions;
  } else if (orderChannel && orderChannel !== 'ALL') {
    query.orderChannel = orderChannel;
  }

  if (search) {
    const searchConditions = [
      { orderNumber: { $regex: search, $options: 'i' } },
      { trackingNumber: { $regex: search, $options: 'i' } },
      { 'patientDetails.patientName': { $regex: search, $options: 'i' } },
      { 'patientDetails.mobile': { $regex: search, $options: 'i' } },
      { 'deliveryAddress.phone': { $regex: search, $options: 'i' } },
      { 'deliveryAddress.city': { $regex: search, $options: 'i' } },
      { 'deliveryAddress.district': { $regex: search, $options: 'i' } },
      { status: { $regex: search, $options: 'i' } }
    ];
    if (/transit/i.test(search)) {
      searchConditions.push({ status: { $in: ['DISPATCHED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'] } });
    }
    if (/ship/i.test(search)) {
      searchConditions.push({ status: { $in: ['DISPATCHED', 'IN_TRANSIT', 'READY_FOR_DISPATCH'] } });
    }
    if (/deliver/i.test(search)) {
      searchConditions.push({ status: 'DELIVERED' });
    }
    if (query.$or) {
      query.$and = [...(query.$and || []), { $or: query.$or }, { $or: searchConditions }];
      delete query.$or;
    } else {
      query.$or = searchConditions;
    }
  }

  // Dynamic sorting configuration
  const sortObj = {};
  if (sortBy === 'grandTotal' || sortBy === 'total' || sortBy === 'amount') {
    sortObj.grandTotal = sortOrder;
  } else if (sortBy === 'status') {
    sortObj.status = sortOrder;
  } else if (sortBy === 'orderNumber') {
    sortObj.orderNumber = sortOrder;
  } else if (sortBy === 'patientName' || sortBy === 'name' || sortBy === 'customer') {
    sortObj['patientDetails.patientName'] = sortOrder;
  } else {
    sortObj.createdAt = sortOrder;
  }

  const skip = (page - 1) * limit;
  const [total, orders, revenueAgg] = await Promise.all([
    Order.countDocuments(query),
    Order.find(query)
      .populate('customerId', 'name mobile email')
      .populate('telecallerId', 'name email phone role')
      .populate('branchId', 'name code address phone alternatePhone postalPickupDetails karnatakaPostalDetails karnatakaBillerId billerId gstNumber')
      .sort(sortObj)
      .skip(skip)
      .limit(limit)
      .lean(),
    Order.aggregate([
      {
        $match: {
          ...query,
          ...(query.branchId && mongoose.Types.ObjectId.isValid(query.branchId)
            ? { branchId: new mongoose.Types.ObjectId(query.branchId) }
            : {}),
          ...(query.telecallerId && mongoose.Types.ObjectId.isValid(query.telecallerId)
            ? { telecallerId: new mongoose.Types.ObjectId(query.telecallerId) }
            : {}),
          $and: [...(query.$and || []), { status: { $ne: 'CANCELLED' } }]
        }
      },
      { $group: { _id: null, total: { $sum: '$grandTotal' } } }
    ])
  ]);

  const totalRevenue = revenueAgg[0]?.total || 0;
  if (Array.isArray(orders)) {
    orders.forEach(normalizeOrderCod);
  }

  return ApiResponse.paginated(res, orders, { page, limit, total, totalRevenue, sortBy, sortOrder: sortOrder === 1 ? 'asc' : 'desc' }, 'Orders retrieved');
});

export const getOrderById = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate('customerId', 'name mobile email addresses')
    .populate('telecallerId', 'name email phone role')
    .populate('branchId', 'name code address phone alternatePhone postalPickupDetails karnatakaPostalDetails karnatakaBillerId billerId gstNumber')
    .lean();

  if (!order) {
    throw new NotFoundError('Order');
  }

  if (req.user.role === ROLES.TELECALLER && order.telecallerId?._id?.toString() !== req.user.id) {
    throw new NotFoundError('Order');
  }

  normalizeOrderCod(order);

  const statusHistory = await OrderStatusHistory.find({ orderId: order._id })
    .populate('changedBy', 'name email role')
    .sort({ timestamp: -1 })
    .lean();

  return ApiResponse.success(res, { ...order, statusHistory }, 'Order details retrieved');
});

export const createOrder = asyncHandler(async (req, res) => {
  const order = await OrderService.createOrder(req.body, req.user, req);
  const populatedOrder = await Order.findById(order._id)
    .populate('customerId', 'name mobile email addresses')
    .populate('telecallerId', 'name email phone role')
    .populate('branchId', 'name code address phone alternatePhone postalPickupDetails karnatakaPostalDetails karnatakaBillerId billerId gstNumber')
    .lean();
  return ApiResponse.created(res, populatedOrder || order, 'Order created and stock reserved successfully');
});

export const transitionOrderStatus = asyncHandler(async (req, res) => {
  const { status, notes, cancellationReason, forceRevert, trackingNumber, courierName } = req.body;
  const isManagerOrAbove = [ROLES.OWNER, ROLES.MANAGER, ROLES.DISTRIBUTOR].includes(req.user.role);

  const order = await OrderService.transitionStatus(req.params.id, status, {
    changedBy: req.user,
    notes,
    cancellationReason,
    forceRevert: Boolean(forceRevert && isManagerOrAbove),
    trackingNumber,
    courierName,
    req
  });
  return ApiResponse.success(res, order, `Order transitioned to ${status}`);
});

export const bulkTransitionOrders = asyncHandler(async (req, res) => {
  const { orderIds, status, notes, forceRevert } = req.body;
  if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
    return ApiResponse.error(res, 'orderIds array is required', 400);
  }
  if (!status) {
    return ApiResponse.error(res, 'status is required', 400);
  }

  const isManagerOrAbove = [ROLES.OWNER, ROLES.MANAGER, ROLES.DISTRIBUTOR].includes(req.user.role);
  const result = await OrderService.bulkTransitionStatus(orderIds, status, {
    forceRevert: Boolean(forceRevert && isManagerOrAbove),
    changedBy: req.user,
    notes,
    req
  });

  return ApiResponse.success(res, result, `Bulk transitioned ${result.successCount} orders to ${status}`);
});

export const bulkAssignVerification = asyncHandler(async (req, res) => {
  const { orderIds, telecallerId } = req.body;
  if (!orderIds || !Array.isArray(orderIds) || !telecallerId) {
    return ApiResponse.error(res, 'orderIds array and telecallerId are required', 400);
  }

  const result = await OrderService.bulkAssignVerification(orderIds, telecallerId, req.user, req);
  return ApiResponse.success(res, result, `Assigned ${result.updatedCount} orders to telecaller`);
});

export const bulkVerifyOrders = asyncHandler(async (req, res) => {
  const { orderIds } = req.body;
  if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
    return ApiResponse.error(res, 'orderIds array is required', 400);
  }

  const result = await OrderService.bulkVerifyOrders(orderIds, req.user, req);
  return ApiResponse.success(res, result, `Verified ${result.verifiedCount} orders`);
});

export const autoDispatchOrders = asyncHandler(async (req, res) => {
  const branchId = req.branchScope.isGlobal ? req.body.branchId : req.branchScope.branchId;
  const result = await OrderService.autoDispatchOrders(branchId, req.user, req);
  return ApiResponse.success(res, result, `Auto-dispatched ${result.count} orders successfully`);
});

export const importExcelOrders = asyncHandler(async (req, res) => {
  const { orders } = req.body;
  if (!orders || !Array.isArray(orders) || orders.length === 0) {
    return ApiResponse.error(res, 'orders array is required', 400);
  }

  const branchId = req.branchScope.branchId || req.user.branchId;
  const result = await OrderService.importOrdersBatch(orders, branchId, req.user, req);
  return ApiResponse.success(res, result, `Imported ${result.imported} orders (${result.failed} failed)`);
});

export const exportOrders = asyncHandler(async (req, res) => {
  const query = recordScope(req.user, req, 'telecallerId');
  if (!req.branchScope.isGlobal && req.branchScope.branchId) {
    query.branchId = req.branchScope.branchId;
  }
  if (req.user.role === ROLES.TELECALLER && req.user.name && req.user.name.trim()) {
    const tcNameRegex = new RegExp(`^${escapeSearch(req.user.name.trim())}$`, 'i');
    query.$and = [
      ...(query.$and || []),
      {
        $or: [
          { telecallerName: { $exists: false } },
          { telecallerName: null },
          { telecallerName: '' },
          { telecallerName: tcNameRegex }
        ]
      }
    ];
  }
  if (req.user.role !== ROLES.TELECALLER && req.query.telecallerId && req.query.telecallerId !== 'ALL' && req.query.telecallerId !== 'undefined' && req.query.telecallerId !== 'null') {
    if (mongoose.Types.ObjectId.isValid(req.query.telecallerId)) {
      query.telecallerId = new mongoose.Types.ObjectId(req.query.telecallerId);
    }
  }
  if (req.query.status && req.query.status !== 'ALL') {
    const s = req.query.status.trim().toUpperCase();
    if (s === 'IN_TRANSIT' || s === 'TRANSIT' || s === 'SHIPPED' || s === 'DISPATCHED') {
      query.status = { $in: ['DISPATCHED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'] };
    } else {
      query.status = req.query.status;
    }
  }
  if (req.query.district && req.query.district !== 'ALL') {
    query['deliveryAddress.district'] = { $regex: req.query.district, $options: 'i' };
  }
  if (req.query.orderIds) {
    const ids = req.query.orderIds.split(',').filter(Boolean);
    if (ids.length > 0) query._id = { $in: ids };
  }

  const orders = await Order.find(query)
    .populate('customerId', 'name mobile email')
    .populate('telecallerId', 'name phone')
    .populate('branchId', 'name code address phone alternatePhone postalPickupDetails karnatakaPostalDetails karnatakaBillerId billerId gstNumber')
    .sort({ createdAt: -1 })
    .limit(5000)
    .lean();

  return ApiResponse.success(res, orders, `Export data retrieved for ${orders.length} orders`);
});

export const getOrderMetricsSummary = asyncHandler(async (req, res) => {
  // If user has no branch assigned, return zero metrics instead of erroring
  if (req.branchScope?.unassigned) {
    return ApiResponse.success(res, {
      totalOrders: 0, todayRev: 0, todayOrdersCount: 0, shippedCount: 0,
      packedCount: 0, toVerifyCount: 0, inQueueCount: 0, lowStockCount: 0,
      totalRevenue: 0, totalLeads: 0, deliveredOrdersCount: 0, newOrdersCount: 0,
      confirmedOrdersCount: 0, processingCount: 0, rtoOrdersCount: 0,
      cancelledCount: 0, stuckOrdersCount: 0, telecallerCounts: {}
    }, 'Order metrics summary retrieved');
  }

  const branchId = (!req.branchScope.isGlobal && req.branchScope.branchId)
    ? req.branchScope.branchId
    : null;
  const branchObjectId = branchId && mongoose.Types.ObjectId.isValid(branchId)
    ? new mongoose.Types.ObjectId(branchId)
    : null;

  const branchFilter = recordScope(req.user, req, 'telecallerId');
  const telecallerId = req.query.telecallerId;
  if (req.user.role !== ROLES.TELECALLER && telecallerId && telecallerId !== 'ALL' && telecallerId !== 'undefined' && telecallerId !== 'null') {
    if (mongoose.Types.ObjectId.isValid(telecallerId)) {
      branchFilter.telecallerId = new mongoose.Types.ObjectId(telecallerId);
    }
  }

  const branchAggFilter = {
    ...(branchObjectId ? { branchId: branchObjectId } : {}),
    ...(branchFilter.telecallerId ? { telecallerId: new mongoose.Types.ObjectId(branchFilter.telecallerId) } : {})
  };

  const { startOfToday } = businessDateBoundaries();

  const [
    totalOrders,
    todayOrdersAgg,
    shippedCount,
    packedCount,
    toVerifyCount,
    inQueueCount,
    lowStockCount,
    totalRevenueAgg,
    totalLeads,
    deliveredOrdersCount,
    newOrdersCount,
    confirmedOrdersCount,
    processingCount,
    rtoOrdersCount,
    cancelledCount,
    telecallerCountsAgg
  ] = await Promise.all([
    Order.countDocuments(branchFilter),
    Order.aggregate([
      { $match: { ...branchAggFilter, createdAt: { $gte: startOfToday }, status: { $ne: 'CANCELLED' } } },
      { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } }
    ]),
    Order.countDocuments({ ...branchFilter, status: { $in: ['DISPATCHED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'] } }),
    Order.countDocuments({ ...branchFilter, status: 'PACKED' }),
    Order.countDocuments({ ...branchFilter, status: 'NEW' }),
    Order.countDocuments({ ...branchFilter, status: { $in: ['PROCESSING', 'READY_FOR_PACKING', 'PACKED', 'READY_FOR_DISPATCH'] } }),
    Inventory.countDocuments({ ...(branchObjectId ? { branchId: branchObjectId } : {}), availableQuantity: { $lte: 20 } }),
    Order.aggregate([
      { $match: { ...branchAggFilter, status: { $ne: 'CANCELLED' } } },
      { $group: { _id: null, total: { $sum: '$grandTotal' } } }
    ]),
    Lead.countDocuments(recordScope(req.user, req, 'assignedTo')),
    Order.countDocuments({ ...branchFilter, status: 'DELIVERED' }),
    Order.countDocuments({ ...branchFilter, status: 'NEW' }),
    Order.countDocuments({ ...branchFilter, status: 'CONFIRMED' }),
    Order.countDocuments({ ...branchFilter, status: 'PROCESSING' }),
    Order.countDocuments({ ...branchFilter, status: 'RTO' }),
    Order.countDocuments({ ...branchFilter, status: 'CANCELLED' }),
    Order.aggregate([
      {
        $match: {
          ...(branchObjectId ? { branchId: branchObjectId } : {})
        }
      },
      {
        $group: {
          _id: '$telecallerId',
          count: { $sum: 1 }
        }
      }
    ])
  ]);

  const telecallerCounts = {};
  if (Array.isArray(telecallerCountsAgg)) {
    telecallerCountsAgg.forEach((item) => {
      if (item._id) {
        telecallerCounts[item._id.toString()] = item.count;
      }
    });
  }

  return ApiResponse.success(res, {
    totalOrders,
    todayRev: todayOrdersAgg[0]?.total || 0,
    todayOrdersCount: todayOrdersAgg[0]?.count || 0,
    shippedCount,
    packedCount,
    toVerifyCount,
    inQueueCount,
    lowStockCount,
    totalRevenue: totalRevenueAgg[0]?.total || 0,
    totalLeads,
    deliveredOrdersCount,
    newOrdersCount,
    confirmedOrdersCount,
    processingCount,
    rtoOrdersCount,
    cancelledCount,
    stuckOrdersCount: Math.max(0, (totalOrders || 0) - (deliveredOrdersCount || 0) - (cancelledCount || 0) - (rtoOrdersCount || 0)),
    telecallerCounts
  }, 'Order metrics summary retrieved');
});

export const getDistinctDistricts = asyncHandler(async (req, res) => {
  const districts = await Order.distinct('deliveryAddress.district', recordScope(req.user, req, 'telecallerId'));
  const filtered = districts.filter(Boolean).sort();
  return ApiResponse.success(res, filtered, 'Districts retrieved');
});

export const updateOrder = asyncHandler(async (req, res) => {
  const order = await OrderService.updateOrder(req.params.id, req.body, req.user, req);
  return ApiResponse.success(res, order, 'Order updated successfully');
});

export const deleteOrder = asyncHandler(async (req, res) => {
  const result = await OrderService.deleteOrder(req.params.id, req.user, req);
  return ApiResponse.success(res, result, 'Order deleted successfully');
});

export const bulkDeleteOrders = asyncHandler(async (req, res) => {
  const { orderIds = [], force = false } = req.body;
  const result = await OrderService.bulkDeleteOrders(orderIds, req.user, req, { force });
  return ApiResponse.success(
    res,
    result,
    `Successfully deleted ${result.deletedCount} orders (${result.failedCount} failed)`
  );
});

export const sendOrderWhatsApp = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate('customerId', 'name mobile')
    .populate('branchId', 'name billerId');
  if (!order) {
    return ApiResponse.error(res, 'Order not found', 404);
  }

  const result = await Msg91WhatsAppService.sendOrderConfirmation(order);
  if (!result.success && !result.dryRun) {
    const errorMsg = result.data?.errors || result.data?.message || result.error || 'Failed to send WhatsApp message via MSG91';
    return ApiResponse.error(
      res,
      typeof errorMsg === 'object' ? JSON.stringify(errorMsg) : String(errorMsg),
      result.status || 400,
      result
    );
  }

  order.whatsappConfirmationSentAt = new Date();
  order.whatsappConfirmationStatus = 'SENT';
  await order.save();

  const successMessage = result.dryRun
    ? 'WhatsApp order confirmation simulated (Dry-run: MSG91 auth key not set)'
    : 'WhatsApp order confirmation message queued successfully via MSG91 template';

  return ApiResponse.success(res, result.data || { dryRun: true }, successMessage);
});

export const sendOrderDispatchWhatsApp = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate('customerId', 'name mobile')
    .populate('branchId', 'name billerId');
  if (!order) {
    return ApiResponse.error(res, 'Order not found', 404);
  }

  // If trackingNumber is not set on order, look up active Shipment
  if (!order.trackingNumber) {
    const activeShipment = await Shipment.findOne({
      orderId: order._id,
      trackingStatus: { $ne: SHIPPING_STATUS.CANCELLED }
    }).sort({ createdAt: -1 });
    if (activeShipment) {
      order.trackingNumber = activeShipment.awbNumber;
      order.courierName = activeShipment.courierName || order.courierName;
      await order.save();
    }
  }

  if (!order.trackingNumber) {
    return ApiResponse.error(
      res,
      'Cannot send dispatch notification: Tracking number / Courier AWB has not been generated for this order yet.',
      400
    );
  }

  const result = await Msg91WhatsAppService.sendOrderDispatched(order);
  if (!result.success) {
    const errorMsg = result.data?.errors || result.data?.message || result.error || result.reason || 'Failed to send WhatsApp dispatch message via MSG91';
    order.whatsappDispatchStatus = 'FAILED';
    await order.save();
    return ApiResponse.error(
      res,
      typeof errorMsg === 'object' ? JSON.stringify(errorMsg) : String(errorMsg),
      result.status || 400,
      result
    );
  }

  order.whatsappDispatchSentAt = new Date();
  order.whatsappDispatchStatus = 'SENT';
  await order.save();

  return ApiResponse.success(res, result.data, 'WhatsApp order dispatch notification message queued successfully via MSG91');
});



