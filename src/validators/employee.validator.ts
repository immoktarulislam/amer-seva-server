import { z } from "zod";
import { EMPLOYMENT_STATUSES } from "../models/employee.model.js";
import { USER_ROLES } from "../models/user.model.js";

export const profilePhotoSchema = z
  .string()
  .trim()
  .max(3_000_000, "Profile photo is too large (max ~2 MB)")
  .refine((value) => {
    if (value === "") return true;
    if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) {
      return true;
    }
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }, "Profile photo must be an http(s) URL or an uploaded image")
  .optional();

export const createEmployeeSchema = z.object({
  employeeCode: z
    .string()
    .min(2)
    .max(30)
    .regex(/^[A-Za-z0-9_-]+$/, "Employee ID may only contain letters, numbers, - and _")
    .optional(),
  biometricId: z
    .string()
    .trim()
    .max(60)
    .regex(
      /^[A-Za-z0-9_.-]*$/,
      "Biometric ID may only contain letters, numbers, dots, hyphens and underscores"
    )
    .optional(),
  fullName: z.string().min(2).max(120),
  profilePhoto: profilePhotoSchema,
  email: z.string().email(),
  password: z.string().min(8).max(128).optional(),
  role: z.enum(USER_ROLES).default("EMPLOYEE"),
  phone: z.string().min(5).max(30),
  address: z
    .object({
      street: z.string().max(200).optional(),
      city: z.string().max(100).optional(),
      state: z.string().max(100).optional(),
      postalCode: z.string().max(30).optional(),
      country: z.string().max(100).optional(),
    })
    .optional()
    .default({}),
  designation: z.string().min(2).max(100),
  departmentId: z.string().min(1),
  joiningDate: z.coerce.date(),
  employmentStatus: z.enum(EMPLOYMENT_STATUSES).default("ACTIVE"),
  shift: z
    .object({
      name: z.string().min(1).max(60).default("General Shift"),
      startTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
      endTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
      workingHoursPerDay: z.coerce.number().min(1).max(24).default(8),
    })
    .optional(),
  weeklyOffDays: z
    .array(z.coerce.number().int().min(0).max(6))
    .default([0, 6]),
  basicMonthlySalary: z.coerce.number().min(0).default(0),
  allowances: z
    .array(
      z.object({
        title: z.string().min(1).max(80),
        amount: z.coerce.number().min(0),
      })
    )
    .optional()
    .default([]),
  bankInfo: z
    .object({
      bankName: z.string().max(100).optional(),
      accountHolderName: z.string().max(120).optional(),
      accountNumber: z.string().max(60).optional(),
      routingOrIfsc: z.string().max(40).optional(),
      paymentMethod: z
        .enum(["BANK_TRANSFER", "CASH", "CHEQUE"])
        .default("BANK_TRANSFER"),
    })
    .optional(),
});

export const updateEmployeeSchema = createEmployeeSchema
  .omit({ password: true, email: true })
  .partial()
  .extend({
    email: z.string().email().optional(),
  });

export const updateSelfProfileSchema = z.object({
  phone: z.string().min(5).max(30).optional(),
  profilePhoto: profilePhotoSchema,
  address: z
    .object({
      street: z.string().max(200).optional(),
      city: z.string().max(100).optional(),
      state: z.string().max(100).optional(),
      postalCode: z.string().max(30).optional(),
      country: z.string().max(100).optional(),
    })
    .optional(),
  locationConsentGranted: z.boolean().optional(),
});

export const upsertSalaryStructureSchema = z.object({
  basicMonthlySalary: z.coerce.number().min(0),
  allowances: z
    .array(
      z.object({
        title: z.string().min(1).max(80),
        amount: z.coerce.number().min(0),
      })
    )
    .default([]),
  fixedDeductions: z
    .array(
      z.object({
        title: z.string().min(1).max(80),
        amount: z.coerce.number().min(0),
      })
    )
    .default([]),
  overtimeRatePerHour: z.coerce.number().min(0).optional(),
  bankInfo: z
    .object({
      bankName: z.string().max(100).optional(),
      accountHolderName: z.string().max(120).optional(),
      accountNumber: z.string().max(60).optional(),
      routingOrIfsc: z.string().max(40).optional(),
      paymentMethod: z
        .enum(["BANK_TRANSFER", "CASH", "CHEQUE"])
        .default("BANK_TRANSFER"),
    })
    .optional(),
  effectiveFrom: z.coerce.date().optional(),
});
