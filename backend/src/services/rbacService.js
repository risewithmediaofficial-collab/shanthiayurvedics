import { Role } from '../models/Role.js';
import { Permission } from '../models/Permission.js';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS } from '../constants/permissions.js';
import { ROLES } from '../constants/roles.js';

const ROLE_CACHE_TTL_MS = 60 * 1000;
const rolePermissionsCache = new Map();

export class RbacService {
  /**
   * Invalidate cached permissions for a role (or all roles)
   */
  static invalidateCache(roleName) {
    if (roleName) {
      rolePermissionsCache.delete(roleName.toUpperCase());
    } else {
      rolePermissionsCache.clear();
    }
  }

  /**
   * Get all effective permissions for a role (cached with 60s TTL)
   */
  static async getPermissionsForRole(roleName) {
    if (roleName === ROLES.OWNER) {
      return Object.values(PERMISSIONS);
    }

    const key = (roleName || '').toUpperCase();
    const cached = rolePermissionsCache.get(key);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.permissions;
    }

    const role = await Role.findOne({ name: key }).lean();
    const permissions = (role && Array.isArray(role.permissions))
      ? role.permissions
      : (DEFAULT_ROLE_PERMISSIONS[roleName] || []);

    rolePermissionsCache.set(key, {
      permissions,
      expiresAt: Date.now() + ROLE_CACHE_TTL_MS
    });

    return permissions;
  }

  /**
   * Check if a role possesses a specific permission
   */
  static async hasPermission(roleName, requiredPermission) {
    if (roleName === ROLES.OWNER) return true;
    const permissions = await this.getPermissionsForRole(roleName);
    return permissions.includes(requiredPermission);
  }

  /**
   * Ensure default roles and permissions exist in database
   */
  static async initializeDefaultRoles() {
    // 1. Seed all permissions
    const permissionDocs = Object.entries(PERMISSIONS).map(([key, code]) => {
      const moduleName = code.split('.')[0];
      return {
        code,
        module: moduleName,
        description: `Permission to perform ${code}`
      };
    });

    for (const perm of permissionDocs) {
      await Permission.findOneAndUpdate({ code: perm.code }, perm, { upsert: true });
    }

    // 2. Seed default roles
    for (const [roleName, permissions] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
      await Role.findOneAndUpdate(
        { name: roleName },
        {
          $setOnInsert: {
            name: roleName,
            description: `Default system role: ${roleName}`,
            isSystemRole: true
          },
          $set: { permissions }
        },
        { upsert: true }
      );
    }
  }
}

export default RbacService;
