import type { Types } from "mongoose";
import {
  AttendanceModel,
  type AttendanceStatus,
  type IAttendance,
} from "../models/attendance.model.js";
import { EmployeeModel, type IEmployee } from "../models/employee.model.js";
import { OvertimeModel } from "../models/overtime.model.js";
import { SalaryStructureModel } from "../models/salary-structure.model.js";
import type { UserRole } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";
import {
  formatDateInTimeZone,
  getDayOfWeekFromDateString,
  getMinutesOfDayInTimeZone,
  parseHHMMToMinutes,
} from "../utils/date-time.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";
import { recordAuditLog } from "./audit-log.service.js";
import { createNotification, notifyAdmins } from "./notification.service.js";
import { getOrCreateCompanySettings } from "./settings.service.js";

export interface GeoPointInput {
  lat: number;
  lng: number;
  accuracy?: number;
  address?: string;
}

export async function syncOvertimeFromAttendance(
  attendance: IAttendance,
  employee: IEmployee
): Promise<void> {
  const settings = await getOrCreateCompanySettings();

  if (!settings.overtimePolicy.enabled || attendance.overtimeMinutes <= 0) {
    await OvertimeModel.deleteOne({
      attendanceId: attendance._id,
      status: "PENDING",
    });
    return;
  }

  const salary = await SalaryStructureModel.findOne({
    employeeId: employee._id,
    isActive: true,
  }).lean();

  const divisor = Math.max(1, settings.payrollPolicy.fixedDivisor || 30);
  const workingHours = Math.max(1, employee.shift.workingHoursPerDay || 8);
  const hourlyBase =
    salary?.overtimeRatePerHour ??
    (salary ? salary.basicMonthlySalary / divisor / workingHours : 0);

  const multiplier = settings.overtimePolicy.defaultMultiplier || 1.5;
  const autoApproved = !settings.overtimePolicy.requireAdminApproval;
  const approvedMinutes = autoApproved ? attendance.overtimeMinutes : 0;
  const amount = Number(
    ((approvedMinutes / 60) * hourlyBase * multiplier).toFixed(2)
  );

  await OvertimeModel.findOneAndUpdate(
    { attendanceId: attendance._id },
    {
      $setOnInsert: {
        employeeId: employee._id,
        attendanceId: attendance._id,
        date: attendance.date,
      },
      $set: {
        calculatedMinutes: attendance.overtimeMinutes,
        hourlyRateSnapshot: Number(hourlyBase.toFixed(2)),
        rateMultiplier: multiplier,
        status: autoApproved ? "APPROVED" : "PENDING",
        approvedMinutes,
        amount,
      },
    },
    { upsert: true, new: true }
  );
}

export const SATURDAY_MIN_WORK_MINUTES = 6 * 60;
export const SATURDAY_MAX_STANDARD_MINUTES = 7 * 60;

function isSaturdayInTimeZone(date: Date, timeZone: string): boolean {
  const dateStr = formatDateInTimeZone(date, timeZone);
  return getDayOfWeekFromDateString(dateStr) === 6;
}

export function computeAttendanceMetrics(params: {
  checkInTime: Date;
  checkOutTime?: Date;
  employee: IEmployee;
  timeZone: string;
  gracePeriodMinutes: number;
  halfDayThresholdMinutes: number;
  overtimeEnabled: boolean;
  minOvertimeMinutes: number;
}) {
  const {
    checkInTime,
    checkOutTime,
    employee,
    timeZone,
    gracePeriodMinutes,
    halfDayThresholdMinutes,
    overtimeEnabled,
    minOvertimeMinutes,
  } = params;

  const isSaturday = isSaturdayInTimeZone(checkInTime, timeZone);
  const shiftStart = parseHHMMToMinutes(employee.shift.startTime);
  const shiftEnd = parseHHMMToMinutes(employee.shift.endTime);
  const checkInMinutes = getMinutesOfDayInTimeZone(checkInTime, timeZone);

  const rawLate = Math.max(0, checkInMinutes - shiftStart);
  let isLate = rawLate > gracePeriodMinutes;
  let lateMinutes = isLate ? rawLate : 0;

  if (!checkOutTime) {
    return {
      totalWorkingMinutes: 0,
      lateMinutes,
      isLate,
      earlyDepartureMinutes: 0,
      overtimeMinutes: 0,
      status: "PRESENT" as AttendanceStatus,
    };
  }

  const totalWorkingMinutes = Math.max(
    0,
    Math.floor((checkOutTime.getTime() - checkInTime.getTime()) / 60000)
  );

  const checkOutMinutes = getMinutesOfDayInTimeZone(checkOutTime, timeZone);

  if (isSaturday) {
    // Saturday duty is 6-7 hours; working less than 6 hours is marked late.
    const shortfallMinutes = Math.max(
      0,
      SATURDAY_MIN_WORK_MINUTES - totalWorkingMinutes
    );
    if (shortfallMinutes > 0) {
      isLate = true;
      lateMinutes = Math.max(lateMinutes, shortfallMinutes);
    }
  }

  const expectedShiftEnd = isSaturday
    ? Math.min(shiftEnd, shiftStart + SATURDAY_MIN_WORK_MINUTES)
    : shiftEnd;
  const earlyDepartureMinutes = Math.max(0, expectedShiftEnd - checkOutMinutes);

  const standardMinutes = isSaturday
    ? SATURDAY_MAX_STANDARD_MINUTES
    : Math.round((employee.shift.workingHoursPerDay || 8) * 60);
  const rawOvertime = Math.max(0, totalWorkingMinutes - standardMinutes);
  const overtimeMinutes =
    overtimeEnabled && rawOvertime >= minOvertimeMinutes ? rawOvertime : 0;

  const status: AttendanceStatus =
    totalWorkingMinutes < halfDayThresholdMinutes ? "HALF_DAY" : "PRESENT";

  return {
    totalWorkingMinutes,
    lateMinutes,
    isLate,
    earlyDepartureMinutes,
    overtimeMinutes,
    status,
  };
}

export async function performCheckIn(
  employee: IEmployee,
  input: { location?: GeoPointInput; notes?: string },
  now: Date = new Date()
) {
  const settings = await getOrCreateCompanySettings();
  const dateStr = formatDateInTimeZone(now, settings.timezone);

  const existing = await AttendanceModel.findOne({
    employeeId: employee._id,
    date: dateStr,
  });

  if (existing && existing.checkInTime) {
    throw ApiError.conflict(`Already checked in today (${dateStr})`);
  }

  const metrics = computeAttendanceMetrics({
    checkInTime: now,
    employee,
    timeZone: settings.timezone,
    gracePeriodMinutes: settings.attendancePolicy.gracePeriodMinutes,
    halfDayThresholdMinutes: settings.attendancePolicy.halfDayThresholdMinutes,
    overtimeEnabled: settings.overtimePolicy.enabled,
    minOvertimeMinutes: settings.overtimePolicy.minOvertimeMinutes,
  });

  const canStoreLocation =
    Boolean(input.location) &&
    settings.attendancePolicy.enableLocationCapture &&
    employee.locationConsent?.granted === true;

  const checkInLocation =
    canStoreLocation && input.location
      ? { ...input.location, consentVerified: true }
      : undefined;

  const record = await AttendanceModel.findOneAndUpdate(
    { employeeId: employee._id, date: dateStr },
    {
      $set: {
        checkInTime: now,
        checkInLocation,
        lateMinutes: metrics.lateMinutes,
        isLate: metrics.isLate,
        status: "PRESENT",
        markedBy: "SELF",
        notes: input.notes,
      },
    },
    { upsert: true, new: true }
  );

  return record;
}

export async function performCheckOut(
  employee: IEmployee,
  input: { location?: GeoPointInput; notes?: string },
  now: Date = new Date()
) {
  const settings = await getOrCreateCompanySettings();
  const dateStr = formatDateInTimeZone(now, settings.timezone);

  const record = await AttendanceModel.findOne({
    employeeId: employee._id,
    date: dateStr,
  });

  if (!record || !record.checkInTime) {
    throw ApiError.badRequest("You must check in before checking out");
  }

  if (record.checkOutTime) {
    throw ApiError.conflict(`Already checked out today (${dateStr})`);
  }

  if (now.getTime() < record.checkInTime.getTime()) {
    throw ApiError.badRequest("Check-out time cannot be earlier than check-in time");
  }

  const metrics = computeAttendanceMetrics({
    checkInTime: record.checkInTime,
    checkOutTime: now,
    employee,
    timeZone: settings.timezone,
    gracePeriodMinutes: settings.attendancePolicy.gracePeriodMinutes,
    halfDayThresholdMinutes: settings.attendancePolicy.halfDayThresholdMinutes,
    overtimeEnabled: settings.overtimePolicy.enabled,
    minOvertimeMinutes: settings.overtimePolicy.minOvertimeMinutes,
  });

  const canStoreLocation =
    Boolean(input.location) &&
    settings.attendancePolicy.enableLocationCapture &&
    employee.locationConsent?.granted === true;

  record.checkOutTime = now;
  if (canStoreLocation && input.location) {
    record.checkOutLocation = { ...input.location, consentVerified: true };
  }
  record.totalWorkingMinutes = metrics.totalWorkingMinutes;
  record.lateMinutes = metrics.lateMinutes;
  record.isLate = metrics.isLate;
  record.earlyDepartureMinutes = metrics.earlyDepartureMinutes;
  record.overtimeMinutes = metrics.overtimeMinutes;
  record.status = metrics.status;
  if (input.notes) record.notes = input.notes;

  await record.save();
  await syncOvertimeFromAttendance(record, employee);

  return record;
}

export async function requestAttendanceCorrection(
  attendanceId: string,
  employee: IEmployee,
  payload: {
    requestedCheckIn?: Date;
    requestedCheckOut?: Date;
    reason: string;
  }
) {
  const record = await AttendanceModel.findById(attendanceId);
  if (!record) {
    throw ApiError.notFound("Attendance record not found");
  }

  if (record.employeeId.toString() !== employee._id.toString()) {
    throw ApiError.forbidden("You may only request corrections for your own attendance");
  }

  if (!payload.requestedCheckIn && !payload.requestedCheckOut) {
    throw ApiError.badRequest(
      "Provide at least requestedCheckIn or requestedCheckOut"
    );
  }

  record.correction = {
    status: "PENDING",
    requestedCheckIn: payload.requestedCheckIn,
    requestedCheckOut: payload.requestedCheckOut,
    reason: payload.reason,
    requestedAt: new Date(),
  };

  await record.save();

  await notifyAdmins({
    type: "ATTENDANCE",
    title: "Attendance Correction Requested",
    message: `${employee.fullName} (${employee.employeeCode}) requested an attendance correction for ${record.date}.`,
    link: "/admin/attendance",
  });

  return record;
}

export async function reviewAttendanceCorrection(
  attendanceId: string,
  payload: { decision: "APPROVED" | "REJECTED"; reviewNote?: string },
  actor: { userId: string; role: UserRole; ipAddress?: string }
) {
  const record = await AttendanceModel.findById(attendanceId);
  if (!record) {
    throw ApiError.notFound("Attendance record not found");
  }

  if (record.correction?.status !== "PENDING") {
    throw ApiError.badRequest("No pending correction request on this attendance record");
  }

  const employee = await EmployeeModel.findById(record.employeeId);
  if (!employee) {
    throw ApiError.notFound("Employee not found");
  }

  const previousState = {
    checkInTime: record.checkInTime,
    checkOutTime: record.checkOutTime,
    status: record.status,
  };

  if (payload.decision === "APPROVED") {
    const settings = await getOrCreateCompanySettings();
    const newCheckIn = record.correction.requestedCheckIn ?? record.checkInTime;
    const newCheckOut = record.correction.requestedCheckOut ?? record.checkOutTime;

    if (!newCheckIn) {
      throw ApiError.badRequest("Cannot approve correction without a valid check-in time");
    }

    const metrics = computeAttendanceMetrics({
      checkInTime: newCheckIn,
      checkOutTime: newCheckOut,
      employee,
      timeZone: settings.timezone,
      gracePeriodMinutes: settings.attendancePolicy.gracePeriodMinutes,
      halfDayThresholdMinutes: settings.attendancePolicy.halfDayThresholdMinutes,
      overtimeEnabled: settings.overtimePolicy.enabled,
      minOvertimeMinutes: settings.overtimePolicy.minOvertimeMinutes,
    });

    record.checkInTime = newCheckIn;
    record.checkOutTime = newCheckOut;
    record.totalWorkingMinutes = metrics.totalWorkingMinutes;
    record.lateMinutes = metrics.lateMinutes;
    record.isLate = metrics.isLate;
    record.earlyDepartureMinutes = metrics.earlyDepartureMinutes;
    record.overtimeMinutes = metrics.overtimeMinutes;
    record.status = metrics.status;
  }

  record.correction.status = payload.decision;
  record.correction.reviewedBy = actor.userId;
  record.correction.reviewedAt = new Date();
  record.correction.reviewNote = payload.reviewNote;

  await record.save();

  if (payload.decision === "APPROVED") {
    await syncOvertimeFromAttendance(record, employee);
  }

  await recordAuditLog({
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: `ATTENDANCE_CORRECTION_${payload.decision}`,
    resourceType: "attendance",
    resourceId: record._id.toString(),
    targetEmployeeId: employee._id,
    previousValue: previousState,
    newValue: {
      checkInTime: record.checkInTime,
      checkOutTime: record.checkOutTime,
      status: record.status,
      reviewNote: payload.reviewNote,
    },
    ipAddress: actor.ipAddress,
  });

  if (employee.userId) {
    await createNotification({
      recipientUserId: employee.userId,
      type: "ATTENDANCE",
      title: `Attendance Correction ${payload.decision}`,
      message: `Your correction request for ${record.date} was ${payload.decision.toLowerCase()}.`,
      link: "/portal/attendance",
    });
  }

  return record;
}

export async function upsertManualAttendance(
  payload: {
    employeeId: string;
    date: string;
    checkInTime?: Date;
    checkOutTime?: Date;
    status: AttendanceStatus;
    notes?: string;
  },
  actor: { userId: string; role: UserRole; ipAddress?: string }
) {
  const employee = await EmployeeModel.findById(payload.employeeId);
  if (!employee) {
    throw ApiError.notFound("Employee not found");
  }

  const settings = await getOrCreateCompanySettings();
  let metrics = {
    totalWorkingMinutes: 0,
    lateMinutes: 0,
    isLate: false,
    earlyDepartureMinutes: 0,
    overtimeMinutes: 0,
    status: payload.status,
  };

  if (payload.checkInTime) {
    const computed = computeAttendanceMetrics({
      checkInTime: payload.checkInTime,
      checkOutTime: payload.checkOutTime,
      employee,
      timeZone: settings.timezone,
      gracePeriodMinutes: settings.attendancePolicy.gracePeriodMinutes,
      halfDayThresholdMinutes: settings.attendancePolicy.halfDayThresholdMinutes,
      overtimeEnabled: settings.overtimePolicy.enabled,
      minOvertimeMinutes: settings.overtimePolicy.minOvertimeMinutes,
    });
    metrics = { ...computed, status: payload.status };
  }

  const record = await AttendanceModel.findOneAndUpdate(
    { employeeId: employee._id, date: payload.date },
    {
      $set: {
        checkInTime: payload.checkInTime,
        checkOutTime: payload.checkOutTime,
        totalWorkingMinutes: metrics.totalWorkingMinutes,
        lateMinutes: metrics.lateMinutes,
        isLate: metrics.isLate,
        earlyDepartureMinutes: metrics.earlyDepartureMinutes,
        overtimeMinutes: metrics.overtimeMinutes,
        status: payload.status,
        markedBy: "ADMIN",
        notes: payload.notes,
      },
    },
    { upsert: true, new: true }
  );

  await syncOvertimeFromAttendance(record, employee);

  await recordAuditLog({
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "ATTENDANCE_MANUAL_UPDATE",
    resourceType: "attendance",
    resourceId: record._id.toString(),
    targetEmployeeId: employee._id,
    newValue: {
      date: payload.date,
      status: payload.status,
      checkInTime: payload.checkInTime,
      checkOutTime: payload.checkOutTime,
    },
    ipAddress: actor.ipAddress,
  });

  return record;
}

export async function listAttendanceRecords(
  query: Record<string, unknown>,
  scopedEmployeeId?: Types.ObjectId | string
) {
  const { page, limit, skip } = parsePagination(query, 31, 100);
  const filter: Record<string, unknown> = {};

  if (scopedEmployeeId) {
    filter.employeeId = scopedEmployeeId;
  } else if (typeof query.employeeId === "string" && query.employeeId.trim()) {
    filter.employeeId = query.employeeId.trim();
  }

  if (typeof query.status === "string" && query.status.trim()) {
    filter.status = query.status.trim();
  }

  if (typeof query.correctionStatus === "string" && query.correctionStatus.trim()) {
    filter["correction.status"] = query.correctionStatus.trim();
  }

  if (typeof query.startDate === "string" && typeof query.endDate === "string") {
    filter.date = { $gte: query.startDate, $lte: query.endDate };
  } else if (typeof query.date === "string" && query.date.trim()) {
    filter.date = query.date.trim();
  } else if (query.month && query.year) {
    const month = String(Number(query.month)).padStart(2, "0");
    const year = Number(query.year);
    filter.date = { $regex: `^${year}-${month}-` };
  }

  const [items, total] = await Promise.all([
    AttendanceModel.find(filter)
      .populate("employeeId", "employeeCode fullName profilePhoto designation departmentId")
      .sort({ date: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AttendanceModel.countDocuments(filter),
  ]);

  return {
    items,
    meta: buildPaginationMeta(total, page, limit),
  };
}
