import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const ATTENDANCE_STATUSES = [
  "PRESENT",
  "HALF_DAY",
  "ABSENT",
  "ON_LEAVE",
  "HOLIDAY",
  "WEEKLY_OFF",
] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const CORRECTION_STATUSES = [
  "NONE",
  "PENDING",
  "APPROVED",
  "REJECTED",
] as const;
export type CorrectionStatus = (typeof CORRECTION_STATUSES)[number];

export interface IGeoLocationPoint {
  lat: number;
  lng: number;
  accuracy?: number;
  address?: string;
  consentVerified: boolean;
}

export interface IAttendanceCorrection {
  status: CorrectionStatus;
  requestedCheckIn?: Date;
  requestedCheckOut?: Date;
  reason?: string;
  requestedAt?: Date;
  reviewedBy?: string;
  reviewedAt?: Date;
  reviewNote?: string;
}

export interface IAttendance extends Document {
  employeeId: Types.ObjectId;
  date: string; // YYYY-MM-DD in company timezone
  checkInTime?: Date;
  checkOutTime?: Date;
  checkInLocation?: IGeoLocationPoint;
  checkOutLocation?: IGeoLocationPoint;
  totalWorkingMinutes: number;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  overtimeMinutes: number;
  isLate: boolean;
  status: AttendanceStatus;
  correction: IAttendanceCorrection;
  markedBy: "SELF" | "ADMIN" | "SYSTEM" | "BIOMETRIC";
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const geoLocationSchema = new Schema<IGeoLocationPoint>(
  {
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    accuracy: { type: Number },
    address: { type: String },
    consentVerified: { type: Boolean, required: true, default: false },
  },
  { _id: false }
);

const attendanceSchema = new Schema<IAttendance>(
  {
    employeeId: {
      type: Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
    },
    date: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    checkInTime: { type: Date },
    checkOutTime: { type: Date },
    checkInLocation: { type: geoLocationSchema },
    checkOutLocation: { type: geoLocationSchema },
    totalWorkingMinutes: { type: Number, default: 0, min: 0 },
    lateMinutes: { type: Number, default: 0, min: 0 },
    earlyDepartureMinutes: { type: Number, default: 0, min: 0 },
    overtimeMinutes: { type: Number, default: 0, min: 0 },
    isLate: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ATTENDANCE_STATUSES,
      default: "PRESENT",
      index: true,
    },
    correction: {
      status: {
        type: String,
        enum: CORRECTION_STATUSES,
        default: "NONE",
      },
      requestedCheckIn: { type: Date },
      requestedCheckOut: { type: Date },
      reason: { type: String, trim: true },
      requestedAt: { type: Date },
      reviewedBy: { type: String },
      reviewedAt: { type: Date },
      reviewNote: { type: String, trim: true },
    },
    markedBy: {
      type: String,
      enum: ["SELF", "ADMIN", "SYSTEM", "BIOMETRIC"],
      default: "SELF",
    },
    notes: { type: String, trim: true },
  },
  {
    timestamps: true,
    collection: "attendance",
  }
);

attendanceSchema.index({ employeeId: 1, date: 1 }, { unique: true });
attendanceSchema.index({ date: 1, status: 1 });

export const AttendanceModel: Model<IAttendance> =
  mongoose.models.Attendance ||
  mongoose.model<IAttendance>("Attendance", attendanceSchema);
