import { describe, expect, it } from "vitest";
import type { IEmployee } from "../src/models/employee.model.js";
import {
  DEC_2026_ATTENDANCE_DATES,
  getDec2026AttendanceTimes,
  type Dec2026AttendanceDate,
} from "../src/seeds/attendance-dec-2026.js";
import { computeAttendanceMetrics } from "../src/services/attendance.service.js";
import {
  ATTENDANCE_SUMMARY_CSV_HEADERS,
  formatAttendanceSummaryCsv,
  toAttendanceSummaryCsvRow,
  type AttendanceSummarySource,
} from "../src/utils/attendance-csv.js";

const TIME_ZONE = "Asia/Kolkata";

function makeEmployee(employeeCode: string, startTime: string, endTime: string) {
  return {
    employeeCode,
    shift: {
      name: "General Shift",
      startTime,
      endTime,
      workingHoursPerDay: 8,
    },
  } as unknown as IEmployee;
}

function metricsFor(employee: IEmployee, dateStr: Dec2026AttendanceDate) {
  const { checkInTime, checkOutTime } = getDec2026AttendanceTimes(
    employee,
    dateStr,
    TIME_ZONE
  );
  return {
    checkInTime,
    checkOutTime,
    ...computeAttendanceMetrics({
      checkInTime,
      checkOutTime,
      employee,
      timeZone: TIME_ZONE,
      gracePeriodMinutes: 15,
      halfDayThresholdMinutes: 240,
      overtimeEnabled: true,
      minOvertimeMinutes: 30,
    }),
  };
}

describe("December 1-5, 2026 project attendance", () => {
  it("covers Tuesday December 1 through Saturday December 5", () => {
    expect([...DEC_2026_ATTENDANCE_DATES]).toEqual([
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
    ]);
  });

  it("follows the 10:00-18:00 default shift on weekdays", () => {
    const regular = makeEmployee("AP-1001", "10:00", "18:00");
    const result = metricsFor(regular, "2026-12-01");

    expect(result.checkInTime.toISOString()).toBe("2026-12-01T04:28:00.000Z");
    expect(result.checkOutTime.toISOString()).toBe("2026-12-01T12:32:00.000Z");
    expect(result.totalWorkingMinutes).toBe(484);
    expect(result.isLate).toBe(false);
    expect(result.lateMinutes).toBe(0);
    expect(result.earlyDepartureMinutes).toBe(0);
    expect(result.overtimeMinutes).toBe(0);
    expect(result.status).toBe("PRESENT");
  });

  it("follows the 11:00-19:00 designer shift on weekdays", () => {
    const designer = makeEmployee("AP-1019", "11:00", "19:00");
    const result = metricsFor(designer, "2026-12-01");

    expect(result.checkInTime.toISOString()).toBe("2026-12-01T05:28:00.000Z");
    expect(result.checkOutTime.toISOString()).toBe("2026-12-01T13:32:00.000Z");
    expect(result.totalWorkingMinutes).toBe(484);
    expect(result.isLate).toBe(false);
    expect(result.overtimeMinutes).toBe(0);
    expect(result.status).toBe("PRESENT");
  });

  it("records Amit's 35 minute late arrival on Wednesday December 2", () => {
    const amit = makeEmployee("AP-1004", "10:00", "18:00");
    const result = metricsFor(amit, "2026-12-02");

    expect(result.checkInTime.toISOString()).toBe("2026-12-02T05:05:00.000Z");
    expect(result.totalWorkingMinutes).toBe(447);
    expect(result.isLate).toBe(true);
    expect(result.lateMinutes).toBe(35);
    expect(result.status).toBe("PRESENT");
  });

  it("uses 6 hour Saturday duty for regular and designer staff on December 5", () => {
    const regular = makeEmployee("AP-1001", "10:00", "18:00");
    const regularSaturday = metricsFor(regular, "2026-12-05");
    expect(regularSaturday.totalWorkingMinutes).toBe(364);
    expect(regularSaturday.isLate).toBe(false);
    expect(regularSaturday.earlyDepartureMinutes).toBe(0);
    expect(regularSaturday.overtimeMinutes).toBe(0);

    const designer = makeEmployee("AP-1019", "11:00", "19:00");
    const designerSaturday = metricsFor(designer, "2026-12-05");
    expect(designerSaturday.checkInTime.toISOString()).toBe(
      "2026-12-05T05:28:00.000Z"
    );
    expect(designerSaturday.checkOutTime.toISOString()).toBe(
      "2026-12-05T11:32:00.000Z"
    );
    expect(designerSaturday.totalWorkingMinutes).toBe(364);
    expect(designerSaturday.isLate).toBe(false);
    expect(designerSaturday.overtimeMinutes).toBe(0);
  });

  it("marks Sajahan's 5h30m Saturday duty as late", () => {
    const sajahan = makeEmployee("AP-1008", "10:00", "18:00");
    const result = metricsFor(sajahan, "2026-12-05");

    expect(result.checkInTime.toISOString()).toBe("2026-12-05T04:30:00.000Z");
    expect(result.checkOutTime.toISOString()).toBe("2026-12-05T10:00:00.000Z");
    expect(result.totalWorkingMinutes).toBe(330);
    expect(result.isLate).toBe(true);
    expect(result.lateMinutes).toBe(30);
    expect(result.earlyDepartureMinutes).toBe(30);
    expect(result.status).toBe("PRESENT");
  });
});

describe("Attendance summary CSV formatter", () => {
  it("builds a daily summary row in the company timezone", () => {
    const source: AttendanceSummarySource = {
      date: "2026-12-02",
      checkInTime: new Date("2026-12-02T05:05:00.000Z"),
      checkOutTime: new Date("2026-12-02T12:32:00.000Z"),
      totalWorkingMinutes: 447,
      lateMinutes: 35,
      earlyDepartureMinutes: 0,
      overtimeMinutes: 0,
      isLate: true,
      status: "PRESENT",
      employee: {
        employeeCode: "AP-1004",
        fullName: "Amit",
        designation: "Sketcher / Khaka Artist",
        departmentId: { name: "Khaka & Sketch Studio" },
        shift: {
          name: "General Shift",
          startTime: "10:00",
          endTime: "18:00",
        },
      },
    };

    const row = toAttendanceSummaryCsvRow(source, TIME_ZONE);
    expect(row).toMatchObject({
      employeeCode: "AP-1004",
      employeeName: "Amit",
      department: "Khaka & Sketch Studio",
      date: "2026-12-02",
      day: "Wed",
      checkIn: "10:35",
      checkOut: "18:02",
      workedMinutes: 447,
      workedHours: "7.45",
      status: "PRESENT",
      isLate: true,
      lateMinutes: 35,
    });
  });

  it("formats the header row and escapes commas/quotes", () => {
    const row = toAttendanceSummaryCsvRow(
      {
        date: "2026-12-02",
        checkInTime: new Date("2026-12-02T05:05:00.000Z"),
        checkOutTime: new Date("2026-12-02T12:32:00.000Z"),
        totalWorkingMinutes: 447,
        lateMinutes: 35,
        earlyDepartureMinutes: 0,
        overtimeMinutes: 0,
        isLate: true,
        status: "PRESENT",
        employee: {
          employeeCode: "AP-1004",
          fullName: 'Amit, "Ace"',
          designation: "Sketcher / Khaka Artist",
          departmentId: { name: "Khaka & Sketch Studio" },
          shift: { name: "General Shift", startTime: "10:00", endTime: "18:00" },
        },
      },
      TIME_ZONE
    );

    const csv = formatAttendanceSummaryCsv([row]);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(ATTENDANCE_SUMMARY_CSV_HEADERS.join(","));
    expect(lines[1]).toContain(
      'AP-1004,"Amit, ""Ace""",Khaka & Sketch Studio,Sketcher / Khaka Artist,2026-12-02,Wed,General Shift,10:00,18:00,10:35,18:02,447,7.45,PRESENT,true,35,0,0'
    );
    expect(formatAttendanceSummaryCsv([])).toBe(
      ATTENDANCE_SUMMARY_CSV_HEADERS.join(",")
    );
  });
});
