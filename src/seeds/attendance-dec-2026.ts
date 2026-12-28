import {
  parseHHMMToMinutes,
  zonedDateTimeToUtc,
} from "../utils/date-time.js";

export const DEC_2026_ATTENDANCE_DATES = [
  "2026-12-01",
  "2026-12-02",
  "2026-12-03",
  "2026-12-04",
  "2026-12-05",
] as const;

export type Dec2026AttendanceDate =
  (typeof DEC_2026_ATTENDANCE_DATES)[number];

export interface Dec2026AttendanceEmployee {
  employeeCode: string;
  shift: {
    startTime: string;
    endTime: string;
  };
}

function minutesToHHMM(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(
    minutes % 60
  ).padStart(2, "0")}`;
}

/**
 * Planned wall-clock times for the December 1-5, 2026 project attendance.
 *
 * - Tuesday-Friday follow each employee's shift (10:00-18:00 default,
 *   11:00-19:00 for designers), with a 2-minute buffer around shift times.
 * - Saturday December 5 is a 6-hour duty day: 10:00-16:00 default and
 *   11:00-17:00 for designers.
 * - Demo exceptions:
 *   - AP-1004 (Amit) arrives 35 minutes late on Wednesday December 2.
 *   - AP-1008 (Sajahan) works 5h30m on Saturday December 5, which is under
 *     the 6-hour Saturday minimum and is therefore marked late.
 */
export function getDec2026AttendanceTimes(
  employee: Dec2026AttendanceEmployee,
  dateStr: Dec2026AttendanceDate,
  timeZone: string
): { checkInTime: Date; checkOutTime: Date } {
  const shiftStart = parseHHMMToMinutes(employee.shift.startTime);
  const shiftEnd = parseHHMMToMinutes(employee.shift.endTime);
  const isSaturday = dateStr === "2026-12-05";

  let checkInMinute = shiftStart - 2;
  let checkOutMinute = isSaturday ? shiftStart + 362 : shiftEnd + 2;

  if (employee.employeeCode === "AP-1004" && dateStr === "2026-12-02") {
    checkInMinute = shiftStart + 35;
    checkOutMinute = shiftEnd + 2;
  }

  if (employee.employeeCode === "AP-1008" && dateStr === "2026-12-05") {
    checkInMinute = shiftStart;
    // 5h30m duty: 30 minutes short of the 6-hour Saturday minimum.
    checkOutMinute = shiftStart + 330;
  }

  return {
    checkInTime: zonedDateTimeToUtc(
      dateStr,
      minutesToHHMM(checkInMinute),
      timeZone
    ),
    checkOutTime: zonedDateTimeToUtc(
      dateStr,
      minutesToHHMM(checkOutMinute),
      timeZone
    ),
  };
}
