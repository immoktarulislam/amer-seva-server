import type { NextFunction, Request, Response } from "express";
import { EmployeeModel } from "../models/employee.model.js";
import { SalaryStructureModel } from "../models/salary-structure.model.js";
import { recordAuditLog } from "../services/audit-log.service.js";
import { ApiError } from "../utils/api-error.js";

function maskAccountNumber(accountNumber?: string): string | undefined {
  if (!accountNumber) return undefined;
  const trimmed = accountNumber.trim();
  if (trimmed.length <= 4) return "****";
  return `****${trimmed.slice(-4)}`;
}

/**
 * Employee Self-Service: returns ONLY the logged-in employee's active salary structure.
 * Full bank account number is masked to respect admin-restricted bank details.
 */
export async function getMySalaryStructure(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.employee) {
      throw ApiError.forbidden("No employee profile linked to your account");
    }

    const structure = await SalaryStructureModel.findOne({
      employeeId: req.employee._id,
      isActive: true,
    })
      .sort({ createdAt: -1 })
      .lean();

    if (!structure) {
      res.json({ success: true, data: null });
      return;
    }

    res.json({
      success: true,
      data: {
        ...structure,
        bankInfo: {
          bankName: structure.bankInfo?.bankName,
          accountHolderName: structure.bankInfo?.accountHolderName,
          accountNumberMasked: maskAccountNumber(structure.bankInfo?.accountNumber),
          paymentMethod: structure.bankInfo?.paymentMethod ?? "BANK_TRANSFER",
        },
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Admin/HR only: full salary structure & bank details for any employee.
 */
export async function getEmployeeSalaryStructure(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const employee = await EmployeeModel.findById(req.params.employeeId).select(
      "_id employeeCode fullName designation"
    );
    if (!employee) {
      throw ApiError.notFound("Employee not found");
    }

    const structure = await SalaryStructureModel.findOne({
      employeeId: employee._id,
      isActive: true,
    })
      .sort({ createdAt: -1 })
      .lean();

    res.json({ success: true, data: { employee, salaryStructure: structure } });
  } catch (error) {
    next(error);
  }
}

/**
 * Admin/HR only: create or replace active salary structure with audit trail.
 */
export async function upsertEmployeeSalaryStructure(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const employee = await EmployeeModel.findById(req.params.employeeId);
    if (!employee) {
      throw ApiError.notFound("Employee not found");
    }

    const previous = await SalaryStructureModel.findOne({
      employeeId: employee._id,
      isActive: true,
    }).lean();

    await SalaryStructureModel.updateMany(
      { employeeId: employee._id, isActive: true },
      { $set: { isActive: false } }
    );

    const created = await SalaryStructureModel.create({
      employeeId: employee._id,
      basicMonthlySalary: req.body.basicMonthlySalary,
      allowances: req.body.allowances ?? [],
      fixedDeductions: req.body.fixedDeductions ?? [],
      overtimeRatePerHour: req.body.overtimeRatePerHour,
      bankInfo: req.body.bankInfo ?? previous?.bankInfo ?? { paymentMethod: "BANK_TRANSFER" },
      effectiveFrom: req.body.effectiveFrom ?? new Date(),
      isActive: true,
      updatedBy: req.user!.id,
    });

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: "SALARY_STRUCTURE_UPDATED",
      resourceType: "salaryStructures",
      resourceId: created._id.toString(),
      targetEmployeeId: employee._id,
      previousValue: previous
        ? {
            basicMonthlySalary: previous.basicMonthlySalary,
            allowances: previous.allowances,
            fixedDeductions: previous.fixedDeductions,
          }
        : undefined,
      newValue: {
        basicMonthlySalary: created.basicMonthlySalary,
        allowances: created.allowances,
        fixedDeductions: created.fixedDeductions,
      },
      ipAddress: req.ip,
    });

    res.status(201).json({ success: true, data: created });
  } catch (error) {
    next(error);
  }
}
