import mongoose, {
  Schema,
  type Document,
  type Model,
  type Types,
} from "mongoose";

export const PUNCH_TYPES = ["IN", "OUT"] as const;
export type PunchType = (typeof PUNCH_TYPES)[number];

export const IMPORT_ERROR_TYPES = [
  "INVALID",
  "UNMATCHED",
  "DUPLICATE",
] as const;
export type ImportErrorType = (typeof IMPORT_ERROR_TYPES)[number];

export interface IBiometricImportError {
  row: number;
  type: ImportErrorType;
  message: string;
}

export interface IBiometricPunch extends Document {
  biometricId: string;
  employeeId: Types.ObjectId;
  date: string; // YYYY-MM-DD (attendance date)
  time: string; // HH:mm in company timezone
  punchType: PunchType;
  punchAt: Date;
  sourceFile?: string;
  importId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const biometricPunchSchema = new Schema<IBiometricPunch>(
  {
    biometricId: { type: String, required: true, uppercase: true, trim: true },
    employeeId: {
      type: Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    time: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
    punchType: { type: String, enum: PUNCH_TYPES, required: true },
    punchAt: { type: Date, required: true },
    sourceFile: { type: String, trim: true, maxlength: 200 },
    importId: { type: Schema.Types.ObjectId, ref: "BiometricImport" },
  },
  {
    timestamps: true,
    collection: "biometricPunches",
  }
);

// Guards against re-importing the same punch (and concurrent duplicate imports).
biometricPunchSchema.index(
  { employeeId: 1, date: 1, time: 1, punchType: 1 },
  { unique: true }
);

export const BiometricPunchModel: Model<IBiometricPunch> =
  mongoose.models.BiometricPunch ||
  mongoose.model<IBiometricPunch>("BiometricPunch", biometricPunchSchema);

export interface IBiometricImport extends Document {
  fileName: string;
  uploadedBy: string;
  totalRows: number;
  importedRows: number;
  duplicateRows: number;
  invalidRows: number;
  unmatchedRows: number;
  attendanceUpdated: number;
  rowErrors: IBiometricImportError[];
  createdAt: Date;
  updatedAt: Date;
}

const biometricImportErrorSchema = new Schema<IBiometricImportError>(
  {
    row: { type: Number, required: true },
    type: { type: String, enum: IMPORT_ERROR_TYPES, required: true },
    message: { type: String, required: true },
  },
  { _id: false }
);

const biometricImportSchema = new Schema<IBiometricImport>(
  {
    fileName: { type: String, required: true, trim: true, maxlength: 200 },
    uploadedBy: { type: String, required: true },
    totalRows: { type: Number, default: 0, min: 0 },
    importedRows: { type: Number, default: 0, min: 0 },
    duplicateRows: { type: Number, default: 0, min: 0 },
    invalidRows: { type: Number, default: 0, min: 0 },
    unmatchedRows: { type: Number, default: 0, min: 0 },
    attendanceUpdated: { type: Number, default: 0, min: 0 },
    rowErrors: { type: [biometricImportErrorSchema], default: [] },
  },
  {
    timestamps: true,
    collection: "biometricImports",
  }
);

export const BiometricImportModel: Model<IBiometricImport> =
  mongoose.models.BiometricImport ||
  mongoose.model<IBiometricImport>("BiometricImport", biometricImportSchema);
