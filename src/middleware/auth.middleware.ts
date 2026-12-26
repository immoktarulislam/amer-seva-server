import type { NextFunction, Request, Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { getAuth } from "../config/auth.js";
import { EmployeeModel } from "../models/employee.model.js";
import { USER_ROLES, type UserRole } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
) {
  try {
    const auth = getAuth();
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session || !session.user) {
      throw ApiError.unauthorized("Invalid or expired session");
    }

    const sessionUser = session.user as Record<string, unknown>;
    const rawRole = String(sessionUser.role ?? "EMPLOYEE");
    const role: UserRole = (USER_ROLES as readonly string[]).includes(rawRole)
      ? (rawRole as UserRole)
      : "EMPLOYEE";

    const isActive = sessionUser.isActive !== false;
    if (!isActive) {
      throw ApiError.forbidden("Your account has been deactivated");
    }

    const userId = String(sessionUser.id);
    const employeeIdField =
      typeof sessionUser.employeeId === "string"
        ? sessionUser.employeeId
        : undefined;

    const employee = employeeIdField
      ? await EmployeeModel.findById(employeeIdField)
      : await EmployeeModel.findOne({ userId });

    req.user = {
      id: userId,
      email: String(sessionUser.email),
      name: String(sessionUser.name),
      role,
      employeeId: employee?._id.toString() ?? employeeIdField,
      isActive,
      image:
        typeof sessionUser.image === "string" ? sessionUser.image : null,
    };
    req.employee = employee;

    next();
  } catch (error) {
    next(error);
  }
}
