import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const LEAVE_TYPES = [
  "CASUAL",
  "SICK",
  "ANNUAL",
  "UNPAID",
  "OPTIONAL_HOLIDAY",
] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

export const LEAVE_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];

export interface ILeaveRequest extends Document {
  employeeId: Types.ObjectId;
  leaveType: LeaveType;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  totalDays: number;
  isHalfDay: boolean;
  reason: string;
  status: LeaveStatus;
  reviewedBy?: string;
  reviewedAt?: Date;
  reviewNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

const leaveRequestSchema = new Schema<ILeaveRequest>(
  {
    employeeId: {
      type: Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },
    leaveType: {
      type: String,
      enum: LEAVE_TYPES,
      required: true,
    },
    startDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    endDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    totalDays: { type: Number, required: true, min: 0.5 },
    isHalfDay: { type: Boolean, default: false },
    reason: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: LEAVE_STATUSES,
      default: "PENDING",
      index: true,
    },
    reviewedBy: { type: String },
    reviewedAt: { type: Date },
    reviewNote: { type: String, trim: true },
  },
  {
    timestamps: true,
    collection: "leaveRequests",
  }
);

leaveRequestSchema.index({ employeeId: 1, startDate: 1, endDate: 1 });

export const LeaveRequestModel: Model<ILeaveRequest> =
  mongoose.models.LeaveRequest ||
  mongoose.model<ILeaveRequest>("LeaveRequest", leaveRequestSchema);
