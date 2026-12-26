import { z } from "zod";
import { ATTENDANCE_STATUSES } from "../models/attendance.model.js";

const geoLocationPointSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  accuracy: z.coerce.number().min(0).optional(),
  address: z.string().max(300).optional(),
});

export const checkInSchema = z.object({
  location: geoLocationPointSchema.optional(),
  notes: z.string().max(500).optional(),
});

export const checkOutSchema = z.object({
  location: geoLocationPointSchema.optional(),
  notes: z.string().max(500).optional(),
});

export const requestCorrectionSchema = z.object({
  requestedCheckIn: z.coerce.date().optional(),
  requestedCheckOut: z.coerce.date().optional(),
  reason: z.string().min(5).max(500),
});

export const reviewCorrectionSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reviewNote: z.string().max(500).optional(),
});

export const manualAttendanceSchema = z.object({
  employeeId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkInTime: z.coerce.date().optional(),
  checkOutTime: z.coerce.date().optional(),
  status: z.enum(ATTENDANCE_STATUSES),
  notes: z.string().max(500).optional(),
});
