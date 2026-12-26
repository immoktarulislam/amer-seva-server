import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export interface ISalaryComponent {
  title: string;
  amount: number;
}

export interface IBankInfo {
  bankName?: string;
  accountHolderName?: string;
  accountNumber?: string;
  routingOrIfsc?: string;
  paymentMethod: "BANK_TRANSFER" | "CASH" | "CHEQUE";
}

export interface ISalaryStructure extends Document {
  employeeId: Types.ObjectId;
  basicMonthlySalary: number;
  allowances: ISalaryComponent[];
  fixedDeductions: ISalaryComponent[];
  overtimeRatePerHour?: number;
  bankInfo: IBankInfo;
  effectiveFrom: Date;
  isActive: boolean;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const salaryComponentSchema = new Schema<ISalaryComponent>(
  {
    title: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const salaryStructureSchema = new Schema<ISalaryStructure>(
  {
    employeeId: {
      type: Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },
    basicMonthlySalary: { type: Number, required: true, min: 0 },
    allowances: { type: [salaryComponentSchema], default: [] },
    fixedDeductions: { type: [salaryComponentSchema], default: [] },
    overtimeRatePerHour: { type: Number, min: 0 },
    bankInfo: {
      bankName: { type: String, trim: true },
      accountHolderName: { type: String, trim: true },
      accountNumber: { type: String, trim: true },
      routingOrIfsc: { type: String, trim: true },
      paymentMethod: {
        type: String,
        enum: ["BANK_TRANSFER", "CASH", "CHEQUE"],
        default: "BANK_TRANSFER",
      },
    },
    effectiveFrom: { type: Date, default: () => new Date() },
    isActive: { type: Boolean, default: true },
    updatedBy: { type: String },
  },
  {
    timestamps: true,
    collection: "salaryStructures",
  }
);

salaryStructureSchema.index({ employeeId: 1, isActive: 1 });

export const SalaryStructureModel: Model<ISalaryStructure> =
  mongoose.models.SalaryStructure ||
  mongoose.model<ISalaryStructure>("SalaryStructure", salaryStructureSchema);
