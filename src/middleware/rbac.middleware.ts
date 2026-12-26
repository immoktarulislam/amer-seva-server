import type { NextFunction, Request, Response } from "express";
import type { UserRole } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";

export function isAdminRole(role: UserRole): boolean {
  return role === "SUPER_ADMIN" || role === "HR_ADMIN";
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(ApiError.unauthorized("Authentication required"));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        ApiError.forbidden(
          "You do not have sufficient role permissions for this resource"
        )
      );
    }

    return next();
  };
}

export const requireAdminOrHR = requireRole("SUPER_ADMIN", "HR_ADMIN");
export const requireSuperAdmin = requireRole("SUPER_ADMIN");

/**
 * Resolves the effective employeeId for endpoints that support both admin queries
 * and employee self-service. Prevents privilege escalation via query/param spoofing.
 */
export function assertSelfOrAdminEmployeeAccess(
  req: Request,
  targetEmployeeId?: string
): string {
  if (!req.user) {
    throw ApiError.unauthorized("Authentication required");
  }

  if (isAdminRole(req.user.role)) {
    if (!targetEmployeeId) {
      throw ApiError.badRequest("Employee identifier is required");
    }
    return targetEmployeeId;
  }

  if (!req.employee) {
    throw ApiError.forbidden("No employee profile is linked to your account");
  }

  const ownEmployeeId = req.employee._id.toString();
  if (targetEmployeeId && targetEmployeeId !== ownEmployeeId) {
    throw ApiError.forbidden(
      "Access denied: you may only access your own employee records"
    );
  }

  return ownEmployeeId;
}
