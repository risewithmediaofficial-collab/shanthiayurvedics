import mongoose from 'mongoose';
import { Product } from '../models/Product.js';
import { Branch } from '../models/Branch.js';
import { Inventory } from '../models/Inventory.js';
import { StockMovement } from '../models/StockMovement.js';
import { StockTransfer } from '../models/StockTransfer.js';
import { InventoryService } from '../services/inventoryService.js';
import { ApiResponse } from '../utils/apiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { NotFoundError } from '../utils/errors.js';
import { AuditService } from '../services/auditService.js';
import { assertRecordAccess } from '../utils/recordScope.js';
import { escapeSearch } from '../utils/queryHelpers.js';
import { ROLES } from '../constants/roles.js';

export const getInventory = asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const isExport = req.query.export === 'true';
  const limit = isExport ? 5000 : parseInt(req.query.limit, 10) || 50;
  const search = req.query.search?.trim();
  const startDate = req.query.startDate;
  const endDate = req.query.endDate;
  const sortBy = req.query.sortBy || 'productName';
  const sortOrder = req.query.sortOrder === 'asc' || req.query.sortOrder === '1' ? 1 : -1;

  // Clean up any orphaned or inactive product stock records in the background
  const inactiveProductIds = await Product.find({ isActive: false }).distinct('_id');
  if (inactiveProductIds.length > 0) {
    await Inventory.deleteMany({ productId: { $in: inactiveProductIds } });
  }

  // Auto-heal any legacy or orphaned inventory records where branchId is null or points to a non-existent branch
  try {
    const validBranchIds = await Branch.find().distinct('_id');
    const defaultBranch = (await Branch.findOne({ isActive: true }).sort({ createdAt: 1 })) || (await Branch.findOne());
    if (defaultBranch) {
      const orphanedRecords = await Inventory.find({
        $or: [
          { branchId: null },
          { branchId: { $exists: false } },
          { branchId: { $nin: validBranchIds } }
        ]
      });

      for (const orphan of orphanedRecords) {
        if (!orphan.productId) {
          await Inventory.deleteOne({ _id: orphan._id });
          continue;
        }
        const existingDefaultRecord = await Inventory.findOne({
          productId: orphan.productId,
          branchId: defaultBranch._id,
          _id: { $ne: orphan._id }
        });

        if (existingDefaultRecord) {
          existingDefaultRecord.availableQuantity += (orphan.availableQuantity || 0);
          existingDefaultRecord.reservedQuantity += (orphan.reservedQuantity || 0);
          existingDefaultRecord.damagedQuantity += (orphan.damagedQuantity || 0);
          await existingDefaultRecord.save();
          await Inventory.deleteOne({ _id: orphan._id });
        } else {
          orphan.branchId = defaultBranch._id;
          await orphan.save();
        }
      }
    }
  } catch (_healErr) {
    // Non-blocking auto-repair
  }

  // Auto-sync: Ensure ALL active products in the catalog have an Inventory entry for active branches
  try {
    const activeProducts = await Product.find({ isActive: { $ne: false } }).select('_id').lean();
    if (activeProducts.length > 0) {
      let targetBranchId = (!req.branchScope.isGlobal && req.branchScope.branchId && req.branchScope.branchId !== 'ALL' && req.branchScope.branchId !== 'MAIN')
        ? req.branchScope.branchId
        : null;

      const branchesToSync = targetBranchId
        ? [targetBranchId]
        : await Branch.find({ isActive: true }).distinct('_id');

      for (const bId of branchesToSync) {
        if (!bId) continue;
        const existingProductIds = await Inventory.find({ branchId: bId }).distinct('productId');
        const existingSet = new Set(existingProductIds.map((id) => id.toString()));
        const missing = activeProducts.filter((p) => !existingSet.has(p._id.toString()));

        if (missing.length > 0) {
          const docs = missing.map((p) => ({
            productId: p._id,
            branchId: bId,
            availableQuantity: 0,
            reservedQuantity: 0,
            allocatedQuantity: 0,
            dispatchedQuantity: 0,
            returnedQuantity: 0,
            damagedQuantity: 0,
            isActive: true
          }));
          await Inventory.insertMany(docs, { ordered: false });
        }
      }
    }
  } catch (_syncErr) {
    // Non-blocking auto-sync
  }

  const query = {};
  if (!req.branchScope.isGlobal && req.branchScope.branchId && req.branchScope.branchId !== 'ALL' && req.branchScope.branchId !== 'MAIN') {
    query.branchId = req.branchScope.branchId;
  }

  // Filter products by active status and optional search term
  if (search) {
    const safeSearch = escapeSearch(search);
    const matchingProductIds = await Product.find({
      isActive: { $ne: false },
      $or: [
        { name: { $regex: safeSearch, $options: 'i' } },
        { sku: { $regex: safeSearch, $options: 'i' } },
        { category: { $regex: safeSearch, $options: 'i' } }
      ]
    }).distinct('_id');
    query.productId = { $in: matchingProductIds };
  } else {
    const activeProductIds = await Product.find({ isActive: { $ne: false } }).distinct('_id');
    query.productId = { $in: activeProductIds };
  }

  if (startDate || endDate) {
    query.updatedAt = {};
    if (startDate) {
      query.updatedAt.$gte = new Date(startDate.includes('T') ? startDate : `${startDate}T00:00:00.000Z`);
    }
    if (endDate) {
      query.updatedAt.$lte = new Date(endDate.includes('T') ? endDate : `${endDate}T23:59:59.999Z`);
    }
  }

  const sortObj = {};
  if (sortBy === 'availableQuantity' || sortBy === 'stock' || sortBy === 'quantity') {
    sortObj.availableQuantity = sortOrder;
  } else if (sortBy === 'reservedQuantity') {
    sortObj.reservedQuantity = sortOrder;
  } else if (sortBy === 'updatedAt') {
    sortObj.updatedAt = sortOrder;
  } else if (sortBy === 'createdAt') {
    sortObj.createdAt = sortOrder;
  }

  const skip = (page - 1) * limit;
  let findQuery = Inventory.find(query)
    .populate('productId', 'name sku category price mrp lowStockThreshold isActive')
    .populate('batchId', 'batchNumber expiryDate mrp')
    .populate('branchId', 'name code');

  if (Object.keys(sortObj).length > 0) {
    findQuery = findQuery.sort(sortObj);
  }

  const [total, rawInventory] = await Promise.all([
    Inventory.countDocuments(query),
    findQuery.lean()
  ]);

  // Ensure only valid records with active products are included
  let inventory = rawInventory.filter((item) => Boolean(item.productId && item.productId.isActive !== false));

  // Sort by product name if requested
  if (sortBy === 'productName' || sortBy === 'name') {
    inventory.sort((a, b) => {
      const nameA = (a.productId?.name || '').toLowerCase();
      const nameB = (b.productId?.name || '').toLowerCase();
      return sortOrder === 1 ? nameA.localeCompare(nameB) : nameB.localeCompare(nameA);
    });
  }

  const paginatedInventory = isExport ? inventory : inventory.slice(skip, skip + limit);

  return ApiResponse.paginated(
    res,
    paginatedInventory,
    { page, limit: isExport ? inventory.length : limit, total: inventory.length },
    'Inventory records retrieved'
  );
});

export const getStockMovements = asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const isExport = req.query.export === 'true';
  const limit = isExport ? 5000 : parseInt(req.query.limit, 10) || 25;
  const productId = req.query.productId;
  const type = req.query.type;
  const startDate = req.query.startDate;
  const endDate = req.query.endDate;
  const sortBy = req.query.sortBy || 'createdAt';
  const sortOrder = req.query.sortOrder === 'asc' || req.query.sortOrder === '1' ? 1 : -1;

  const query = {};
  if (!req.branchScope.isGlobal && req.branchScope.branchId) {
    query.branchId = req.branchScope.branchId;
  }
  if (productId) query.productId = productId;
  if (type) query.type = type;

  if (startDate || endDate) {
    query.createdAt = {};
    if (startDate) {
      query.createdAt.$gte = new Date(startDate.includes('T') ? startDate : `${startDate}T00:00:00.000Z`);
    }
    if (endDate) {
      query.createdAt.$lte = new Date(endDate.includes('T') ? endDate : `${endDate}T23:59:59.999Z`);
    }
  }

  const sortObj = {};
  if (sortBy === 'quantity') sortObj.quantity = sortOrder;
  else if (sortBy === 'type') sortObj.type = sortOrder;
  else sortObj.createdAt = sortOrder;

  const skip = (page - 1) * limit;
  let findQuery = StockMovement.find(query)
    .populate('productId', 'name sku')
    .populate('batchId', 'batchNumber')
    .populate('branchId', 'name code')
    .populate('performedBy', 'name email')
    .sort(sortObj);

  if (!isExport) {
    findQuery = findQuery.skip(skip).limit(limit);
  }

  const [total, movements] = await Promise.all([
    StockMovement.countDocuments(query),
    findQuery.lean()
  ]);

  return ApiResponse.paginated(
    res,
    movements,
    { page, limit: isExport ? movements.length : limit, total },
    'Stock movements ledger retrieved'
  );
});

export const stockIn = asyncHandler(async (req, res) => {
  const branchId = req.body.branchId || (!req.branchScope?.isGlobal ? req.branchScope?.branchId : null);
  const result = await InventoryService.stockIn({
    inventoryId: req.body.inventoryId,
    productId: req.body.productId,
    batchId: req.body.batchId,
    branchId,
    quantity: Number(req.body.quantity),
    reason: req.body.reason,
    notes: req.body.notes,
    user: req.user,
    req
  });
  return ApiResponse.success(res, result, 'Stock In recorded successfully');
});

export const stockOut = asyncHandler(async (req, res) => {
  const branchId = req.body.branchId || (!req.branchScope?.isGlobal ? req.branchScope?.branchId : null);
  const result = await InventoryService.stockOut({
    inventoryId: req.body.inventoryId,
    productId: req.body.productId,
    batchId: req.body.batchId,
    branchId,
    quantity: Number(req.body.quantity),
    reason: req.body.reason,
    notes: req.body.notes,
    user: req.user,
    req
  });
  return ApiResponse.success(res, result, 'Stock Out recorded successfully');
});

export const adjustStock = asyncHandler(async (req, res) => {
  const branchId = req.body.branchId || (!req.branchScope?.isGlobal ? req.branchScope?.branchId : null);
  const rawNewAvail = req.body.newAvailable !== undefined ? req.body.newAvailable : req.body.newAvailableQuantity;
  const result = await InventoryService.adjustStock({
    inventoryId: req.body.inventoryId,
    productId: req.body.productId,
    batchId: req.body.batchId,
    branchId,
    newAvailable: Number(rawNewAvail),
    reason: req.body.reason,
    notes: req.body.notes,
    user: req.user,
    req
  });
  return ApiResponse.success(res, result, 'Stock adjusted successfully');
});

export const getStockTransfers = asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 20;

  const query = {};
  if (!req.branchScope.isGlobal && req.branchScope.branchId) {
    query.$or = [{ fromBranchId: req.branchScope.branchId }, { toBranchId: req.branchScope.branchId }];
  }

  const skip = (page - 1) * limit;
  const [total, transfers] = await Promise.all([
    StockTransfer.countDocuments(query),
    StockTransfer.find(query)
      .populate('fromBranchId', 'name code')
      .populate('toBranchId', 'name code')
      .populate('requestedBy', 'name email')
      .populate('approvedBy', 'name email')
      .populate('items.productId', 'name sku')
      .populate('items.batchId', 'batchNumber')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
  ]);

  return ApiResponse.paginated(res, transfers, { page, limit, total }, 'Stock transfers retrieved');
});

export const createStockTransfer = asyncHandler(async (req, res) => {
  const transfer = await InventoryService.createStockTransfer({
    fromBranchId: req.body.fromBranchId,
    toBranchId: req.body.toBranchId,
    items: req.body.items,
    notes: req.body.notes,
    user: req.user,
    req
  });
  return ApiResponse.created(res, transfer, 'Stock transfer requested successfully');
});

export const dispatchStockTransfer = asyncHandler(async (req, res) => {
  const transfer = await InventoryService.dispatchStockTransfer(
    req.params.id,
    req.body,
    req.user,
    req
  );
  return ApiResponse.success(res, transfer, 'Stock transfer dispatched');
});

export const receiveStockTransfer = asyncHandler(async (req, res) => {
  const transfer = await InventoryService.receiveStockTransfer(
    req.params.id,
    req.user,
    req
  );
  return ApiResponse.success(res, transfer, 'Stock transfer received and verified');
});

export const toggleStockStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { isActive, isOutOfStockNote } = req.body;

  const inv = await Inventory.findById(id).populate('productId');
  if (!inv) {
    if (req.user?.role === ROLES.OWNER) {
      // If id might be a productId directly (Owner only)
      const product = await Product.findById(id);
      if (product) {
        product.isActive = isActive !== undefined ? Boolean(isActive) : !product.isActive;
        await product.save();
        await Inventory.updateMany({ productId: product._id }, { $set: { isActive: product.isActive, isOutOfStockNote: !product.isActive } });
        return ApiResponse.success(res, product, `Product stock marked as ${product.isActive ? 'Active' : 'Inactive'}`);
      }
    }
    throw new NotFoundError('Inventory or Product record');
  }
  assertRecordAccess(inv, req.user, req, null, 'Inventory');

  if (isActive !== undefined) {
    inv.isActive = Boolean(isActive);
  } else {
    inv.isActive = !inv.isActive;
  }

  if (isOutOfStockNote !== undefined) {
    inv.isOutOfStockNote = Boolean(isOutOfStockNote);
  } else {
    inv.isOutOfStockNote = !inv.isActive;
  }

  await inv.save();

  // Keep Product.isActive in sync
  if (inv.productId) {
    await Product.findByIdAndUpdate(inv.productId._id || inv.productId, {
      isActive: inv.isActive
    });
  }

  return ApiResponse.success(
    res,
    {
      _id: inv._id,
      productId: inv.productId?._id,
      isActive: inv.isActive,
      isOutOfStockNote: inv.isOutOfStockNote
    },
    `Stock item marked as ${inv.isActive ? 'Active' : 'Inactive (Out of Stock)'}`
  );
});

export const deleteInventory = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (mongoose.isValidObjectId(id)) {
    const inv = await Inventory.findById(id).populate('productId');
    if (inv) {
      assertRecordAccess(inv, req.user, req, null, 'Inventory');
      await Inventory.findByIdAndDelete(id);

      await AuditService.log({
        userId: req.user?._id || req.user?.id,
        action: 'INVENTORY_DELETED',
        module: 'inventory',
        resourceType: 'Inventory',
        resourceId: id,
        req
      });

      return ApiResponse.success(res, null, 'Stock entry removed successfully');
    }

    // If it's a productId, delete all inventory for this product (Owner only)
    if (req.user?.role === ROLES.OWNER) {
      const invByProd = await Inventory.find({ productId: id });
      if (invByProd.length > 0) {
        await Inventory.deleteMany({ productId: id });
        return ApiResponse.success(res, null, 'Stock entries removed successfully');
      }
    }
  }

  return ApiResponse.success(res, null, 'Stock entry removed successfully');
});

