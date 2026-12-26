import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { ISalaryComponent } from "./salary-structure.model.js";

export const PAYROLL_METHODS = ["PRESENT_DAY", "LATE_DEDUCTION"] as const;
export type PayrollMethod = (typeof PAYROLL_METHODS)[number];

export const PAYROLL_APPROVAL_STATUSES = ["DRAFT", "APPROVED"] as const;
export type PayrollApprovalStatus = (typeof PAYROLL_APPROVAL_STATUSES)[number];

export const PAYROLL_PAYMENT_STATUSES = ["PENDING", "PAID"] as const;
export type PayrollPaymentStatus = (typeof PAYROLL_PAYMENT_STATUSES)[number];

export interface IPayroll extends Document {
  employeeId: Types.ObjectId;
  month: number;
  year: number;
  calculationMethod: PayrollMethod;
  salarySnapshot: {
    basicMonthlySalary: number;
    salaryDivisor: number;
    dailyRate: number;
    allowancesBreakdown: ISalaryComponent[];
    fixedDeductionsBreakdown: ISalaryComponent[];
  };
  attendanceSummary: {
    totalCalendarDays: number;
    workingDays: number;
    presentDays: number;
    halfDays: number;
    absentDays: number;
    paidLeaveDays: number;
    unpaidLeaveDays: number;
    holidayDays: number;
    weeklyOffDays: number;
    payableDays: number;
    lateCount: number;
    totalLateMinutes: number;
  };
  earnings: {
    attendanceSalary: number;
    overtimeHours: number;
    overtimePay: number;
    allowancesTotal: number;
    bonusesTotal: number;
    grossEarnings: number;
  };
  deductions: {
    lateDeductions: number;
    absenceDeductions: number;
    fixedDeductions: number;
    otherDeductionsTotal: number;
    totalDeductions: number;
  };
  bonuses: ISalaryComponent[];
  otherDeductions: ISalaryComponent[];
  netSalary: number;
  approvalStatus: PayrollApprovalStatus;
  paymentStatus: PayrollPaymentStatus;
  approvedBy?: string;
  approvedAt?: Date;
  paidAt?: Date;
  paymentReference?: string;
  generatedBy: string;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const lineItemSchema = new Schema<ISalaryComponent>(
  {
    title: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const payrollSchema = new Schema<IPayroll>(
  {
    employeeId: {
      type: Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
    },
    month: { type: Number, required: true, min: 1, max: 12 },
    year: { type: Number, required: true, min: 2000, max: 2100 },
    calculationMethod: {
      type: String,
      enum: PAYROLL_METHODS,
      required: true,
    },
    salarySnapshot: {
      basicMonthlySalary: { type: Number, required: true, min: 0 },
      salaryDivisor: { type: Number, required: true, min: 1 },
      dailyRate: { type: Number, required: true, min: 0 },
      allowancesBreakdown: { type: [lineItemSchema], default: [] },
      fixedDeductionsBreakdown: { type: [lineItemSchema], default: [] },
    },
    attendanceSummary: {
      totalCalendarDays: { type: Number, required: true, min: 0 },
      workingDays: { type: Number, required: true, min: 0 },
      presentDays: { type: Number, required: true, min: 0 },
      halfDays: { type: Number, required: true, min: 0 },
      absentDays: { type: Number, required: true, min: 0 },
      paidLeaveDays: { type: Number, required: true, min: 0 },
      unpaidLeaveDays: { type: Number, required: true, min: 0 },
      holidayDays: { type: Number, required: true, min: 0 },
      weeklyOffDays: { type: Number, required: true, min: 0 },
      payableDays: { type: Number, required: true, min: 0 },
      lateCount: { type: Number, required: true, min: 0 },
      totalLateMinutes: { type: Number, required: true, min: 0 },
    },
    earnings: {
      attendanceSalary: { type: Number, required: true, min: 0 },
      overtimeHours: { type: Number, required: true, min: 0 },
      overtimePay: { type: Number, required: true, min: 0 },
      allowancesTotal: { type: Number, required: true, min: 0 },
      bonusesTotal: { type: Number, required: true, min: 0 },
      grossEarnings: { type: Number, required: true, min: 0 },
    },
    deductions: {
      lateDeductions: { type: Number, required: true, min: 0 },
      absenceDeductions: { type: Number, required: true, min: 0 },
      fixedDeductions: { type: Number, required: true, min: 0 },
      otherDeductionsTotal: { type: Number, required: true, min: 0 },
      totalDeductions: { type: Number, required: true, min: 0 },
    },
    bonuses: { type: [lineItemSchema], default: [] },
    otherDeductions: { type: [lineItemSchema], default: [] },
    netSalary: { type: Number, required: true, min: 0 },
    approvalStatus: {
      type: String,
      enum: PAYROLL_APPROVAL_STATUSES,
      default: "DRAFT",
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: PAYROLL_PAYMENT_STATUSES,
      default: "PENDING",
      index: true,
    },
    approvedBy: { type: String },
    approvedAt: { type: Date },
    paidAt: { type: Date },
    paymentReference: { type: String, trim: true },
    generatedBy: { type: String, required: true },
    notes: { type: String, trim: true },
  },
  {
    timestamps: true,
    collection: "payroll",
  }
);

payrollSchema.index({ employeeId: 1, year: 1, month: 1 }, { unique: true });
payrollSchema.index({ year: 1, month: 1 });

export const PayrollModel: Model<IPayroll> =
  mongoose.models.Payroll || mongoose.model<IPayroll>("Payroll", payrollSchema);
