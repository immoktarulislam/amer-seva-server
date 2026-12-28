import { Types } from "mongoose";
import {
  BiometricImportModel,
  BiometricPunchModel,
  type IBiometricImportError,
  type PunchType,
} from "../models/biometric.model.js";
import { AttendanceModel } from "../models/attendance.model.js";
import { EmployeeModel, type IEmployee } from "../models/employee.model.js";
import type { UserRole } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";
import { zonedDateTimeToUtc } from "../utils/date-time.js";
import { computeAttendanceMetrics, syncOvertimeFromAttendance } from "./attendance.service.js";
import { recordAuditLog } from "./audit-log.service.js";
import { getOrCreateCompanySettings } from "./settings.service.js";

const MAX_CSV_ROWS = 3000;
const MAX_STORED_ERRORS = 200;
const MAX_RETURNED_ERRORS = 100;

export const BIOMETRIC_TEMPLATE_CSV = [
  "biometricId,date,time,punchType",
  "BIO-1001,2026-12-01,10:02,IN",
  "BIO-1001,2026-12-01,18:10,OUT",
  "BIO-1003,2026-12-01,10:35,IN",
  "BIO-1003,2026-12-01,19:15,OUT",
].join("\n");

const HEADER_ALIASES: Record<"biometricId" | "date" | "time" | "punchType", string[]> = {
  biometricId: [
    "biometricid",
    "biometric",
    "biometricno",
    "biometricnumber",
    "cardno",
    "cardid",
    "cardnumber",
    "deviceid",
    "userid",
    "employeeid",
    "employeecode",
    "empid",
    "empcode",
  ],
  date: ["date", "attendancedate", "punchdate", "day"],
  time: ["time", "punchtime", "clocktime", "punch"],
  punchType: ["punchtype", "type", "direction", "inout", "inouttype"],
};

function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Minimal RFC-4180 style CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const pushRow = () => {
    row.push(field);
    rows.push(row);
    row = [];
    field = "";
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      pushRow();
    } else if (ch === "\r") {
      pushRow();
      if (input[i + 1] === "\n") i += 1;
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    pushRow();
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function normalizePunchType(raw: string): PunchType | null | undefined {
  const value = raw.trim().toUpperCase().replace(/[\s_-]/g, "");
  if (!value) return undefined;
  if (["IN", "CHECKIN", "ENTRY", "0"].includes(value)) return "IN";
  if (["OUT", "CHECKOUT", "EXIT", "1"].includes(value)) return "OUT";
  return null;
}

function normalizeDate(raw: string): string | null {
  const value = raw.trim().replace(/\//g, "-");
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function normalizeTime(raw: string): string | null {
  const match = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/.exec(raw.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  if (hour > 23) return null;
  return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

interface ParsedPunchRow {
  row: number;
  biometricId: string;
  date: string;
  time: string;
  punchType?: PunchType;
}

export interface BiometricImportSummary {
  importId: string;
  fileName: string;
  totalRows: number;
  importedRows: number;
  duplicateRows: number;
  invalidRows: number;
  unmatchedRows: number;
  attendanceUpdated: number;
  errors: IBiometricImportError[];
}

export async function importBiometricCsv(
  input: { csv: string; fileName?: string },
  actor: { userId: string; role: UserRole; ipAddress?: string }
): Promise<BiometricImportSummary> {
  const csv = input.csv ?? "";
  if (!csv.trim()) {
    throw ApiError.badRequest("CSV content is empty");
  }

  const fileName = (input.fileName || "biometric-punches.csv").slice(0, 200);
  const allRows = parseCsv(csv);
  if (allRows.length < 2) {
    throw ApiError.badRequest(
      "CSV must contain a header row and at least one data row"
    );
  }

  const headerRow = allRows[0]!;
  const headerIndex = new Map<string, number>();
  headerRow.forEach((cell, index) => {
    headerIndex.set(normalizeHeader(cell), index);
  });

  const columns = {
    biometricId: HEADER_ALIASES.biometricId
      .map((alias) => headerIndex.get(alias))
      .find((idx): idx is number => idx !== undefined),
    date: HEADER_ALIASES.date
      .map((alias) => headerIndex.get(alias))
      .find((idx): idx is number => idx !== undefined),
    time: HEADER_ALIASES.time
      .map((alias) => headerIndex.get(alias))
      .find((idx): idx is number => idx !== undefined),
    punchType: HEADER_ALIASES.punchType
      .map((alias) => headerIndex.get(alias))
      .find((idx): idx is number => idx !== undefined),
  };

  const missingColumns: string[] = [];
  if (columns.biometricId === undefined) missingColumns.push("biometricId");
  if (columns.date === undefined) missingColumns.push("date");
  if (columns.time === undefined) missingColumns.push("time");
  if (missingColumns.length > 0) {
    throw ApiError.badRequest(
      `CSV is missing required column(s): ${missingColumns.join(", ")}. Expected header: biometricId,date,time,punchType`
    );
  }

  const dataRows = allRows.slice(1);
  if (dataRows.length > MAX_CSV_ROWS) {
    throw ApiError.badRequest(
      `CSV contains ${dataRows.length} rows, exceeding the limit of ${MAX_CSV_ROWS} rows per import`
    );
  }

  const settings = await getOrCreateCompanySettings();
  const errors: IBiometricImportError[] = [];
  let invalidRows = 0;
  let unmatchedRows = 0;

  const parsedRows: ParsedPunchRow[] = [];

  for (let i = 0; i < dataRows.length; i += 1) {
    const raw = dataRows[i]!;
    const rowNumber = i + 2; // 1-based spreadsheet row (header is row 1)
    const rawBiometricId = (raw[columns.biometricId!] ?? "").trim();
    const rawDate = (raw[columns.date!] ?? "").trim();
    const rawTime = (raw[columns.time!] ?? "").trim();
    const rawType =
      columns.punchType !== undefined ? (raw[columns.punchType] ?? "").trim() : "";

    if (!rawBiometricId) {
      invalidRows += 1;
      errors.push({
        row: rowNumber,
        type: "INVALID",
        message: "Biometric ID is empty",
      });
      continue;
    }

    const date = normalizeDate(rawDate);
    if (!date) {
      invalidRows += 1;
      errors.push({
        row: rowNumber,
        type: "INVALID",
        message: `Invalid date "${rawDate}" (expected YYYY-MM-DD)`,
      });
      continue;
    }

    const time = normalizeTime(rawTime);
    if (!time) {
      invalidRows += 1;
      errors.push({
        row: rowNumber,
        type: "INVALID",
        message: `Invalid time "${rawTime}" (expected HH:mm)`,
      });
      continue;
    }

    const punchType = normalizePunchType(rawType);
    if (punchType === null) {
      invalidRows += 1;
      errors.push({
        row: rowNumber,
        type: "INVALID",
        message: `Invalid punch type "${rawType}" (expected IN or OUT)`,
      });
      continue;
    }

    parsedRows.push({
      row: rowNumber,
      biometricId: rawBiometricId.toUpperCase(),
      date,
      time,
      punchType,
    });
  }

  // Resolve biometric IDs (or employee codes) to employee records.
  const lookupIds = Array.from(new Set(parsedRows.map((r) => r.biometricId)));
  const employees =
    lookupIds.length > 0
      ? await EmployeeModel.find({
          $or: [
            { biometricId: { $in: lookupIds } },
            { employeeCode: { $in: lookupIds } },
          ],
        })
      : [];

  const byBiometricId = new Map<string, IEmployee>();
  const byEmployeeCode = new Map<string, IEmployee>();
  for (const emp of employees) {
    if (emp.biometricId) byBiometricId.set(emp.biometricId.toUpperCase(), emp);
    byEmployeeCode.set(emp.employeeCode.toUpperCase(), emp);
  }

  const matchedRows: Array<{ row: ParsedPunchRow; employee: IEmployee }> = [];
  for (const row of parsedRows) {
    const employee =
      byBiometricId.get(row.biometricId) ?? byEmployeeCode.get(row.biometricId);
    if (!employee) {
      unmatchedRows += 1;
      errors.push({
        row: row.row,
        type: "UNMATCHED",
        message: `No employee found with biometric ID "${row.biometricId}"`,
      });
      continue;
    }
    if (
      employee.employmentStatus === "RESIGNED" ||
      employee.employmentStatus === "TERMINATED"
    ) {
      invalidRows += 1;
      errors.push({
        row: row.row,
        type: "INVALID",
        message: `Employee ${employee.employeeCode} is inactive (${employee.employmentStatus})`,
      });
      continue;
    }
    matchedRows.push({ row, employee });
  }

  // Group by employee + date; infer missing punch types by chronological alternation.
  const groups = new Map<
    string,
    Array<{ row: ParsedPunchRow; employee: IEmployee }>
  >();
  for (const entry of matchedRows) {
    const key = `${entry.employee._id.toString()}|${entry.row.date}`;
    const list = groups.get(key) ?? [];
    list.push(entry);
    groups.set(key, list);
  }

  const orderedGroups: Array<{
    employee: IEmployee;
    date: string;
    entries: Array<{ row: ParsedPunchRow; employee: IEmployee }>;
  }> = [];

  for (const [key, entries] of groups) {
    entries.sort(
      (a, b) => a.row.time.localeCompare(b.row.time) || a.row.row - b.row.row
    );
    let nextImplicit: PunchType = "IN";
    for (const entry of entries) {
      if (!entry.row.punchType) {
        entry.row.punchType = nextImplicit;
        nextImplicit = nextImplicit === "IN" ? "OUT" : "IN";
      }
    }
    const [employeeId, date] = key.split("|");
    orderedGroups.push({
      employee: entries[0]!.employee,
      date: date!,
      entries,
    });
    void employeeId;
  }

  // De-duplicate within the uploaded file itself.
  const seenInFile = new Set<string>();
  const uniqueEntries: Array<{
    row: ParsedPunchRow;
    employee: IEmployee;
    duplicateInFile: boolean;
  }> = [];

  for (const group of orderedGroups) {
    for (const entry of group.entries) {
      const fingerprint = `${entry.employee._id.toString()}|${entry.row.date}|${entry.row.time}|${entry.row.punchType}`;
      const duplicateInFile = seenInFile.has(fingerprint);
      if (duplicateInFile) {
        errors.push({
          row: entry.row.row,
          type: "DUPLICATE",
          message: `Duplicate punch inside the file for ${entry.employee.employeeCode} on ${entry.row.date} at ${entry.row.time} (${entry.row.punchType})`,
        });
      } else {
        seenInFile.add(fingerprint);
      }
      uniqueEntries.push({ ...entry, duplicateInFile });
    }
  }

  const importId = new Types.ObjectId();
  let importedRows = 0;
  let duplicateRows = 0;
  const touchedPairs = new Set<string>();
  const touchedPairMeta = new Map<
    string,
    { employee: IEmployee; date: string }
  >();

  for (const entry of uniqueEntries) {
    const { row, employee } = entry;
    if (entry.duplicateInFile) {
      duplicateRows += 1;
      continue;
    }

    const punchAt = zonedDateTimeToUtc(row.date, row.time, settings.timezone);
    try {
      const result = await BiometricPunchModel.updateOne(
        {
          employeeId: employee._id,
          date: row.date,
          time: row.time,
          punchType: row.punchType,
        },
        {
          $setOnInsert: {
            biometricId: employee.biometricId ?? row.biometricId,
            employeeId: employee._id,
            date: row.date,
            time: row.time,
            punchType: row.punchType,
            punchAt,
            sourceFile: fileName,
            importId,
          },
        },
        { upsert: true }
      );

      if (result.upsertedCount > 0) {
        importedRows += 1;
        const key = `${employee._id.toString()}|${row.date}`;
        touchedPairs.add(key);
        touchedPairMeta.set(key, { employee, date: row.date });
      } else {
        duplicateRows += 1;
        errors.push({
          row: row.row,
          type: "DUPLICATE",
          message: `Punch already imported for ${employee.employeeCode} on ${row.date} at ${row.time} (${row.punchType})`,
        });
      }
    } catch (error) {
      const code = (error as { code?: number }).code;
      if (code === 11000) {
        duplicateRows += 1;
        errors.push({
          row: row.row,
          type: "DUPLICATE",
          message: `Punch already imported for ${employee.employeeCode} on ${row.date} at ${row.time} (${row.punchType})`,
        });
        continue;
      }
      throw error;
    }
  }

  // Rebuild daily attendance for every employee/date that received new punches.
  let attendanceUpdated = 0;
  for (const key of touchedPairs) {
    const meta = touchedPairMeta.get(key)!;
    const { employee, date } = meta;

    const punches = await BiometricPunchModel.find({
      employeeId: employee._id,
      date,
    })
      .sort({ time: 1, punchType: 1 })
      .lean();

    if (punches.length === 0) continue;

    const inPunches = punches.filter((p) => p.punchType === "IN");
    const outPunches = punches.filter((p) => p.punchType === "OUT");
    const checkInPunch = inPunches[0] ?? punches[0]!;
    const candidateOut = outPunches[outPunches.length - 1];
    const checkOutPunch =
      candidateOut && candidateOut.punchAt.getTime() > checkInPunch.punchAt.getTime()
        ? candidateOut
        : undefined;

    const metrics = computeAttendanceMetrics({
      checkInTime: checkInPunch.punchAt,
      checkOutTime: checkOutPunch?.punchAt,
      employee,
      timeZone: settings.timezone,
      gracePeriodMinutes: settings.attendancePolicy.gracePeriodMinutes,
      halfDayThresholdMinutes: settings.attendancePolicy.halfDayThresholdMinutes,
      overtimeEnabled: settings.overtimePolicy.enabled,
      minOvertimeMinutes: settings.overtimePolicy.minOvertimeMinutes,
    });

    const setFields: Record<string, unknown> = {
      checkInTime: checkInPunch.punchAt,
      totalWorkingMinutes: metrics.totalWorkingMinutes,
      lateMinutes: metrics.lateMinutes,
      isLate: metrics.isLate,
      earlyDepartureMinutes: metrics.earlyDepartureMinutes,
      overtimeMinutes: metrics.overtimeMinutes,
      status: metrics.status,
      markedBy: "BIOMETRIC",
    };
    const unsetFields: Record<string, 1> = {};
    if (checkOutPunch) {
      setFields.checkOutTime = checkOutPunch.punchAt;
    } else {
      unsetFields.checkOutTime = 1;
    }

    const attendance = await AttendanceModel.findOneAndUpdate(
      { employeeId: employee._id, date },
      {
        $set: setFields,
        ...(Object.keys(unsetFields).length > 0 ? { $unset: unsetFields } : {}),
      },
      { upsert: true, new: true }
    );

    await syncOvertimeFromAttendance(attendance, employee);
    attendanceUpdated += 1;
  }

  const totalRows = dataRows.length;
  const summaryBase = {
    totalRows,
    importedRows,
    duplicateRows,
    invalidRows,
    unmatchedRows,
    attendanceUpdated,
  };

  await BiometricImportModel.create({
    _id: importId,
    fileName,
    uploadedBy: actor.userId,
    ...summaryBase,
    rowErrors: errors.slice(0, MAX_STORED_ERRORS),
  });

  await recordAuditLog({
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "BIOMETRIC_CSV_IMPORTED",
    resourceType: "biometric",
    resourceId: importId.toString(),
    newValue: { fileName, ...summaryBase },
    ipAddress: actor.ipAddress,
  });

  return {
    importId: importId.toString(),
    fileName,
    ...summaryBase,
    errors: errors.slice(0, MAX_RETURNED_ERRORS),
  };
}

export async function listBiometricImports(limit = 20) {
  return BiometricImportModel.find()
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(limit, 1), 100))
    .lean();
}

export async function listEmployeeBiometricPunches(
  employeeId: string,
  dateFrom?: string,
  dateTo?: string
) {
  const filter: Record<string, unknown> = { employeeId };
  if (dateFrom || dateTo) {
    filter.date = {
      ...(dateFrom ? { $gte: dateFrom } : {}),
      ...(dateTo ? { $lte: dateTo } : {}),
    };
  }
  return BiometricPunchModel.find(filter)
    .sort({ date: -1, time: -1 })
    .limit(200)
    .lean();
}
