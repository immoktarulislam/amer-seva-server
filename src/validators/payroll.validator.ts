import { z } from "zod";
import { PAYROLL_METHODS } from "../models/payroll.model.js";

const lineItemSchema = z.object({
  title: z.string().min(1).max(80),
  amount: z.coerce.number().min(0),
});

export const generatePayrollSchema = z.object({
  month: z.coerce.number().int().min(1).max(12),
  year: z.coerce.number().int().min(2000).max(2100),
  employeeIds: z.array(z.string().min(1)).optional(),
  calculationMethod: z.enum(PAYROLL_METHODS).optional(),
  bonusesByEmployee: z.record(z.string(), z.array(lineItemSchema)).optional(),
  otherDeductionsByEmployee: z.record(z.string(), z.array(lineItemSchema)).optional(),
  notes: z.string().max(500).optional(),
});

export const updatePayrollAdjustmentsSchema = z.object({
  bonuses: z.array(lineItemSchema).optional(),
  otherDeductions: z.array(lineItemSchema).optional(),
  notes: z.string().max(500).optional(),
});

export const markPayrollPaidSchema = z.object({
  paymentReference: z.string().max(120).optional(),
});
