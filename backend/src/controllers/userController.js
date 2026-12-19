import { User } from '../models/User.js';
import { Branch } from '../models/Branch.js';
import { ApiResponse } from '../utils/apiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { NotFoundError, ConflictError, ForbiddenError } from '../utils/errors.js';
import { AuditService } from '../services/auditService.js';
import { AuthService } from '../services/authService.js';
import { ROLES } from '../constants/roles.js';
import { escapeSearch } from '../utils/queryHelpers.js';

const assertUserBranchAccess = (targetUser, reqUser, req) => {
  if (reqUser?.role === ROLES.OWNER) return;
  const managerBranchId = String(req?.branchScope?.branchId || reqUser?.branchId || (Array.isArray(reqUser?.branches) && reqUser.branches[0]) || '');
  const userBranchId = String(targetUser.branchId?._id || targetUser.branchId || '');
  const inBranches = Array.isArray(targetUser.branches) && targetUser.branches.some(b => String(b._id || b) === managerBranchId);
  if (targetUser.role === ROLES.OWNER || (userBranchId !== managerBranchId && !inBranches)) {
    throw new ForbiddenError('You can only manage users within your assigned branch');
  }
};

export const getUsers = asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 20;
  const search = req.query.search?.trim();
  const role = req.query.role;
  const effectiveBranchId = (!req.branchScope?.isGlobal && req.branchScope?.branchId)
    ? req.branchScope.branchId
    : req.query.branchId;

  const conditions = [];
  if (role) {
    conditions.push({ role });
  }

  // Non-owner staff (Manager, Distributor, Telecaller) must STRICTLY only view staff from their assigned branch
  if (req.user?.role !== ROLES.OWNER) {
    const managerBranchId = req.branchScope?.branchId || req.user?.branchId || (Array.isArray(req.user?.branches) && req.user.branches[0]);
    if (managerBranchId) {
      conditions.push({
        $or: [{ branchId: managerBranchId }, { branches: managerBranchId }]
      });
    } else {
      conditions.push({ _id: null });
    }
  } else if (effectiveBranchId && effectiveBranchId !== 'ALL') {
    conditions.push({
      $or: [{ branchId: effectiveBranchId }, { branches: effectiveBranchId }]
    });
  }

  if (search) {
    const safeSearch = escapeSearch(search);
    conditions.push({
      $or: [
        { name: { $regex: safeSearch, $options: 'i' } },
        { email: { $regex: safeSearch, $options: 'i' } },
        { phone: { $regex: safeSearch, $options: 'i' } }
      ]
    });
  }

  const query = conditions.length > 0 ? { $and: conditions } : {};

  const skip = (page - 1) * limit;
  const [total, users] = await Promise.all([
    User.countDocuments(query),
    User.find(query)
      .populate('branchId', 'name code')
      .populate('branches', 'name code')
      .select('-passwordHash')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean()
  ]);

  return ApiResponse.paginated(res, users, { page, limit, total }, 'Users retrieved successfully');
});

export const getUserById = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id)
    .populate('branchId', 'name code')
    .populate('branches', 'name code')
    .select('-passwordHash');

  if (!user) {
    throw new NotFoundError('User');
  }

  assertUserBranchAccess(user, req.user, req);

  return ApiResponse.success(res, user, 'User details retrieved');
});

export const createUser = asyncHandler(async (req, res) => {
  const { name, email, password, role, branchId, branches, phone } = req.body;

  // Non-owners (Managers) can only create staff for their own assigned branch
  let effectiveBranchId = branchId;
  let effectiveBranches = branches;
  if (req.user?.role !== ROLES.OWNER) {
    if (role === ROLES.OWNER) {
      throw new ForbiddenError('You cannot assign the Owner role');
    }
    const managerBranchId = req.branchScope?.branchId || req.user?.branchId || (Array.isArray(req.user?.branches) && req.user.branches[0]);
    effectiveBranchId = managerBranchId || null;
    effectiveBranches = managerBranchId ? [managerBranchId] : [];
  }

  // Handle Main Branch resolution when branchId is 'MAIN' or when role needs a branch
  if (effectiveBranchId === 'MAIN' || (!effectiveBranchId && role !== ROLES.OWNER && role !== ROLES.MANAGER)) {
    let mainBranch = await Branch.findOne({ $or: [{ code: 'MAIN' }, { name: /main/i }] });
    if (!mainBranch) mainBranch = await Branch.findOne({ isActive: true });
    if (!mainBranch) {
      mainBranch = await Branch.create({
        name: 'Main Branch',
        code: 'MAIN',
        branchType: 'COMPANY_OWNED',
        isActive: true
      });
    }
    effectiveBranchId = mainBranch._id;
    effectiveBranches = [mainBranch._id];
  }

  const normalizedEmail = email.toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw new ConflictError('A user with this email address already exists');
  }

  const passwordHash = await User.hashPassword(password);

  const newUser = new User({
    name,
    email: normalizedEmail,
    passwordHash,
    role,
    branchId: effectiveBranchId || null,
    branches: effectiveBranches || (effectiveBranchId ? [effectiveBranchId] : []),
    phone,
    isActive: true
  });

  await newUser.save();

  await AuditService.log({
    userId: req.user.id,
    branchId: effectiveBranchId || null,
    action: 'USER_CREATED',
    module: 'users',
    resourceType: 'User',
    resourceId: newUser._id,
    newValue: { name, email: normalizedEmail, role, branchId: effectiveBranchId },
    req
  });

  const responseUser = await User.findById(newUser._id)
    .populate('branchId', 'name code')
    .populate('branches', 'name code')
    .select('-passwordHash');

  return ApiResponse.created(res, responseUser, 'User created successfully');
});

export const updateUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) {
    throw new NotFoundError('User');
  }

  assertUserBranchAccess(user, req.user, req);

  const oldValue = user.toObject();
  const { name, role, branchId, branches, phone, isActive } = req.body;

  if (name !== undefined) user.name = name;
  if (role !== undefined) {
    if (req.user.role === ROLES.OWNER) {
      user.role = role;
    } else if (role !== ROLES.OWNER) {
      user.role = role;
    }
  }
  if (req.user.role === ROLES.OWNER) {
    if (branchId !== undefined) {
      if (branchId === 'MAIN') {
        let mainBranch = await Branch.findOne({ $or: [{ code: 'MAIN' }, { name: /main/i }] });
        if (!mainBranch) mainBranch = await Branch.findOne({ isActive: true });
        if (!mainBranch) {
          mainBranch = await Branch.create({
            name: 'Main Branch',
            code: 'MAIN',
            branchType: 'COMPANY_OWNED',
            isActive: true
          });
        }
        user.branchId = mainBranch._id;
        user.branches = [mainBranch._id];
      } else {
        user.branchId = branchId || null;
      }
    }
    if (branches !== undefined) {
      if (Array.isArray(branches) && branches.includes('MAIN')) {
        let mainBranch = await Branch.findOne({ $or: [{ code: 'MAIN' }, { name: /main/i }] });
        if (!mainBranch) mainBranch = await Branch.findOne({ isActive: true });
        if (!mainBranch) {
          mainBranch = await Branch.create({
            name: 'Main Branch',
            code: 'MAIN',
            branchType: 'COMPANY_OWNED',
            isActive: true
          });
        }
        user.branches = branches.map(b => (b === 'MAIN' ? mainBranch._id : b));
      } else {
        user.branches = branches;
      }
    }
  }
  if (phone !== undefined) user.phone = phone;
  if (isActive !== undefined) user.isActive = isActive;

  await user.save();

  await AuditService.log({
    userId: req.user.id,
    branchId: user.branchId,
    action: 'USER_UPDATED',
    module: 'users',
    resourceType: 'User',
    resourceId: user._id,
    oldValue,
    newValue: user.toObject(),
    req
  });

  const updatedUser = await User.findById(user._id)
    .populate('branchId', 'name code')
    .populate('branches', 'name code')
    .select('-passwordHash');

  return ApiResponse.success(res, updatedUser, 'User updated successfully');
});

export const toggleUserStatus = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) {
    throw new NotFoundError('User');
  }

  assertUserBranchAccess(user, req.user, req);

  user.isActive = !user.isActive;
  await user.save();

  // If user disabled, invalidate sessions
  if (!user.isActive) {
    await AuthService.logoutAllDevices(user._id);
  }

  await AuditService.log({
    userId: req.user.id,
    branchId: user.branchId,
    action: user.isActive ? 'USER_ACTIVATED' : 'USER_DISABLED',
    module: 'users',
    resourceType: 'User',
    resourceId: user._id,
    newValue: { isActive: user.isActive },
    req
  });

  return ApiResponse.success(res, { id: user._id, isActive: user.isActive }, `User ${user.isActive ? 'activated' : 'disabled'} successfully`);
});

export const adminResetPassword = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) {
    throw new NotFoundError('User');
  }

  assertUserBranchAccess(user, req.user, req);

  user.passwordHash = await User.hashPassword(req.body.password);
  user.passwordChangedAt = new Date();
  user.failedLoginAttempts = 0;
  user.isLocked = false;
  user.lockUntil = null;
  await user.save();

  // Logout on all devices
  await AuthService.logoutAllDevices(user._id);

  await AuditService.log({
    userId: req.user.id,
    branchId: user.branchId,
    action: 'USER_PASSWORD_RESET_BY_ADMIN',
    module: 'users',
    resourceType: 'User',
    resourceId: user._id,
    req
  });

  return ApiResponse.success(res, null, 'User password has been reset successfully');
});

export const deleteUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) {
    throw new NotFoundError('User');
  }

  assertUserBranchAccess(user, req.user, req);

  if (user.role === 'OWNER') {
    throw new ConflictError('Cannot delete Owner account');
  }

  if (req.user.id === user._id.toString()) {
    throw new ConflictError('Cannot delete your own active account');
  }

  // Logout on all devices
  await AuthService.logoutAllDevices(user._id);

  // Delete user permanently
  await User.findByIdAndDelete(user._id);

  await AuditService.log({
    userId: req.user.id,
    branchId: user.branchId,
    action: 'USER_DELETED',
    module: 'users',
    resourceType: 'User',
    resourceId: user._id,
    oldValue: { name: user.name, email: user.email, role: user.role, phone: user.phone },
    req
  });

  return ApiResponse.success(res, null, 'Staff account permanently deleted');
});

export const bulkDeleteUsers = asyncHandler(async (req, res) => {
  const { userIds } = req.body;
  if (!Array.isArray(userIds) || userIds.length === 0) {
    return ApiResponse.badRequest(res, 'No user IDs provided for deletion');
  }

  const usersToDelete = await User.find({ _id: { $in: userIds } });
  const idsToDelete = [];

  for (const user of usersToDelete) {
    if (user.role === 'OWNER') continue;
    if (req.user.id === user._id.toString()) continue;

    try {
      assertUserBranchAccess(user, req.user, req);
    } catch {
      continue;
    }

    await AuthService.logoutAllDevices(user._id);
    await User.findByIdAndDelete(user._id);
    idsToDelete.push(user._id);

    await AuditService.log({
      userId: req.user.id,
      branchId: user.branchId,
      action: 'USER_DELETED',
      module: 'users',
      resourceType: 'User',
      resourceId: user._id,
      oldValue: { name: user.name, email: user.email, role: user.role, phone: user.phone },
      req
    });
  }

  return ApiResponse.success(res, { deletedCount: idsToDelete.length }, `Successfully deleted ${idsToDelete.length} staff accounts`);
});

