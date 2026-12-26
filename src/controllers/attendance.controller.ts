import type { NextFunction, Request, Response } from "express";
import { AttendanceModel } from "../models/attendance.model.js";
import {
  listAttendanceRecords,
  performCheckIn,
  performCheckOut,
  requestAttendanceCorrection,
  reviewAttendanceCorrection,
  upsertManualAttendance,
} from "../services/attendance.service.js";
import { getOrCreateCompanySettings } from "../services/settings.service.js";
import { ApiError } from "../utils/api-error.js";
import { formatDateInTimeZone } from "../utils/date-time.js";

export async function getTodayMyAttendance(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.employee) {
      throw ApiError.forbidden("No employee profile linked to your account");
    }
    const settings = await getOrCreateCompanySettings();
    const today = formatDateInTimeZone(new Date(), settings.timezone);
    const record = await AttendanceModel.findOne({
      employeeId: req.employee._id,
      date: today,
    }).lean();

    res.json({ success: true, data: { date: today, record } });
  } catch (error) {
    next(error);
  }
}

export async function checkIn(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.employee) {
      throw ApiError.forbidden("No employee profile linked to your account");
    }
    const record = await performCheckIn(req.employee, req.body);
    res.status(201).json({ success: true, data: record });
  } catch (error) {
    next(error);
  }
}

export async function checkOut(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.employee) {
      throw ApiError.forbidden("No employee profile linked to your account");
    }
    const record = await performCheckOut(req.employee, req.body);
    res.json({ success: true, data: record });
  } catch (error) {
    next(error);
  }
}

export async function listMyAttendance(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.employee) {
      throw ApiError.forbidden("No employee profile linked to your account");
    }
    const result = await listAttendanceRecords(
      req.query as Record<string, unknown>,
      req.employee._id
    );
    res.json({ success: true, data: result.items, meta: result.meta });
  } catch (error) {
    next(error);
  }
}

export async function listAllAttendance(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = await listAttendanceRecords(
      req.query as Record<string, unknown>
    );
    res.json({ success: true, data: result.items, meta: result.meta });
  } catch (error) {
    next(error);
  }
}

export async function requestCorrection(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.employee) {
      throw ApiError.forbidden("No employee profile linked to your account");
    }
    const updated = await requestAttendanceCorrection(
      req.params.id!,
      req.employee,
      req.body
    );
    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}

export async function reviewCorrection(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const updated = await reviewAttendanceCorrection(req.params.id!, req.body, {
      userId: req.user!.id,
      role: req.user!.role,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}

export async function manualAttendance(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const record = await upsertManualAttendance(req.body, {
      userId: req.user!.id,
      role: req.user!.role,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: record });
  } catch (error) {
    next(error);
  }
}

export async function getAttendanceReport(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { startDate, endDate, departmentId } = req.query as {
      startDate?: string;
      endDate?: string;
      departmentId?: string;
    };

    const matchStage: Record<string, unknown> = {};
    if (startDate && endDate) {
      matchStage.date = { $gte: startDate, $lte: endDate };
    }

    const pipeline: any[] = [
      { $match: matchStage },
      {
        $lookup: {
          from: "employees",
          localField: "employeeId",
          foreignField: "_id",
          as: "employee",
        },
      },
      { $unwind: "$employee" },
    ];

    if (departmentId) {
      pipeline.push({
        $match: {
          "employee.departmentId": new (await import("mongoose")).default.Types.ObjectId(
            departmentId
          ),
        },
      });
    }

    pipeline.push(
      {
        $group: {
          _id: "$employeeId",
          employeeCode: { $first: "$employee.employeeCode" },
          fullName: { $first: "$employee.fullName" },
          presentDays: {
            $sum: { $cond: [{ $eq: ["$status", "PRESENT"] }, 1, 0] },
          },
          halfDays: {
            $sum: { $cond: [{ $eq: ["$status", "HALF_DAY"] }, 1, 0] },
          },
          absentDays: {
            $sum: { $cond: [{ $eq: ["$status", "ABSENT"] }, 1, 0] },
          },
          leaveDays: {
            $sum: { $cond: [{ $eq: ["$status", "ON_LEAVE"] }, 1, 0] },
          },
          lateCount: { $sum: { $cond: ["$isLate", 1, 0] } },
          totalWorkingMinutes: { $sum: "$totalWorkingMinutes" },
          totalOvertimeMinutes: { $sum: "$overtimeMinutes" },
        },
      },
      { $sort: { employeeCode: 1 } }
    );

    const summary = await AttendanceModel.aggregate(pipeline);
    res.json({ success: true, data: summary });
  } catch (error) {
    next(error);
  }
}
