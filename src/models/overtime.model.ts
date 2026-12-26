import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const OVERTIME_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type OvertimeStatus = (typeof OVERTIME_STATUSES)[number];

export interface IOvertime extends Document {
  employeeId: Types.ObjectId;
  attendanceId: Types.ObjectId;
  date: string; // YYYY-MM-DD
  calculatedMinutes: number;
  approvedMinutes: number;
  hourlyRateSnapshot: number;
  rateMultiplier: number;
  amount: number;
  reason?: string;
  status: OvertimeStatus;
  reviewedBy?: string;
  reviewedAt?: Date;
  reviewNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

const overtimeSchema = new Schema<IOvertime>(
  {
    employeeId: {
      type: Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },
    attendanceId: {
      type: Schema.Types.ObjectId,
      ref: "Attendance",
      required: true,
      unique: true,
    },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/, index: true },
    calculatedMinutes: { type: Number, required: true, min: 0 },
    approvedMinutes: { type: Number, default: 0, min: 0 },
    hourlyRateSnapshot: { type: Number, default: 0, min: 0 },
    rateMultiplier: { type: Number, default: 1.5, min: 1 },
    amount: { type: Number, default: 0, min: 0 },
    reason: { type: String, trim: true },
    status: {
      type: String,
      enum: OVERTIME_STATUSES,
      default: "PENDING",
      index: true,
    },
    reviewedBy: { type: String },
    reviewedAt: { type: Date },
    reviewNote: { type: String, trim: true },
  },
  {
    timestamps: true,
    collection: "overtime",
  }
);

overtimeSchema.index({ employeeId: 1, date: 1 });

export const OvertimeModel: Model<IOvertime> =
  mongoose.models.Overtime ||
  mongoose.model<IOvertime>("Overtime", overtimeSchema);
