import type { NextFunction, Request, Response } from "express";
import { AttendanceModel } from "../models/attendance.model.js";
import { EmployeeModel } from "../models/employee.model.js";
import { LeaveRequestModel } from "../models/leave-request.model.js";
import { recordAuditLog } from "../services/audit-log.service.js";
import { createNotification, notifyAdmins } from "../services/notification.service.js";
import { ApiError } from "../utils/api-error.js";
import { enumerateDateRange } from "../utils/date-time.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";

export async function listMyLeaves(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.employee) {
      throw ApiError.forbidden("No employee profile linked to your account");
    }
    const { page, limit, skip } = parsePagination(
      req.query as Record<string, unknown>,
      20,
      100
    );
    const filter: Record<string, unknown> = { employeeId: req.employee._id };
    if (typeof req.query.status === "string" && req.query.status) {
      filter.status = req.query.status;
    }

    const [items, total] = await Promise.all([
      LeaveRequestModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      LeaveRequestModel.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: items,
      meta: buildPaginationMeta(total, page, limit),
    });
  } catch (error) {
    next(error);
  }
}

export async function listAllLeaves(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { page, limit, skip } = parsePagination(
      req.query as Record<string, unknown>,
      20,
      100
    );
    const filter: Record<string, unknown> = {};
    if (typeof req.query.status === "string" && req.query.status) {
      filter.status = req.query.status;
    }
    if (typeof req.query.employeeId === "string" && req.query.employeeId) {
      filter.employeeId = req.query.employeeId;
    }

    const [items, total] = await Promise.all([
      LeaveRequestModel.find(filter)
        .populate("employeeId", "employeeCode fullName designation departmentId")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      LeaveRequestModel.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: items,
      meta: buildPaginationMeta(total, page, limit),
    });
  } catch (error) {
    next(error);
  }
}

export async function createLeaveRequest(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.employee) {
      throw ApiError.forbidden("No employee profile linked to your account");
    }

    const { leaveType, startDate, endDate, isHalfDay, reason } = req.body as {
      leaveType: "CASUAL" | "SICK" | "ANNUAL" | "UNPAID" | "OPTIONAL_HOLIDAY";
      startDate: string;
      endDate: string;
      isHalfDay: boolean;
      reason: string;
    };

    if (startDate > endDate) {
      throw ApiError.badRequest("End date must be on or after start date");
    }

    const days = enumerateDateRange(startDate, endDate);
    if (days.length === 0) {
      throw ApiError.badRequest("Invalid leave date range");
    }

    const totalDays = isHalfDay ? 0.5 : days.length;

    const overlapping = await LeaveRequestModel.exists({
      employeeId: req.employee._id,
      status: { $in: ["PENDING", "APPROVED"] },
      startDate: { $lte: endDate },
      endDate: { $gte: startDate },
    });
    if (overlapping) {
      throw ApiError.conflict("You already have a pending or approved leave in this range");
    }

    const created = await LeaveRequestModel.create({
      employeeId: req.employee._id,
      leaveType,
      startDate,
      endDate,
      totalDays,
      isHalfDay,
      reason,
    });

    await notifyAdmins({
      type: "LEAVE",
      title: "New Leave Request",
      message: `${req.employee.fullName} requested ${totalDays} day(s) of ${leaveType} leave (${startDate} to ${endDate}).`,
      link: "/admin/leaves",
    });

    res.status(201).json({ success: true, data: created });
  } catch (error) {
    next(error);
  }
}

export async function reviewLeaveRequest(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const leave = await LeaveRequestModel.findById(req.params.id);
    if (!leave) {
      throw ApiError.notFound("Leave request not found");
    }

    if (leave.status !== "PENDING") {
      throw ApiError.badRequest("Only pending leave requests can be reviewed");
    }

    const { decision, reviewNote } = req.body as {
      decision: "APPROVED" | "REJECTED";
      reviewNote?: string;
    };

    leave.status = decision;
    leave.reviewedBy = req.user!.id;
    leave.reviewedAt = new Date();
    leave.reviewNote = reviewNote;
    await leave.save();

    if (decision === "APPROVED") {
      const days = enumerateDateRange(leave.startDate, leave.endDate);
      for (const d of days) {
        await AttendanceModel.findOneAndUpdate(
          { employeeId: leave.employeeId, date: d },
          {
            $setOnInsert: {
              employeeId: leave.employeeId,
              date: d,
            },
            $set: {
              status: "ON_LEAVE",
              markedBy: "SYSTEM",
              notes: `Approved ${leave.leaveType} leave`,
            },
          },
          { upsert: true }
        );
      }
    }

    const employee = await EmployeeModel.findById(leave.employeeId);

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: `LEAVE_${decision}`,
      resourceType: "leaveRequests",
      resourceId: leave._id.toString(),
      targetEmployeeId: leave.employeeId,
      newValue: { status: decision, reviewNote },
      ipAddress: req.ip,
    });

    if (employee?.userId) {
      await createNotification({
        recipientUserId: employee.userId,
        type: "LEAVE",
        title: `Leave Request ${decision}`,
        message: `Your leave request (${leave.startDate} to ${leave.endDate}) was ${decision.toLowerCase()}.`,
        link: "/portal/leaves",
      });
    }

    res.json({ success: true, data: leave });
  } catch (error) {
    next(error);
  }
}

export async function cancelMyLeaveRequest(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.employee) {
      throw ApiError.forbidden("No employee profile linked to your account");
    }

    const leave = await LeaveRequestModel.findById(req.params.id);
    if (!leave) {
      throw ApiError.notFound("Leave request not found");
    }

    if (leave.employeeId.toString() !== req.employee._id.toString()) {
      throw ApiError.forbidden("You may only cancel your own leave requests");
    }

    if (leave.status !== "PENDING") {
      throw ApiError.badRequest("Only pending leave requests can be cancelled");
    }

    leave.status = "CANCELLED";
    await leave.save();
    res.json({ success: true, data: leave });
  } catch (error) {
    next(error);
  }
}
