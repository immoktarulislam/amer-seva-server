import mongoose, { Schema, type Document, type Model } from "mongoose";
import { PAYROLL_METHODS, type PayrollMethod } from "./payroll.model.js";

export const APP_NAME = "amer-porichoi";

export const SALARY_DIVISOR_MODES = [
  "FIXED_30",
  "CALENDAR_DAYS",
  "WORKING_DAYS",
] as const;
export type SalaryDivisorMode = (typeof SALARY_DIVISOR_MODES)[number];

export const LATE_DEDUCTION_MODES = [
  "FIXED_PER_LATE",
  "PER_MINUTE",
  "LATE_THRESHOLD_HALF_DAY",
] as const;
export type LateDeductionMode = (typeof LATE_DEDUCTION_MODES)[number];

export interface ICompanySettings extends Document {
  singletonKey: string;
  companyName: string;
  timezone: string;
  currency: string;
  location: {
    address: string;
    city: string;
    country: string;
    latitude: number;
    longitude: number;
  };
  defaultShift: {
    startTime: string;
    endTime: string;
    workingHoursPerDay: number;
    weeklyOffDays: number[];
  };
  attendancePolicy: {
    gracePeriodMinutes: number;
    halfDayThresholdMinutes: number;
    enableLocationCapture: boolean;
  };
  overtimePolicy: {
    enabled: boolean;
    minOvertimeMinutes: number;
    defaultMultiplier: number;
    requireAdminApproval: boolean;
  };
  payrollPolicy: {
    defaultMethod: PayrollMethod;
    salaryDivisorMode: SalaryDivisorMode;
    fixedDivisor: number;
    lateDeductionMode: LateDeductionMode;
    latePenaltyAmount: number;
    lateCountForHalfDay: number;
    deductForAbsence: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const companySettingsSchema = new Schema<ICompanySettings>(
  {
    singletonKey: { type: String, default: "DEFAULT", unique: true },
    companyName: { type: String, default: APP_NAME },
    timezone: { type: String, default: "Asia/Dhaka" },
    currency: { type: String, default: "USD" },
    location: {
      address: { type: String, default: "100 Enterprise Way, Suite 400" },
      city: { type: String, default: "Dhaka" },
      country: { type: String, default: "Bangladesh" },
      latitude: { type: Number, default: 23.8103 },
      longitude: { type: Number, default: 90.4125 },
    },
    defaultShift: {
      startTime: { type: String, default: "09:00" },
      endTime: { type: String, default: "18:00" },
      workingHoursPerDay: { type: Number, default: 8 },
      weeklyOffDays: { type: [Number], default: [0, 6] },
    },
    attendancePolicy: {
      gracePeriodMinutes: { type: Number, default: 15, min: 0 },
      halfDayThresholdMinutes: { type: Number, default: 240, min: 30 },
      enableLocationCapture: { type: Boolean, default: true },
    },
    overtimePolicy: {
      enabled: { type: Boolean, default: true },
      minOvertimeMinutes: { type: Number, default: 30, min: 0 },
      defaultMultiplier: { type: Number, default: 1.5, min: 1 },
      requireAdminApproval: { type: Boolean, default: true },
    },
    payrollPolicy: {
      defaultMethod: {
        type: String,
        enum: PAYROLL_METHODS,
        default: "PRESENT_DAY",
      },
      salaryDivisorMode: {
        type: String,
        enum: SALARY_DIVISOR_MODES,
        default: "FIXED_30",
      },
      fixedDivisor: { type: Number, default: 30, min: 1, max: 31 },
      lateDeductionMode: {
        type: String,
        enum: LATE_DEDUCTION_MODES,
        default: "FIXED_PER_LATE",
      },
      latePenaltyAmount: { type: Number, default: 10, min: 0 },
      lateCountForHalfDay: { type: Number, default: 3, min: 1 },
      deductForAbsence: { type: Boolean, default: true },
    },
  },
  {
    timestamps: true,
    collection: "companySettings",
  }
);

export const CompanySettingsModel: Model<ICompanySettings> =
  mongoose.models.CompanySettings ||
  mongoose.model<ICompanySettings>("CompanySettings", companySettingsSchema);
