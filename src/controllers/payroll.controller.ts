import type { NextFunction, Request, Response } from "express";
import { EmployeeModel } from "../models/employee.model.js";
import { PayrollModel } from "../models/payroll.model.js";
import { isAdminRole } from "../middleware/rbac.middleware.js";
import {
  approvePayrollRecord,
  generateMonthlyPayroll,
  listPayrollRecords,
  markPayrollPaid,
  updatePayrollAdjustments,
} from "../services/payroll.service.js";
import { streamPayslipPdf } from "../services/pdf.service.js";
import { ApiError } from "../utils/api-error.js";

export async function listMyPayroll(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.employee) {
      throw ApiError.forbidden("No employee profile linked to your account");
    }
    const result = await listPayrollRecords(
      req.query as Record<string, unknown>,
      req.employee._id.toString()
    );
    res.json({ success: true, data: result.items, meta: result.meta });
  } catch (error) {
    next(error);
  }
}

export async function listAllPayroll(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = await listPayrollRecords(req.query as Record<string, unknown>);
    res.json({ success: true, data: result.items, meta: result.meta });
  } catch (error) {
    next(error);
  }
}

export async function getPayrollById(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const payroll = await PayrollModel.findById(req.params.id)
      .populate({
        path: "employeeId",
        select: "employeeCode fullName email designation departmentId",
        populate: { path: "departmentId", select: "name code" },
      })
      .lean();

    if (!payroll) {
      throw ApiError.notFound("Payroll record not found");
    }

    const ownerId =
      payroll.employeeId &&
      typeof payroll.employeeId === "object" &&
      "_id" in payroll.employeeId
        ? String((payroll.employeeId as { _id: unknown })._id)
        : String(payroll.employeeId);

    if (!isAdminRole(req.user!.role)) {
      if (!req.employee || req.employee._id.toString() !== ownerId) {
        throw ApiError.forbidden(
          "Access denied: you may only view your own salary records"
        );
      }
    }

    res.json({ success: true, data: payroll });
  } catch (error) {
    next(error);
  }
}

export async function downloadPayslipPdf(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const payroll = await PayrollModel.findById(req.params.id);
    if (!payroll) {
      throw ApiError.notFound("Payroll record not found");
    }

    if (!isAdminRole(req.user!.role)) {
      if (
        !req.employee ||
        req.employee._id.toString() !== payroll.employeeId.toString()
      ) {
        throw ApiError.forbidden(
          "Access denied: you may only download your own payslips"
        );
      }
    }

    const employee = await EmployeeModel.findById(payroll.employeeId)
      .populate("departmentId", "name code")
      .lean();

    if (!employee) {
      throw ApiError.notFound("Employee not found");
    }

    await streamPayslipPdf(res, payroll, employee);
  } catch (error) {
    next(error);
  }
}

export async function generatePayroll(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const records = await generateMonthlyPayroll(req.body, {
      userId: req.user!.id,
      role: req.user!.role,
      ipAddress: req.ip,
    });
    res.status(201).json({ success: true, data: records });
  } catch (error) {
    next(error);
  }
}

export async function updatePayroll(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const updated = await updatePayrollAdjustments(req.params.id!, req.body, {
      userId: req.user!.id,
      role: req.user!.role,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}

export async function approvePayroll(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const updated = await approvePayrollRecord(req.params.id!, {
      userId: req.user!.id,
      role: req.user!.role,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}

export async function markPaid(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const updated = await markPayrollPaid(
      req.params.id!,
      req.body.paymentReference,
      {
        userId: req.user!.id,
        role: req.user!.role,
        ipAddress: req.ip,
      }
    );
    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}
