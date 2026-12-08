import mongoose from 'mongoose';
import { Order } from '../models/Order.js';
import { Lead } from '../models/Lead.js';
import { FollowUp } from '../models/FollowUp.js';
import { Inventory } from '../models/Inventory.js';
import { Product } from '../models/Product.js';
import { CallHistory } from '../models/CallHistory.js';
import { Branch } from '../models/Branch.js';
import { User } from '../models/User.js';
import { StockTransfer } from '../models/StockTransfer.js';
import { ORDER_STATUS } from '../constants/orderStates.js';
import { LEAD_STATUS, FOLLOWUP_STATUS } from '../constants/leadStates.js';
import { ROLES } from '../constants/roles.js';
import { businessDateBoundaries } from '../utils/businessTime.js';

export class DashboardService {
  /**
   * Helper: Date ranges
   */
  static getDateBoundaries() {
    return businessDateBoundaries();
  }

  /**
   * Owner Dashboard Metrics & Visuals
   */
  static async getOwnerDashboard(branchId = 'ALL') {
    const { startOfToday, startOfYesterday, endOfYesterday, startOfWeek, startOfMonth } = this.getDateBoundaries();
    const branchFilter = branchId && branchId !== 'ALL' ? { branchId: new mongoose.Types.ObjectId(branchId) } : {};

    // 1. Sales Aggregates
    const [
      allTimeSales,
      todaySales,
      yestSales,
      weekSales,
      monthSales,
      totalOrders,
      shippedOrders,
      totalLeads,
      todayLeads,
      convertedLeads,
      allBranchesList
    ] = await Promise.all([
      Order.aggregate([
        { $match: { ...branchFilter, status: { $ne: ORDER_STATUS.CANCELLED } } },
        { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } }
      ]),
      Order.aggregate([
        { $match: { ...branchFilter, createdAt: { $gte: startOfToday }, status: { $ne: ORDER_STATUS.CANCELLED } } },
        { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } }
      ]),
      Order.aggregate([
        { $match: { ...branchFilter, createdAt: { $gte: startOfYesterday, $lte: endOfYesterday }, status: { $ne: ORDER_STATUS.CANCELLED } } },
        { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } }
      ]),
      Order.aggregate([
        { $match: { ...branchFilter, createdAt: { $gte: startOfWeek }, status: { $ne: ORDER_STATUS.CANCELLED } } },
        { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } }
      ]),
      Order.aggregate([
        { $match: { ...branchFilter, createdAt: { $gte: startOfMonth }, status: { $ne: ORDER_STATUS.CANCELLED } } },
        { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } }
      ]),
      Order.countDocuments(branchFilter),
      Order.countDocuments({ ...branchFilter, status: { $in: [ORDER_STATUS.DISPATCHED, ORDER_STATUS.DELIVERED] } }),
      Lead.countDocuments(branchFilter),
      Lead.countDocuments({ ...branchFilter, createdAt: { $gte: startOfToday } }),
      Lead.countDocuments({ ...branchFilter, status: LEAD_STATUS.CONVERTED }),
      Branch.find(branchFilter.branchId ? { _id: branchFilter.branchId } : {}).populate('managerId', 'name phone email').lean()
    ]);

    const allTimeRevenue = allTimeSales[0]?.total || 0;
    const salesToday = todaySales[0]?.total || 0;
    const ordersToday = todaySales[0]?.count || 0;
    const salesYesterday = yestSales[0]?.total || 0;
    const salesWeek = weekSales[0]?.total || 0;
    const salesMonth = monthSales[0]?.total || 0;
    const conversionRate = totalLeads > 0 ? ((convertedLeads / totalLeads) * 100).toFixed(1) : 0;
    const aov = ordersToday > 0 ? Math.round(salesToday / ordersToday) : 0;

    // Enrich branches with their orders & revenue
    const franchiseBranches = await Promise.all(
      allBranchesList.map(async (br) => {
        const [ordersCount, revenueAgg, telecallerCount] = await Promise.all([
          Order.countDocuments({ branchId: br._id }),
          Order.aggregate([
            { $match: { branchId: br._id, status: { $ne: ORDER_STATUS.CANCELLED } } },
            { $group: { _id: null, total: { $sum: '$grandTotal' } } }
          ]),
          User.countDocuments({ branchId: br._id, role: ROLES.TELECALLER })
        ]);

        return {
          ...br,
          ordersCount,
          totalRevenue: revenueAgg[0]?.total || 0,
          telecallerCount,
          managerName: br.managerName || br.managerId?.name || '',
          managerPhone: br.managerPhone || br.managerId?.phone || ''
        };
      })
    );

    // 2. Orders by Status
    const ordersByStatus = await Order.aggregate([
      { $match: branchFilter },
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ]);

    // 3. Branch Comparison Matrix
    const branchComparison = await Order.aggregate([
      { $match: { ...(branchFilter.branchId ? { branchId: branchFilter.branchId } : {}), status: { $ne: ORDER_STATUS.CANCELLED } } },
      {
        $group: {
          _id: '$branchId',
          totalRevenue: { $sum: '$grandTotal' },
          ordersCount: { $sum: 1 }
        }
      },
      {
        $lookup: {
          from: 'branches',
          localField: '_id',
          foreignField: '_id',
          as: 'branch'
        }
      },
      { $unwind: '$branch' },
      {
        $project: {
          branchName: '$branch.name',
          branchCode: '$branch.code',
          totalRevenue: 1,
          ordersCount: 1
        }
      }
    ]);

    // 4. Low Stock Summary
    const lowStockItems = await Inventory.find({
      ...(branchFilter.branchId ? { branchId: branchFilter.branchId } : {}),
      availableQuantity: { $lte: 20 }
    })
      .populate('productId', 'name sku price lowStockThreshold')
      .populate('branchId', 'name code')
      .limit(10)
      .lean();

    // 5. Branch Telecallers with Live Performance Metrics
    const branchTelecallers = await User.find({
      role: ROLES.TELECALLER,
      ...(branchFilter.branchId ? { $or: [{ branchId: branchFilter.branchId }, { branches: branchFilter.branchId }] } : {})
    }).select('name email phone isActive username').lean();

    const telecallerPerformance = await Promise.all(
      branchTelecallers.map(async (tc) => {
        const [leadsCount, convertedCount, ordersAgg] = await Promise.all([
          Lead.countDocuments({ assignedTo: tc._id }),
          Lead.countDocuments({ assignedTo: tc._id, status: LEAD_STATUS.CONVERTED }),
          Order.aggregate([
            { $match: { telecallerId: tc._id, status: { $ne: ORDER_STATUS.CANCELLED } } },
            { $group: { _id: null, total: { $sum: '$grandTotal' } } }
          ])
        ]);

        return {
          _id: tc._id,
          name: tc.name || tc.username || 'Telecaller',
          phone: tc.phone || '—',
          email: tc.email || '',
          leads: leadsCount,
          converted: convertedCount,
          revenue: ordersAgg[0]?.total || 0,
          isActive: tc.isActive
        };
      })
    );

    telecallerPerformance.sort((a, b) => (b.revenue || 0) - (a.revenue || 0));

    return {
      kpis: {
        allTimeRevenue,
        salesToday,
        ordersToday,
        salesYesterday,
        salesWeek,
        salesMonth,
        conversionRate,
        aov,
        totalOrders,
        shippedOrders,
        totalLeads,
        todayLeads,
        convertedLeads
      },
      branches: franchiseBranches,
      ordersByStatus,
      branchComparison,
      lowStockItems,
      telecallers: telecallerPerformance
    };
  }

  /**
   * Telecaller Dashboard
   */
  static async getTelecallerDashboard(userId, branchId) {
    const { startOfToday, endOfToday } = this.getDateBoundaries();
    const userObjectId = new mongoose.Types.ObjectId(userId);
    const user = await User.findById(userObjectId).select('branchId').lean();
    const branchFilter = branchId && branchId !== 'ALL' ? { branchId: new mongoose.Types.ObjectId(branchId) } : user?.branchId ? { branchId: user.branchId } : {};

    const [
      newAssignedLeads,
      todayFollowups,
      overdueFollowups,
      todayCalls,
      todayOrders,
      totalAssignedLeads,
      convertedLeads
    ] = await Promise.all([
      Lead.countDocuments({ assignedTo: userObjectId, status: LEAD_STATUS.NEW }),
      FollowUp.countDocuments({
        telecallerId: userObjectId,
        status: FOLLOWUP_STATUS.PENDING,
        scheduledAt: { $gte: startOfToday, $lte: endOfToday }
      }),
      FollowUp.countDocuments({
        telecallerId: userObjectId,
        status: FOLLOWUP_STATUS.PENDING,
        scheduledAt: { $lt: startOfToday }
      }),
      CallHistory.countDocuments({ telecallerId: userObjectId, createdAt: { $gte: startOfToday } }),
      Order.aggregate([
        { $match: { telecallerId: userObjectId, createdAt: { $gte: startOfToday } } },
        { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } }
      ]),
      Lead.countDocuments({ assignedTo: userObjectId }),
      Lead.countDocuments({ assignedTo: userObjectId, status: LEAD_STATUS.CONVERTED })
    ]);

    const todaySales = todayOrders[0]?.total || 0;
    const ordersCount = todayOrders[0]?.count || 0;
    const conversionRate = totalAssignedLeads > 0 ? ((convertedLeads / totalAssignedLeads) * 100).toFixed(1) : 0;

    const telecallerTeam = await User.find({
      role: ROLES.TELECALLER,
      ...(branchFilter.branchId ? { branchId: branchFilter.branchId } : {})
    }).select('_id name branchId').lean();

    const teamPerformance = await Promise.all(
      telecallerTeam.map(async (telecaller) => {
        const [leadsFollowed, ordersCreatedAgg, revenueAgg] = await Promise.all([
          FollowUp.countDocuments({ telecallerId: telecaller._id }),
          Order.aggregate([
            { $match: { telecallerId: telecaller._id, status: { $ne: ORDER_STATUS.CANCELLED } } },
            { $group: { _id: null, count: { $sum: 1 } } }
          ]),
          Order.aggregate([
            { $match: { telecallerId: telecaller._id, status: { $ne: ORDER_STATUS.CANCELLED } } },
            { $group: { _id: null, total: { $sum: '$grandTotal' } } }
          ])
        ]);

        return {
          employeeName: telecaller.name,
          employeeId: telecaller._id,
          leadsFollowed,
          ordersCreated: ordersCreatedAgg[0]?.count || 0,
          revenue: revenueAgg[0]?.total || 0
        };
      })
    );

    const recentCalls = await CallHistory.find({ telecallerId: userObjectId })
      .populate('leadId', 'name mobile')
      .populate('customerId', 'name mobile')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();

    return {
      kpis: {
        newAssignedLeads,
        todayFollowups,
        overdueFollowups,
        todayCalls,
        todaySales,
        ordersCount,
        conversionRate,
        totalAssignedLeads
      },
      teamPerformance: teamPerformance.sort((a, b) => b.revenue - a.revenue || b.ordersCreated - a.ordersCreated),
      recentCalls
    };
  }

  /**
   * Manager Dashboard - Complete Branch Operations & Telecaller Monitoring
   */
  static async getManagerDashboard(branchId) {
    const { startOfToday } = this.getDateBoundaries();
    const branchFilter = branchId && branchId !== 'ALL' ? { branchId: new mongoose.Types.ObjectId(branchId) } : {};

    const [
      totalLeads,
      todayLeads,
      totalOrders,
      todayOrdersAgg,
      pendingFollowups,
      newOrders,
      processingOrders,
      packingOrders,
      dispatchOrders,
      shippedOrders,
      deliveredOrders,
      rtoOrders,
      lowStockCount,
      telecallersList,
      branchInfo,
      lowStockItems,
      ordersByStatus,
      allBranchesList
    ] = await Promise.all([
      Lead.countDocuments(branchFilter),
      Lead.countDocuments({ ...branchFilter, createdAt: { $gte: startOfToday } }),
      Order.countDocuments(branchFilter),
      Order.aggregate([
        { $match: { ...branchFilter, createdAt: { $gte: startOfToday }, status: { $ne: ORDER_STATUS.CANCELLED } } },
        { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } }
      ]),
      FollowUp.countDocuments({ ...branchFilter, status: FOLLOWUP_STATUS.PENDING }),
      Order.countDocuments({ ...branchFilter, status: ORDER_STATUS.NEW }),
      Order.countDocuments({ ...branchFilter, status: ORDER_STATUS.PROCESSING }),
      Order.countDocuments({ ...branchFilter, status: ORDER_STATUS.READY_FOR_PACKING }),
      Order.countDocuments({ ...branchFilter, status: ORDER_STATUS.READY_FOR_DISPATCH }),
      Order.countDocuments({ ...branchFilter, status: ORDER_STATUS.DISPATCHED }),
      Order.countDocuments({ ...branchFilter, status: ORDER_STATUS.DELIVERED }),
      Order.countDocuments({ ...branchFilter, status: ORDER_STATUS.RTO }),
      Inventory.countDocuments({ ...(branchFilter.branchId ? { branchId: branchFilter.branchId } : {}), availableQuantity: { $lte: 20 } }),
      User.find({
        role: ROLES.TELECALLER,
        ...(branchFilter.branchId ? { $or: [{ branchId: branchFilter.branchId }, { branches: branchFilter.branchId }] } : {})
      })
        .select('name email phone isActive')
        .lean(),
      branchFilter.branchId ? Branch.findById(branchFilter.branchId).lean() : null,
      Inventory.find({
        ...(branchFilter.branchId ? { branchId: branchFilter.branchId } : {}),
        availableQuantity: { $lte: 20 }
      })
        .populate('productId', 'name sku price lowStockThreshold')
        .populate('branchId', 'name code')
        .limit(10)
        .lean(),
      Order.aggregate([
        { $match: branchFilter },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),
      Branch.find(branchFilter.branchId ? { _id: branchFilter.branchId } : {}).lean()
    ]);

    const todayRev = todayOrdersAgg[0]?.total || 0;
    const todayOrdersCount = todayOrdersAgg[0]?.count || 0;
    const inQueue = processingOrders + packingOrders + dispatchOrders;

    // Telecaller live stats
    const telecallerStats = await Promise.all(
      telecallersList.map(async (tc) => {
        const [assignedCount, todayCalls, todaySalesAgg] = await Promise.all([
          Lead.countDocuments({ assignedTo: tc._id }),
          CallHistory.countDocuments({ telecallerId: tc._id, createdAt: { $gte: startOfToday } }),
          Order.aggregate([
            { $match: { telecallerId: tc._id, createdAt: { $gte: startOfToday }, status: { $ne: ORDER_STATUS.CANCELLED } } },
            { $group: { _id: null, total: { $sum: '$grandTotal' }, count: { $sum: 1 } } }
          ])
        ]);

        return {
          ...tc,
          assignedCount,
          todayCalls,
          todayOrders: todaySalesAgg[0]?.count || 0,
          todaySales: todaySalesAgg[0]?.total || 0
        };
      })
    );

    // Operating Hubs with metrics
    const franchiseBranches = await Promise.all(
      allBranchesList.map(async (br) => {
        const [ordersCount, revenueAgg, telecallerCount] = await Promise.all([
          Order.countDocuments({ branchId: br._id }),
          Order.aggregate([
            { $match: { branchId: br._id, status: { $ne: ORDER_STATUS.CANCELLED } } },
            { $group: { _id: null, total: { $sum: '$grandTotal' } } }
          ]),
          User.countDocuments({ branchId: br._id, role: ROLES.TELECALLER })
        ]);

        return {
          ...br,
          ordersCount,
          totalRevenue: revenueAgg[0]?.total || 0,
          telecallerCount,
          managerName: br.managerName || '',
          managerPhone: br.managerPhone || ''
        };
      })
    );

    return {
      kpis: {
        totalLeads,
        todayLeads,
        totalOrders,
        todayOrdersCount,
        todayRev,
        pendingFollowups,
        inQueue,
        shippedOrders,
        deliveredOrders,
        toVerifyOrders: newOrders,
        lowStockCount,
        allTimeRevenue: todayRev,
        conversionRate: totalLeads > 0 ? ((totalOrders / totalLeads) * 100).toFixed(1) : 0,
        aov: todayOrdersCount > 0 ? Math.round(todayRev / todayOrdersCount) : 0
      },
      queues: {
        newOrders,
        processingOrders,
        packingOrders,
        dispatchOrders,
        shippedOrders,
        deliveredOrders,
        rtoOrders,
        lowStockCount
      },
      telecallers: telecallerStats,
      branches: franchiseBranches,
      ordersByStatus,
      lowStockItems,
      branch: branchInfo || (franchiseBranches[0] ? franchiseBranches[0] : { name: 'Shanthi Ayurvedas Main Hub', code: 'HSR' })
    };
  }

  /**
   * Distributor Dashboard - Branch Stock Inventory & Warehouse Transfers
   */
  static async getDistributorDashboard(branchId, userId) {
    let resolvedBranchId = branchId;
    if (!resolvedBranchId || resolvedBranchId === 'ALL') {
      const user = await User.findById(userId).select('branchId branches').lean();
      resolvedBranchId = user?.branchId || user?.branches?.[0];
    }

    const isValidBranch = resolvedBranchId && resolvedBranchId !== 'ALL' && mongoose.Types.ObjectId.isValid(resolvedBranchId);
    const branchFilter = isValidBranch
      ? { branchId: new mongoose.Types.ObjectId(resolvedBranchId) }
      : {};

    // 1. Inventory counts & valuation (only active products)
    const activeProductIds = await Product.find({ isActive: { $ne: false } }).distinct('_id');
    const inventoryDocs = await Inventory.find({
      ...branchFilter,
      productId: { $in: activeProductIds }
    })
      .populate('productId', 'name sku price lowStockThreshold category isActive')
      .populate('batchId', 'batchNumber expiryDate mfgDate')
      .populate('branchId', 'name code')
      .lean();

    let totalStockUnits = 0;
    let inventoryValuation = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let inactiveCount = 0;

    const stockItems = inventoryDocs.map((inv) => {
      const price = inv.productId?.price || 0;
      const qty = inv.availableQuantity || 0;
      const threshold = inv.productId?.lowStockThreshold || 20;
      totalStockUnits += qty;
      inventoryValuation += qty * price;

      const isItemActive = inv.isActive !== undefined ? inv.isActive : (inv.productId?.isActive !== false);
      const isOutOfStock = qty === 0 || !isItemActive || Boolean(inv.isOutOfStockNote);

      if (!isItemActive) {
        inactiveCount++;
        outOfStockCount++;
      } else if (qty === 0) {
        outOfStockCount++;
      } else if (qty <= threshold) {
        lowStockCount++;
      }

      return {
        _id: inv._id,
        productId: inv.productId?._id,
        productName: inv.productId?.name || 'Ayurvedic Product',
        sku: inv.productId?.sku || 'SKU-GEN',
        category: inv.productId?.category || 'General',
        price,
        batchNumber: inv.batchId?.batchNumber || 'BATCH-DEFAULT',
        expiryDate: inv.batchId?.expiryDate,
        availableQuantity: qty,
        reservedQuantity: inv.reservedQuantity || 0,
        allocatedQuantity: inv.allocatedQuantity || 0,
        lowStockThreshold: threshold,
        isLowStock: isItemActive && qty > 0 && qty <= threshold,
        isOutOfStock,
        isActive: isItemActive,
        isOutOfStockNote: Boolean(inv.isOutOfStockNote),
        stockValue: qty * price
      };
    });

    // 2. Branch Info
    const branchInfo = isValidBranch
      ? await Branch.findById(resolvedBranchId).populate('managerId', 'name phone email').populate('distributorId', 'name phone email').lean()
      : null;

    // 3. Stock Transfers (both incoming and outgoing for this branch)
    const transferFilter = isValidBranch
      ? { $or: [{ fromBranchId: new mongoose.Types.ObjectId(resolvedBranchId) }, { toBranchId: new mongoose.Types.ObjectId(resolvedBranchId) }] }
      : {};

    const recentTransfers = await StockTransfer.find(transferFilter)
      .populate('fromBranchId', 'name code')
      .populate('toBranchId', 'name code')
      .populate('items.productId', 'name sku')
      .populate('requestedBy', 'name')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();

    const pendingIncomingTransfers = recentTransfers.filter(
      (t) => t.toBranchId?._id?.toString() === resolvedBranchId?.toString() && t.status !== 'COMPLETED' && t.status !== 'CANCELLED'
    ).length;

    // 4. Branch Orders & Total Sales (scoped to this branch)
    const branchOrdersFilter = isValidBranch ? { branchId: new mongoose.Types.ObjectId(resolvedBranchId) } : {};
    const [branchOrdersCount, branchSalesAgg, recentBranchOrders] = await Promise.all([
      Order.countDocuments(branchOrdersFilter),
      Order.aggregate([
        { $match: { ...branchOrdersFilter, status: { $ne: ORDER_STATUS.CANCELLED } } },
        { $group: { _id: null, total: { $sum: '$grandTotal' } } }
      ]),
      Order.find(branchOrdersFilter)
        .populate('telecallerId', 'name')
        .select('orderNumber grandTotal status customerName customerPhone createdAt items telecallerId paymentMethod')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean()
    ]);

    // 5. Each Telecaller in this branch & their individual sales
    const branchTelecallers = await User.find({
      role: ROLES.TELECALLER,
      ...branchFilter
    }).select('name email phone isActive branchId').lean();

    const telecallerStats = await Promise.all(
      branchTelecallers.map(async (tc) => {
        const orderMatch = {
          telecallerId: tc._id,
          status: { $ne: ORDER_STATUS.CANCELLED }
        };
        if (isValidBranch) {
          orderMatch.branchId = new mongoose.Types.ObjectId(resolvedBranchId);
        }

        const [assignedLeads, salesAgg] = await Promise.all([
          Lead.countDocuments({ assignedTo: tc._id }),
          Order.aggregate([
            { $match: orderMatch },
            { $group: { _id: null, count: { $sum: 1 }, total: { $sum: '$grandTotal' } } }
          ])
        ]);

        return {
          _id: tc._id,
          id: tc._id,
          name: tc.name,
          email: tc.email,
          phone: tc.phone,
          isActive: tc.isActive !== false,
          assignedLeads,
          totalOrders: salesAgg[0]?.count || 0,
          totalSales: salesAgg[0]?.total || 0
        };
      })
    );

    // Sort telecallers by sales descending
    telecallerStats.sort((a, b) => b.totalSales - a.totalSales);

    return {
      kpis: {
        totalProducts: stockItems.length,
        totalStockUnits,
        inventoryValuation,
        lowStockCount,
        outOfStockCount,
        branchOrdersCount,
        branchRevenue: branchSalesAgg[0]?.total || 0,
        telecallerCount: telecallerStats.length,
        topTelecallerName: telecallerStats[0]?.name || '—',
        topTelecallerSales: telecallerStats[0]?.totalSales || 0
      },
      stockItems: stockItems.sort((a, b) => a.availableQuantity - b.availableQuantity),
      telecallers: telecallerStats,
      orders: recentBranchOrders,
      branch: branchInfo || { name: 'Assigned Branch', code: 'BR' }
    };
  }
}

export default DashboardService;
