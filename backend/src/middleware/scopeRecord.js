import { recordScope } from '../utils/recordScope.js';
import { AppError, NotFoundError } from '../utils/errors.js';
import { ROLES } from '../constants/roles.js';
import mongoose from 'mongoose';

export const scopeRecord = (Model, ownershipField) => async (req, res, next, id) => {
  try {
    if (!mongoose.isValidObjectId(id)) throw new AppError('Invalid record ID', 400);
    if (req.user?.role === ROLES.OWNER) {
      const exists = await Model.exists({ _id: id });
      if (!exists) throw new NotFoundError(Model.modelName);
      return next();
    }
    const scope = recordScope(req.user, req, ownershipField);
    if (Array.isArray(req.branchScope?.allowedBranchIds) && req.branchScope.allowedBranchIds.length > 1) {
      scope.branchId = { $in: req.branchScope.allowedBranchIds };
    }
    const exists = await Model.exists({ _id: id, ...scope });
    if (!exists) throw new NotFoundError(Model.modelName);
    next();
  } catch (err) { next(err); }
};
