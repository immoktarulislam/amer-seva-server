import { z } from "zod";
import { HOLIDAY_TYPES } from "../models/holiday.model.js";
import { LEAVE_TYPES } from "../models/leave-request.model.js";
import { ANNOUNCEMENT_PRIORITIES } from "../models/announcement.model.js";
import { PAYROLL_METHODS } from "../models/payroll.model.js";
import {
  LATE_DEDUCTION_MODES,
  SALARY_DIVISOR_MODES,
} from "../models/company-settings.model.js";

export const createHolidaySchema = z.object({
  name: z.string().min(2).max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  type: z.enum(HOLIDAY_TYPES).default("COMPANY"),
  isPaid: z.boolean().default(true),
  description: z.string().max(400).optional(),
});

export const updateHolidaySchema = createHolidaySchema.partial();

export const createLeaveRequestSchema = z.object({
  leaveType: z.enum(LEAVE_TYPES),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  isHalfDay: z.boolean().default(false),
  reason: z.string().min(5).max(600),
});

export const reviewLeaveRequestSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reviewNote: z.string().max(500).optional(),
});

export const createAnnouncementSchema = z.object({
  title: z.string().min(3).max(160),
  content: z.string().min(5).max(3000),
  priority: z.enum(ANNOUNCEMENT_PRIORITIES).default("NORMAL"),
  isPinned: z.boolean().default(false),
  expiresAt: z.coerce.date().optional(),
});

export const updateAnnouncementSchema = createAnnouncementSchema.partial();

export const updateCompanySettingsSchema = z.object({
  companyName: z.string().min(2).max(120).optional(),
  timezone: z.string().min(2).max(80).optional(),
  currency: z.string().min(3).max(10).optional(),
  location: z
    .object({
      address: z.string().min(2).max(250),
      city: z.string().min(2).max(100),
      country: z.string().min(2).max(100),
      latitude: z.coerce.number().min(-90).max(90),
      longitude: z.coerce.number().min(-180).max(180),
    })
    .optional(),
  defaultShift: z
    .object({
      startTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
      endTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
      workingHoursPerDay: z.coerce.number().min(1).max(24),
      weeklyOffDays: z.array(z.coerce.number().int().min(0).max(6)),
    })
    .optional(),
  attendancePolicy: z
    .object({
      gracePeriodMinutes: z.coerce.number().int().min(0).max(180),
      halfDayThresholdMinutes: z.coerce.number().int().min(30).max(720),
      enableLocationCapture: z.boolean(),
    })
    .optional(),
  overtimePolicy: z
    .object({
      enabled: z.boolean(),
      minOvertimeMinutes: z.coerce.number().int().min(0).max(300),
      defaultMultiplier: z.coerce.number().min(1).max(5),
      requireAdminApproval: z.boolean(),
    })
    .optional(),
  payrollPolicy: z
    .object({
      defaultMethod: z.enum(PAYROLL_METHODS),
      salaryDivisorMode: z.enum(SALARY_DIVISOR_MODES),
      fixedDivisor: z.coerce.number().int().min(1).max(31),
      lateDeductionMode: z.enum(LATE_DEDUCTION_MODES),
      latePenaltyAmount: z.coerce.number().min(0),
      lateCountForHalfDay: z.coerce.number().int().min(1).max(31),
      deductForAbsence: z.boolean(),
    })
    .optional(),
});
