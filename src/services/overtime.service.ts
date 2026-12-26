import type { Types } from "mongoose";
import { EmployeeModel } from "../models/employee.model.js";
import { OvertimeModel } from "../models/overtime.model.js";
import type { UserRole } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";
import { recordAuditLog } from "./audit-log.service.js";
import { createNotification } from "./notification.service.js";

export async function listOvertimeRecords(
  query: Record<string, unknown>,
  scopedEmployeeId?: Types.ObjectId | string
) {
  const { page, limit, skip } = parsePagination(query, 20, 100);
  const filter: Record<string, unknown> = {};

  if (scopedEmployeeId) {
    filter.employeeId = scopedEmployeeId;
  } else if (typeof query.employeeId === "string" && query.employeeId.trim()) {
    filter.employeeId = query.employeeId.trim();
  }

  if (typeof query.status === "string" && query.status.trim()) {
    filter.status = query.status.trim();
  }

  if (query.month && query.year) {
    const month = String(Number(query.month)).padStart(2, "0");
    const year = Number(query.year);
    filter.date = { $regex: `^${year}-${month}-` };
  }

  const [items, total] = await Promise.all([
    OvertimeModel.find(filter)
      .populate("employeeId", "employeeCode fullName designation departmentId")
      .sort({ date: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    OvertimeModel.countDocuments(filter),
  ]);

  return {
    items,
    meta: buildPaginationMeta(total, page, limit),
  };
}

export async function reviewOvertimeRecord(
  overtimeId: string,
  payload: {
    decision: "APPROVED" | "REJECTED";
    approvedMinutes?: number;
    rateMultiplier?: number;
    reviewNote?: string;
  },
  actor: { userId: string; role: UserRole; ipAddress?: string }
) {
  const overtime = await OvertimeModel.findById(overtimeId);
  if (!overtime) {
    throw ApiError.notFound("Overtime record not found");
  }

  const previous = {
    status: overtime.status,
    approvedMinutes: overtime.approvedMinutes,
    amount: overtime.amount,
  };

  if (payload.decision === "APPROVED") {
    const minutes =
      payload.approvedMinutes !== undefined
        ? Math.min(payload.approvedMinutes, overtime.calculatedMinutes)
        : overtime.calculatedMinutes;
    const multiplier = payload.rateMultiplier ?? overtime.rateMultiplier;

    overtime.status = "APPROVED";
    overtime.approvedMinutes = minutes;
    overtime.rateMultiplier = multiplier;
    overtime.amount = Number(
      ((minutes / 60) * overtime.hourlyRateSnapshot * multiplier).toFixed(2)
    );
  } else {
    overtime.status = "REJECTED";
    overtime.approvedMinutes = 0;
    overtime.amount = 0;
  }

  overtime.reviewedBy = actor.userId;
  overtime.reviewedAt = new Date();
  overtime.reviewNote = payload.reviewNote;
  await overtime.save();

  const employee = await EmployeeModel.findById(overtime.employeeId);

  await recordAuditLog({
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: `OVERTIME_${payload.decision}`,
    resourceType: "overtime",
    resourceId: overtime._id.toString(),
    targetEmployeeId: overtime.employeeId,
    previousValue: previous,
    newValue: {
      status: overtime.status,
      approvedMinutes: overtime.approvedMinutes,
      amount: overtime.amount,
    },
    ipAddress: actor.ipAddress,
  });

  if (employee?.userId) {
    await createNotification({
      recipientUserId: employee.userId,
      type: "OVERTIME",
      title: `Overtime ${payload.decision}`,
      message: `Your overtime for ${overtime.date} was ${payload.decision.toLowerCase()}.`,
      link: "/portal/overtime",
    });
  }

  return overtime;
}
