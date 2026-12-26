import type { NextFunction, Request, Response } from "express";
import { DepartmentModel } from "../models/department.model.js";
import { EmployeeModel } from "../models/employee.model.js";
import { UserModel } from "../models/user.model.js";
import { recordAuditLog } from "../services/audit-log.service.js";
import {
  createEmployeeWithAccount,
  exportEmployeesToCsv,
  listEmployeesDirectory,
} from "../services/employee.service.js";
import { streamIdCardPdf, type IdCardEmployeeInfo } from "../services/pdf.service.js";
import { ApiError } from "../utils/api-error.js";
import { assertSelfOrAdminEmployeeAccess } from "../middleware/rbac.middleware.js";

export async function listEmployees(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = await listEmployeesDirectory(req.query as Record<string, unknown>);
    res.json({ success: true, data: data.items, meta: data.meta });
  } catch (error) {
    next(error);
  }
}

export async function exportEmployees(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const csv = await exportEmployeesToCsv(req.query as Record<string, unknown>);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="amer-porichoi-employees.csv"`
    );
    res.send(csv);
  } catch (error) {
    next(error);
  }
}

export async function getMyProfile(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.employee) {
      throw ApiError.notFound("Employee profile not found for current user");
    }
    const employee = await EmployeeModel.findById(req.employee._id)
      .populate("departmentId", "name code")
      .lean();
    res.json({ success: true, data: { employee, user: req.user } });
  } catch (error) {
    next(error);
  }
}

export async function updateMyProfile(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.employee) {
      throw ApiError.notFound("Employee profile not found for current user");
    }

    const update: Record<string, unknown> = {};
    const unset: Record<string, 1> = {};
    if (req.body.phone !== undefined) update.phone = req.body.phone;
    if (req.body.profilePhoto !== undefined) {
      if (req.body.profilePhoto) {
        update.profilePhoto = req.body.profilePhoto;
      } else {
        unset.profilePhoto = 1;
      }
    }
    if (req.body.address !== undefined) update.address = req.body.address;
    if (req.body.locationConsentGranted !== undefined) {
      update.locationConsent = {
        granted: Boolean(req.body.locationConsentGranted),
        grantedAt: req.body.locationConsentGranted ? new Date() : undefined,
      };
    }

    const updateOps: Record<string, unknown> = {};
    if (Object.keys(update).length > 0) updateOps.$set = update;
    if (Object.keys(unset).length > 0) updateOps.$unset = unset;

    const updated = await EmployeeModel.findByIdAndUpdate(
      req.employee._id,
      updateOps,
      { new: true, runValidators: true }
    ).populate("departmentId", "name code");

    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}

export async function getEmployeeById(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const employee = await EmployeeModel.findById(req.params.id)
      .populate("departmentId", "name code")
      .lean();

    if (!employee) {
      throw ApiError.notFound("Employee not found");
    }

    res.json({ success: true, data: employee });
  } catch (error) {
    next(error);
  }
}

export async function getIdCardPdf(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    let targetId = String(req.params.id);
    if (targetId === "me") {
      if (!req.employee) {
        throw ApiError.notFound("Employee profile not found for current user");
      }
      targetId = req.employee._id.toString();
    }

    const resolvedId = assertSelfOrAdminEmployeeAccess(req, targetId);
    const employee = await EmployeeModel.findById(resolvedId).populate(
      "departmentId",
      "name code"
    );
    if (!employee) {
      throw ApiError.notFound("Employee not found");
    }

    await streamIdCardPdf(res, employee as unknown as IdCardEmployeeInfo);
  } catch (error) {
    next(error);
  }
}

export async function createEmployee(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const employee = await createEmployeeWithAccount(req.body, {
      userId: req.user!.id,
      role: req.user!.role,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: employee });
  } catch (error) {
    next(error);
  }
}

export async function updateEmployee(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const existing = await EmployeeModel.findById(req.params.id);
    if (!existing) {
      throw ApiError.notFound("Employee not found");
    }

    if (req.body.departmentId) {
      const deptExists = await DepartmentModel.exists({ _id: req.body.departmentId });
      if (!deptExists) {
        throw ApiError.notFound("Department not found");
      }
    }

    if (req.body.role && req.user!.role !== "SUPER_ADMIN" && req.body.role === "SUPER_ADMIN") {
      throw ApiError.forbidden("Only a Super Admin can assign the SUPER_ADMIN role");
    }

    if (req.body.biometricId !== undefined) {
      const normalizedBiometricId =
        String(req.body.biometricId ?? "").trim().toUpperCase() || undefined;
      if (normalizedBiometricId) {
        const duplicate = await EmployeeModel.exists({
          biometricId: normalizedBiometricId,
          _id: { $ne: existing._id },
        });
        if (duplicate) {
          throw ApiError.conflict(
            `Biometric ID "${normalizedBiometricId}" is already assigned to another employee`
          );
        }
      }
      req.body.biometricId = normalizedBiometricId;
    }

    const allowedFields = [
      "employeeCode",
      "biometricId",
      "fullName",
      "profilePhoto",
      "email",
      "phone",
      "address",
      "designation",
      "departmentId",
      "joiningDate",
      "employmentStatus",
      "shift",
      "weeklyOffDays",
    ] as const;

    const previousSnapshot: Record<string, unknown> = {};
    const nextSnapshot: Record<string, unknown> = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        const value =
          field === "profilePhoto" ? req.body[field] || undefined : req.body[field];
        previousSnapshot[field] = existing.get(field);
        existing.set(field, value);
        nextSnapshot[field] = value;
      }
    }

    await existing.save();

    if (existing.userId) {
      const userPatch: Record<string, unknown> = {};
      if (req.body.fullName) userPatch.name = req.body.fullName;
      if (req.body.role) userPatch.role = req.body.role;
      if (req.body.employmentStatus === "TERMINATED" || req.body.employmentStatus === "RESIGNED") {
        userPatch.isActive = false;
      } else if (req.body.employmentStatus === "ACTIVE") {
        userPatch.isActive = true;
      }
      if (Object.keys(userPatch).length > 0) {
        await UserModel.findByIdAndUpdate(existing.userId, userPatch);
      }
    }

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: "EMPLOYEE_UPDATED",
      resourceType: "employees",
      resourceId: existing._id.toString(),
      targetEmployeeId: existing._id,
      previousValue: previousSnapshot,
      newValue: nextSnapshot,
      ipAddress: req.ip,
    });

    const populated = await existing.populate("departmentId", "name code");
    res.json({ success: true, data: populated });
  } catch (error) {
    next(error);
  }
}

export async function deleteEmployee(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const employee = await EmployeeModel.findById(req.params.id);
    if (!employee) {
      throw ApiError.notFound("Employee not found");
    }

    employee.employmentStatus = "TERMINATED";
    await employee.save();

    if (employee.userId) {
      await UserModel.findByIdAndUpdate(employee.userId, { isActive: false });
    }

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: "EMPLOYEE_DEACTIVATED",
      resourceType: "employees",
      resourceId: employee._id.toString(),
      targetEmployeeId: employee._id,
      ipAddress: req.ip,
    });

    res.json({
      success: true,
      message: "Employee marked as terminated and login deactivated",
    });
  } catch (error) {
    next(error);
  }
}
