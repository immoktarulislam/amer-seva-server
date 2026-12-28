import { getTimePartsInTimeZone } from "./date-time.js";

/**
 * Column order for the daily attendance summary CSV export.
 * One row represents one employee for one attendance date.
 */
export const ATTENDANCE_SUMMARY_CSV_HEADERS = [
  "employeeCode",
  "employeeName",
  "department",
  "designation",
  "date",
  "day",
  "shiftName",
  "shiftStart",
  "shiftEnd",
  "checkIn",
  "checkOut",
  "workedMinutes",
  "workedHours",
  "status",
  "isLate",
  "lateMinutes",
  "earlyDepartureMinutes",
  "overtimeMinutes",
] as const;

export type AttendanceSummaryCsvHeader =
  (typeof ATTENDANCE_SUMMARY_CSV_HEADERS)[number];

export type AttendanceSummaryCsvRow = Record<
  AttendanceSummaryCsvHeader,
  string | number | boolean
>;

export interface AttendanceSummarySource {
  date: string;
  checkInTime?: Date | string | null;
  checkOutTime?: Date | string | null;
  totalWorkingMinutes: number;
  lateMinutes: number;
  earlyDepartureMinutes: number;
  overtimeMinutes: number;
  isLate: boolean;
  status: string;
  employee?: {
    employeeCode?: string;
    fullName?: string;
    designation?: string;
    departmentId?: { name?: string } | string | null;
    shift?: {
      name?: string;
      startTime?: string;
      endTime?: string;
    } | null;
  } | null;
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function getDayLabelFromDateString(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  if (!year || !month || !day) return "";
  return DAY_LABELS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? "";
}

export function formatAttendanceTimeInTimeZone(
  value: Date | string | null | undefined,
  timeZone: string
): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const { hour, minute } = getTimePartsInTimeZone(date, timeZone);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function escapeCsvValue(value: string | number | boolean): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toAttendanceSummaryCsvRow(
  source: AttendanceSummarySource,
  timeZone: string
): AttendanceSummaryCsvRow {
  const employee = source.employee ?? {};
  const department =
    typeof employee.departmentId === "object" && employee.departmentId !== null
      ? employee.departmentId.name ?? ""
      : "";
  const shift = employee.shift ?? {};
  const workedMinutes = Math.max(0, Math.round(source.totalWorkingMinutes || 0));

  return {
    employeeCode: employee.employeeCode ?? "",
    employeeName: employee.fullName ?? "",
    department,
    designation: employee.designation ?? "",
    date: source.date,
    day: getDayLabelFromDateString(source.date),
    shiftName: shift.name ?? "",
    shiftStart: shift.startTime ?? "",
    shiftEnd: shift.endTime ?? "",
    checkIn: formatAttendanceTimeInTimeZone(source.checkInTime, timeZone),
    checkOut: formatAttendanceTimeInTimeZone(source.checkOutTime, timeZone),
    workedMinutes,
    workedHours: (workedMinutes / 60).toFixed(2),
    status: source.status,
    isLate: Boolean(source.isLate),
    lateMinutes: Math.max(0, Math.round(source.lateMinutes || 0)),
    earlyDepartureMinutes: Math.max(
      0,
      Math.round(source.earlyDepartureMinutes || 0)
    ),
    overtimeMinutes: Math.max(0, Math.round(source.overtimeMinutes || 0)),
  };
}

export function formatAttendanceSummaryCsv(
  rows: AttendanceSummaryCsvRow[]
): string {
  const lines = [ATTENDANCE_SUMMARY_CSV_HEADERS.join(",")];
  for (const row of rows) {
    lines.push(
      ATTENDANCE_SUMMARY_CSV_HEADERS.map((header) =>
        escapeCsvValue(row[header])
      ).join(",")
    );
  }
  return lines.join("\n");
}
