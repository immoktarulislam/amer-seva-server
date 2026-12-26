import { AttendanceModel } from "../models/attendance.model.js";
import { EmployeeModel, type IEmployee } from "../models/employee.model.js";
import { HolidayModel } from "../models/holiday.model.js";
import { LeaveRequestModel } from "../models/leave-request.model.js";
import { OvertimeModel } from "../models/overtime.model.js";
import {
  PayrollModel,
  type IPayroll,
  type PayrollMethod,
} from "../models/payroll.model.js";
import {
  SalaryStructureModel,
  type ISalaryComponent,
} from "../models/salary-structure.model.js";
import type { UserRole } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";
import {
  enumerateDateRange,
  formatDateInTimeZone,
  getDayOfWeekFromDateString,
  getDaysInMonth,
  getMonthDateStrings,
} from "../utils/date-time.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";
import { recordAuditLog } from "./audit-log.service.js";
import { createNotification } from "./notification.service.js";
import { getOrCreateCompanySettings } from "./settings.service.js";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function sumComponents(items: ISalaryComponent[]): number {
  return round2(items.reduce((acc, item) => acc + item.amount, 0));
}

export interface GeneratePayrollInput {
  month: number;
  year: number;
  employeeIds?: string[];
  calculationMethod?: PayrollMethod;
  bonusesByEmployee?: Record<string, ISalaryComponent[]>;
  otherDeductionsByEmployee?: Record<string, ISalaryComponent[]>;
  notes?: string;
}

export async function calculateEmployeePayrollData(params: {
  employee: IEmployee;
  month: number;
  year: number;
  method?: PayrollMethod;
  bonuses?: ISalaryComponent[];
  otherDeductions?: ISalaryComponent[];
}) {
  const { employee, month, year, bonuses = [], otherDeductions = [] } = params;
  const settings = await getOrCreateCompanySettings();
  const method = params.method ?? settings.payrollPolicy.defaultMethod;

  const salaryStructure = await SalaryStructureModel.findOne({
    employeeId: employee._id,
    isActive: true,
  })
    .sort({ createdAt: -1 })
    .lean();

  if (!salaryStructure) {
    throw ApiError.badRequest(
      `No active salary structure found for ${employee.employeeCode} (${employee.fullName})`
    );
  }

  const mm = String(month).padStart(2, "0");
  const monthPrefix = `^${year}-${mm}-`;
  const monthDates = getMonthDateStrings(year, month);
  const firstDay = monthDates[0]!;
  const lastDay = monthDates[monthDates.length - 1]!;
  const totalCalendarDays = getDaysInMonth(year, month);
  const joiningDateStr = formatDateInTimeZone(
    new Date(employee.joiningDate),
    settings.timezone
  );

  const [attendanceDocs, approvedOvertimeDocs, holidayDocs, approvedLeaves] =
    await Promise.all([
      AttendanceModel.find({
        employeeId: employee._id,
        date: { $regex: monthPrefix },
      }).lean(),
      OvertimeModel.find({
        employeeId: employee._id,
        status: "APPROVED",
        date: { $regex: monthPrefix },
      }).lean(),
      HolidayModel.find({ date: { $regex: monthPrefix } }).lean(),
      LeaveRequestModel.find({
        employeeId: employee._id,
        status: "APPROVED",
        startDate: { $lte: lastDay },
        endDate: { $gte: firstDay },
      }).lean(),
    ]);

  const attendanceMap = new Map(attendanceDocs.map((a) => [a.date, a]));
  const holidayMap = new Map(holidayDocs.map((h) => [h.date, h]));
  const leaveDayMap = new Map<string, { leaveType: string; isHalfDay: boolean }>();

  for (const leave of approvedLeaves) {
    const days = enumerateDateRange(
      leave.startDate < firstDay ? firstDay : leave.startDate,
      leave.endDate > lastDay ? lastDay : leave.endDate
    );
    for (const d of days) {
      leaveDayMap.set(d, {
        leaveType: leave.leaveType,
        isHalfDay: leave.isHalfDay,
      });
    }
  }

  let workingDays = 0;
  let presentDays = 0;
  let halfDays = 0;
  let absentDays = 0;
  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  let holidayDays = 0;
  let weeklyOffDays = 0;
  let lateCount = 0;
  let totalLateMinutes = 0;

  for (const dateStr of monthDates) {
    if (dateStr < joiningDateStr) {
      continue;
    }

    const dayOfWeek = getDayOfWeekFromDateString(dateStr);
    const isWeeklyOff = employee.weeklyOffDays.includes(dayOfWeek);
    const holiday = holidayMap.get(dateStr);
    const att = attendanceMap.get(dateStr);
    const leave = leaveDayMap.get(dateStr);

    if (att) {
      if (att.isLate) {
        lateCount += 1;
        totalLateMinutes += att.lateMinutes;
      }

      if (att.status === "PRESENT") {
        presentDays += 1;
        if (!isWeeklyOff && !holiday) workingDays += 1;
        continue;
      }
      if (att.status === "HALF_DAY") {
        halfDays += 1;
        if (!isWeeklyOff && !holiday) workingDays += 1;
        continue;
      }
      if (att.status === "ON_LEAVE") {
        if (leave?.leaveType === "UNPAID") {
          unpaidLeaveDays += 1;
        } else {
          paidLeaveDays += 1;
        }
        if (!isWeeklyOff && !holiday) workingDays += 1;
        continue;
      }
      if (att.status === "ABSENT") {
        absentDays += 1;
        if (!isWeeklyOff && !holiday) workingDays += 1;
        continue;
      }
    }

    if (isWeeklyOff) {
      weeklyOffDays += 1;
      continue;
    }

    if (holiday) {
      if (holiday.isPaid) {
        holidayDays += 1;
      } else {
        unpaidLeaveDays += 1;
      }
      continue;
    }

    workingDays += 1;

    if (leave) {
      if (leave.leaveType === "UNPAID") {
        unpaidLeaveDays += leave.isHalfDay ? 0.5 : 1;
      } else {
        paidLeaveDays += leave.isHalfDay ? 0.5 : 1;
      }
      continue;
    }

    absentDays += 1;
  }

  let salaryDivisor = settings.payrollPolicy.fixedDivisor || 30;
  if (settings.payrollPolicy.salaryDivisorMode === "CALENDAR_DAYS") {
    salaryDivisor = totalCalendarDays;
  } else if (settings.payrollPolicy.salaryDivisorMode === "WORKING_DAYS") {
    salaryDivisor = Math.max(1, workingDays);
  }

  const dailyRate = round2(salaryStructure.basicMonthlySalary / salaryDivisor);

  const payableDays =
    settings.payrollPolicy.salaryDivisorMode === "WORKING_DAYS"
      ? round2(presentDays + halfDays * 0.5 + paidLeaveDays)
      : round2(
          Math.min(
            salaryDivisor,
            presentDays + halfDays * 0.5 + paidLeaveDays + holidayDays + weeklyOffDays
          )
        );

  const overtimeMinutes = approvedOvertimeDocs.reduce(
    (acc, ot) => acc + ot.approvedMinutes,
    0
  );
  const overtimeHours = round2(overtimeMinutes / 60);
  const overtimePay = round2(
    approvedOvertimeDocs.reduce((acc, ot) => acc + ot.amount, 0)
  );

  const allowancesTotal = sumComponents(salaryStructure.allowances);
  const bonusesTotal = sumComponents(bonuses);
  const fixedDeductionsTotal = sumComponents(salaryStructure.fixedDeductions);
  const otherDeductionsTotal = sumComponents(otherDeductions);

  let attendanceSalary = 0;
  let lateDeductions = 0;
  let absenceDeductions = 0;

  if (method === "PRESENT_DAY") {
    attendanceSalary = round2(dailyRate * payableDays);
  } else {
    // Method 2: LATE_DEDUCTION
    attendanceSalary = round2(salaryStructure.basicMonthlySalary);

    const { lateDeductionMode, latePenaltyAmount, lateCountForHalfDay, deductForAbsence } =
      settings.payrollPolicy;

    if (lateDeductionMode === "FIXED_PER_LATE") {
      lateDeductions = round2(lateCount * latePenaltyAmount);
    } else if (lateDeductionMode === "PER_MINUTE") {
      lateDeductions = round2(totalLateMinutes * latePenaltyAmount);
    } else if (lateDeductionMode === "LATE_THRESHOLD_HALF_DAY") {
      const halfDayPenalties = Math.floor(
        lateCount / Math.max(1, lateCountForHalfDay)
      );
      lateDeductions = round2(halfDayPenalties * (dailyRate * 0.5));
    }

    if (deductForAbsence) {
      absenceDeductions = round2(
        (absentDays + unpaidLeaveDays) * dailyRate + halfDays * (dailyRate * 0.5)
      );
    }
  }

  const grossEarnings = round2(
    attendanceSalary + overtimePay + allowancesTotal + bonusesTotal
  );
  const totalDeductions = round2(
    lateDeductions + absenceDeductions + fixedDeductionsTotal + otherDeductionsTotal
  );
  const netSalary = Math.max(0, round2(grossEarnings - totalDeductions));

  return {
    calculationMethod: method,
    salarySnapshot: {
      basicMonthlySalary: salaryStructure.basicMonthlySalary,
      salaryDivisor,
      dailyRate,
      allowancesBreakdown: salaryStructure.allowances,
      fixedDeductionsBreakdown: salaryStructure.fixedDeductions,
    },
    attendanceSummary: {
      totalCalendarDays,
      workingDays,
      presentDays,
      halfDays,
      absentDays,
      paidLeaveDays,
      unpaidLeaveDays,
      holidayDays,
      weeklyOffDays,
      payableDays,
      lateCount,
      totalLateMinutes,
    },
    earnings: {
      attendanceSalary,
      overtimeHours,
      overtimePay,
      allowancesTotal,
      bonusesTotal,
      grossEarnings,
    },
    deductions: {
      lateDeductions,
      absenceDeductions,
      fixedDeductions: fixedDeductionsTotal,
      otherDeductionsTotal,
      totalDeductions,
    },
    bonuses,
    otherDeductions,
    netSalary,
  };
}

export async function generateMonthlyPayroll(
  input: GeneratePayrollInput,
  actor: { userId: string; role: UserRole; ipAddress?: string }
): Promise<IPayroll[]> {
  const employeeFilter: Record<string, unknown> = {
    employmentStatus: { $in: ["ACTIVE", "PROBATION", "ON_LEAVE"] },
  };
  if (input.employeeIds && input.employeeIds.length > 0) {
    employeeFilter._id = { $in: input.employeeIds };
  }

  const employees = await EmployeeModel.find(employeeFilter);
  if (employees.length === 0) {
    throw ApiError.badRequest("No eligible employees found for payroll generation");
  }

  const results: IPayroll[] = [];

  for (const employee of employees) {
    const empId = employee._id.toString();
    const existing = await PayrollModel.findOne({
      employeeId: employee._id,
      year: input.year,
      month: input.month,
    });

    if (existing && existing.paymentStatus === "PAID") {
      results.push(existing);
      continue;
    }

    const computed = await calculateEmployeePayrollData({
      employee,
      month: input.month,
      year: input.year,
      method: input.calculationMethod,
      bonuses: input.bonusesByEmployee?.[empId] ?? existing?.bonuses ?? [],
      otherDeductions:
        input.otherDeductionsByEmployee?.[empId] ??
        existing?.otherDeductions ??
        [],
    });

    const payrollDoc = await PayrollModel.findOneAndUpdate(
      { employeeId: employee._id, year: input.year, month: input.month },
      {
        $set: {
          ...computed,
          approvalStatus: "DRAFT",
          paymentStatus: "PENDING",
          generatedBy: actor.userId,
          notes: input.notes ?? existing?.notes,
        },
      },
      { upsert: true, new: true }
    );

    await recordAuditLog({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: "PAYROLL_GENERATED",
      resourceType: "payroll",
      resourceId: payrollDoc._id.toString(),
      targetEmployeeId: employee._id,
      newValue: {
        month: input.month,
        year: input.year,
        calculationMethod: computed.calculationMethod,
        netSalary: computed.netSalary,
      },
      ipAddress: actor.ipAddress,
    });

    results.push(payrollDoc);
  }

  return results;
}

export async function updatePayrollAdjustments(
  payrollId: string,
  payload: {
    bonuses?: ISalaryComponent[];
    otherDeductions?: ISalaryComponent[];
    notes?: string;
  },
  actor: { userId: string; role: UserRole; ipAddress?: string }
) {
  const payroll = await PayrollModel.findById(payrollId);
  if (!payroll) {
    throw ApiError.notFound("Payroll record not found");
  }

  if (payroll.paymentStatus === "PAID") {
    throw ApiError.conflict("Cannot modify a payroll record that is already paid");
  }

  const previous = {
    bonuses: payroll.bonuses,
    otherDeductions: payroll.otherDeductions,
    netSalary: payroll.netSalary,
  };

  if (payload.bonuses !== undefined) payroll.bonuses = payload.bonuses;
  if (payload.otherDeductions !== undefined) {
    payroll.otherDeductions = payload.otherDeductions;
  }
  if (payload.notes !== undefined) payroll.notes = payload.notes;

  const bonusesTotal = sumComponents(payroll.bonuses);
  const otherDeductionsTotal = sumComponents(payroll.otherDeductions);

  payroll.earnings.bonusesTotal = bonusesTotal;
  payroll.earnings.grossEarnings = round2(
    payroll.earnings.attendanceSalary +
      payroll.earnings.overtimePay +
      payroll.earnings.allowancesTotal +
      bonusesTotal
  );

  payroll.deductions.otherDeductionsTotal = otherDeductionsTotal;
  payroll.deductions.totalDeductions = round2(
    payroll.deductions.lateDeductions +
      payroll.deductions.absenceDeductions +
      payroll.deductions.fixedDeductions +
      otherDeductionsTotal
  );

  payroll.netSalary = Math.max(
    0,
    round2(payroll.earnings.grossEarnings - payroll.deductions.totalDeductions)
  );
  payroll.approvalStatus = "DRAFT";

  await payroll.save();

  await recordAuditLog({
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "PAYROLL_ADJUSTED",
    resourceType: "payroll",
    resourceId: payroll._id.toString(),
    targetEmployeeId: payroll.employeeId,
    previousValue: previous,
    newValue: {
      bonuses: payroll.bonuses,
      otherDeductions: payroll.otherDeductions,
      netSalary: payroll.netSalary,
    },
    ipAddress: actor.ipAddress,
  });

  return payroll;
}

export async function approvePayrollRecord(
  payrollId: string,
  actor: { userId: string; role: UserRole; ipAddress?: string }
) {
  const payroll = await PayrollModel.findById(payrollId);
  if (!payroll) {
    throw ApiError.notFound("Payroll record not found");
  }

  payroll.approvalStatus = "APPROVED";
  payroll.approvedBy = actor.userId;
  payroll.approvedAt = new Date();
  await payroll.save();

  const employee = await EmployeeModel.findById(payroll.employeeId);

  await recordAuditLog({
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "PAYROLL_APPROVED",
    resourceType: "payroll",
    resourceId: payroll._id.toString(),
    targetEmployeeId: payroll.employeeId,
    newValue: {
      approvalStatus: "APPROVED",
      netSalary: payroll.netSalary,
    },
    ipAddress: actor.ipAddress,
  });

  if (employee?.userId) {
    await createNotification({
      recipientUserId: employee.userId,
      type: "PAYROLL",
      title: "Payroll Approved",
      message: `Your payslip for ${String(payroll.month).padStart(2, "0")}/${payroll.year} has been approved.`,
      link: "/portal/payroll",
    });
  }

  return payroll;
}

export async function markPayrollPaid(
  payrollId: string,
  paymentReference: string | undefined,
  actor: { userId: string; role: UserRole; ipAddress?: string }
) {
  const payroll = await PayrollModel.findById(payrollId);
  if (!payroll) {
    throw ApiError.notFound("Payroll record not found");
  }

  if (payroll.approvalStatus !== "APPROVED") {
    throw ApiError.badRequest("Payroll must be approved before marking as paid");
  }

  payroll.paymentStatus = "PAID";
  payroll.paidAt = new Date();
  payroll.paymentReference = paymentReference;
  await payroll.save();

  const employee = await EmployeeModel.findById(payroll.employeeId);

  await recordAuditLog({
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "PAYROLL_MARKED_PAID",
    resourceType: "payroll",
    resourceId: payroll._id.toString(),
    targetEmployeeId: payroll.employeeId,
    newValue: {
      paymentStatus: "PAID",
      paymentReference,
      netSalary: payroll.netSalary,
    },
    ipAddress: actor.ipAddress,
  });

  if (employee?.userId) {
    await createNotification({
      recipientUserId: employee.userId,
      type: "PAYROLL",
      title: "Salary Paid",
      message: `Your salary for ${String(payroll.month).padStart(2, "0")}/${payroll.year} has been marked as paid.`,
      link: "/portal/payroll",
    });
  }

  return payroll;
}

export async function listPayrollRecords(
  query: Record<string, unknown>,
  scopedEmployeeId?: string
) {
  const { page, limit, skip } = parsePagination(query, 20, 100);
  const filter: Record<string, unknown> = {};

  if (scopedEmployeeId) {
    filter.employeeId = scopedEmployeeId;
  } else if (typeof query.employeeId === "string" && query.employeeId.trim()) {
    filter.employeeId = query.employeeId.trim();
  }

  if (query.month) filter.month = Number(query.month);
  if (query.year) filter.year = Number(query.year);
  if (typeof query.paymentStatus === "string" && query.paymentStatus) {
    filter.paymentStatus = query.paymentStatus;
  }
  if (typeof query.approvalStatus === "string" && query.approvalStatus) {
    filter.approvalStatus = query.approvalStatus;
  }

  const [items, total] = await Promise.all([
    PayrollModel.find(filter)
      .populate({
        path: "employeeId",
        select: "employeeCode fullName email designation departmentId",
        populate: { path: "departmentId", select: "name code" },
      })
      .sort({ year: -1, month: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    PayrollModel.countDocuments(filter),
  ]);

  return {
    items,
    meta: buildPaginationMeta(total, page, limit),
  };
}
