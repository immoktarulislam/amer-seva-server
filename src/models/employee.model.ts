import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export const EMPLOYMENT_STATUSES = [
  "ACTIVE",
  "PROBATION",
  "ON_LEAVE",
  "RESIGNED",
  "TERMINATED",
] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

export interface IEmployeeAddress {
  street?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
}

export interface IEmployeeShift {
  name: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  workingHoursPerDay: number;
}

export interface IEmployee extends Document {
  userId?: string;
  employeeCode: string;
  biometricId?: string;
  fullName: string;
  profilePhoto?: string;
  email: string;
  phone: string;
  address: IEmployeeAddress;
  designation: string;
  departmentId: Types.ObjectId;
  joiningDate: Date;
  employmentStatus: EmploymentStatus;
  shift: IEmployeeShift;
  weeklyOffDays: number[]; // 0 (Sunday) .. 6 (Saturday)
  locationConsent: {
    granted: boolean;
    grantedAt?: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

const employeeSchema = new Schema<IEmployee>(
  {
    userId: { type: String, index: true, sparse: true },
    employeeCode: { type: String, required: true, unique: true, uppercase: true, trim: true },
    biometricId: {
      type: String,
      unique: true,
      sparse: true,
      uppercase: true,
      trim: true,
    },
    fullName: { type: String, required: true, trim: true, index: true },
    profilePhoto: { type: String, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, required: true, trim: true },
    address: {
      street: { type: String, trim: true },
      city: { type: String, trim: true },
      state: { type: String, trim: true },
      postalCode: { type: String, trim: true },
      country: { type: String, trim: true },
    },
    designation: { type: String, required: true, trim: true },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: "Department",
      required: true,
      index: true,
    },
    joiningDate: { type: Date, required: true },
    employmentStatus: {
      type: String,
      enum: EMPLOYMENT_STATUSES,
      default: "ACTIVE",
      index: true,
    },
    shift: {
      name: { type: String, default: "General Shift" },
      startTime: { type: String, default: "09:00" },
      endTime: { type: String, default: "18:00" },
      workingHoursPerDay: { type: Number, default: 8, min: 1, max: 24 },
    },
    weeklyOffDays: {
      type: [Number],
      default: [0, 6],
      validate: {
        validator: (days: number[]) =>
          days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6),
        message: "weeklyOffDays must contain integers from 0 (Sun) to 6 (Sat)",
      },
    },
    locationConsent: {
      granted: { type: Boolean, default: false },
      grantedAt: { type: Date },
    },
  },
  {
    timestamps: true,
    collection: "employees",
  }
);

employeeSchema.index({ fullName: "text", employeeCode: "text", email: "text" });

export const EmployeeModel: Model<IEmployee> =
  mongoose.models.Employee || mongoose.model<IEmployee>("Employee", employeeSchema);
