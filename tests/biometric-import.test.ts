import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AttendanceModel } from "../src/models/attendance.model.js";
import {
  BiometricImportModel,
  BiometricPunchModel,
} from "../src/models/biometric.model.js";
import { CompanySettingsModel } from "../src/models/company-settings.model.js";
import { EmployeeModel } from "../src/models/employee.model.js";
import { OvertimeModel } from "../src/models/overtime.model.js";
import {
  createAuthenticatedAgent,
  createTestDepartment,
  setupTestEnv,
  teardownTestEnv,
} from "./setup.js";

describe("Biometric CSV Import & PDF ID Card", () => {
  let app: Awaited<ReturnType<typeof setupTestEnv>>;
  let admin: Awaited<ReturnType<typeof createAuthenticatedAgent>>;
  let alice: Awaited<ReturnType<typeof createAuthenticatedAgent>>;
  let bob: Awaited<ReturnType<typeof createAuthenticatedAgent>>;

  beforeAll(async () => {
    app = await setupTestEnv();
    const dept = await createTestDepartment("Operations", "OPS");

    admin = await createAuthenticatedAgent(app, {
      email: "admin-bio@test.io",
      password: "Password@123",
      name: "Admin Bio",
      role: "SUPER_ADMIN",
      employeeCode: "SW-8000",
      departmentId: dept._id.toString(),
    });

    alice = await createAuthenticatedAgent(app, {
      email: "alice-bio@test.io",
      password: "Password@123",
      name: "Alice Bio",
      role: "EMPLOYEE",
      employeeCode: "SW-8001",
      departmentId: dept._id.toString(),
      basicMonthlySalary: 3000,
    });

    bob = await createAuthenticatedAgent(app, {
      email: "bob-bio@test.io",
      password: "Password@123",
      name: "Bob Bio",
      role: "EMPLOYEE",
      employeeCode: "SW-8002",
      departmentId: dept._id.toString(),
      basicMonthlySalary: 3000,
    });

    await EmployeeModel.findByIdAndUpdate(alice.employee._id, {
      biometricId: "BIO-2001",
    });

    await CompanySettingsModel.findOneAndUpdate(
      { singletonKey: "DEFAULT" },
      {
        $set: {
          timezone: "Asia/Dhaka",
          "attendancePolicy.gracePeriodMinutes": 15,
          "attendancePolicy.halfDayThresholdMinutes": 240,
          "overtimePolicy.enabled": true,
          "overtimePolicy.minOvertimeMinutes": 30,
          "overtimePolicy.requireAdminApproval": true,
        },
      }
    );
  });

  afterAll(async () => {
    await teardownTestEnv();
  });

  it("restricts biometric import and ID card downloads by role/ownership", async () => {
    const employeeImport = await alice.agent
      .post("/api/biometric/import")
      .send({ csv: "biometricId,date,time,punchType\nBIO-2001,2026-05-04,09:00,IN" });
    expect(employeeImport.status).toBe(403);

    const ownCard = await alice.agent.get("/api/employees/me/id-card");
    expect(ownCard.status).toBe(200);
    expect(ownCard.headers["content-type"]).toContain("application/pdf");

    const ownCardById = await alice.agent.get(
      `/api/employees/${alice.employee._id}/id-card`
    );
    expect(ownCardById.status).toBe(200);

    const otherCard = await bob.agent.get(
      `/api/employees/${alice.employee._id}/id-card`
    );
    expect(otherCard.status).toBe(403);

    const adminCard = await admin.agent.get(
      `/api/employees/${alice.employee._id}/id-card`
    );
    expect(adminCard.status).toBe(200);
    expect(adminCard.headers["content-type"]).toContain("application/pdf");

    const templateRes = await admin.agent.get("/api/biometric/template");
    expect(templateRes.status).toBe(200);
    expect(templateRes.text).toContain("biometricId,date,time,punchType");
  });

  it("validates CSV headers and imports punches, building attendance & overtime", async () => {
    const missingHeader = await admin.agent.post("/api/biometric/import").send({
      csv: "biometricId,date\nBIO-2001,2026-05-04",
    });
    expect(missingHeader.status).toBe(400);

    const csv = [
      "biometricId,date,time,punchType",
      "BIO-2001,2026-05-04,09:10,IN",
      "BIO-2001,2026-05-04,19:00,OUT",
      "BIO-2001,2026-05-05,09:45,IN",
      "BIO-2001,2026-05-05,18:05,OUT",
      "BIO-9999,2026-05-05,09:00,IN",
      "BIO-2001,2026-05-06,25:00,IN",
      "BIO-2001,bad-date,09:00,IN",
    ].join("\n");

    const res = await admin.agent
      .post("/api/biometric/import")
      .send({ csv, fileName: "may-punches.csv" });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      fileName: "may-punches.csv",
      totalRows: 7,
      importedRows: 4,
      duplicateRows: 0,
      invalidRows: 2,
      unmatchedRows: 1,
      attendanceUpdated: 2,
    });
    expect(res.body.data.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "UNMATCHED" }),
        expect.objectContaining({ type: "INVALID" }),
      ])
    );

    // Punches stored & matched to Alice
    const punchCount = await BiometricPunchModel.countDocuments({
      employeeId: alice.employee._id,
    });
    expect(punchCount).toBe(4);

    // Day 1: 09:10 - 19:00 Asia/Dhaka (UTC+6) => 03:10 - 13:00 UTC; 10 min late is within grace
    const day1 = await AttendanceModel.findOne({
      employeeId: alice.employee._id,
      date: "2026-05-04",
    });
    expect(day1).not.toBeNull();
    expect(day1!.markedBy).toBe("BIOMETRIC");
    expect(day1!.checkInTime!.toISOString()).toBe("2026-05-04T03:10:00.000Z");
    expect(day1!.checkOutTime!.toISOString()).toBe("2026-05-04T13:00:00.000Z");
    expect(day1!.totalWorkingMinutes).toBe(590);
    expect(day1!.isLate).toBe(false);
    expect(day1!.lateMinutes).toBe(0);
    expect(day1!.overtimeMinutes).toBe(110);
    expect(day1!.status).toBe("PRESENT");

    // Day 2: 09:45 => 45 min late (> 15 grace); 18:05 => 500 worked, 20 OT (< 30 min minimum)
    const day2 = await AttendanceModel.findOne({
      employeeId: alice.employee._id,
      date: "2026-05-05",
    });
    expect(day2).not.toBeNull();
    expect(day2!.isLate).toBe(true);
    expect(day2!.lateMinutes).toBe(45);
    expect(day2!.totalWorkingMinutes).toBe(500);
    expect(day2!.overtimeMinutes).toBe(0);

    // Overtime record generated for Day 1 pending admin approval
    const overtime = await OvertimeModel.findOne({
      employeeId: alice.employee._id,
      date: "2026-05-04",
    });
    expect(overtime).not.toBeNull();
    expect(overtime!.calculatedMinutes).toBe(110);
    expect(overtime!.status).toBe("PENDING");

    const imports = await admin.agent.get("/api/biometric/imports");
    expect(imports.status).toBe(200);
    expect(imports.body.data).toHaveLength(1);
    expect(await BiometricImportModel.countDocuments()).toBe(1);
  });

  it("skips already-imported punches without creating duplicates", async () => {
    const csv = [
      "biometricId,date,time,punchType",
      "BIO-2001,2026-05-04,09:10,IN",
      "BIO-2001,2026-05-04,19:00,OUT",
      "BIO-2001,2026-05-05,09:45,IN",
      "BIO-2001,2026-05-05,18:05,OUT",
    ].join("\n");

    const res = await admin.agent.post("/api/biometric/import").send({ csv });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      totalRows: 4,
      importedRows: 0,
      duplicateRows: 4,
      invalidRows: 0,
      unmatchedRows: 0,
      attendanceUpdated: 0,
    });
    expect(res.body.data.errors.every((e: { type: string }) => e.type === "DUPLICATE")).toBe(true);

    expect(
      await BiometricPunchModel.countDocuments({ employeeId: alice.employee._id })
    ).toBe(4);
    expect(
      await AttendanceModel.countDocuments({
        employeeId: alice.employee._id,
        date: { $in: ["2026-05-04", "2026-05-05"] },
      })
    ).toBe(2);
  });

  it("handles duplicate rows inside a file and infers IN/OUT when punchType is omitted", async () => {
    const withDup = [
      "biometricId,date,time,punchType",
      "BIO-2001,2026-05-06,09:05,IN",
      "BIO-2001,2026-05-06,18:15,OUT",
      "BIO-2001,2026-05-06,09:05,IN",
    ].join("\n");
    const dupRes = await admin.agent.post("/api/biometric/import").send({ csv: withDup });
    expect(dupRes.status).toBe(201);
    expect(dupRes.body.data).toMatchObject({
      totalRows: 3,
      importedRows: 2,
      duplicateRows: 1,
      attendanceUpdated: 1,
    });

    const may6 = await AttendanceModel.findOne({
      employeeId: alice.employee._id,
      date: "2026-05-06",
    });
    expect(may6!.checkInTime!.toISOString()).toBe("2026-05-06T03:05:00.000Z");
    expect(may6!.checkOutTime!.toISOString()).toBe("2026-05-06T12:15:00.000Z");
    expect(may6!.totalWorkingMinutes).toBe(550);
    expect(may6!.overtimeMinutes).toBe(70);

    // No punchType column -> first punch of the day is IN, next is OUT
    const inferred = [
      "biometricId,date,time",
      "BIO-2001,2026-05-07,09:00",
      "BIO-2001,2026-05-07,18:00",
    ].join("\n");
    const inferredRes = await admin.agent.post("/api/biometric/import").send({ csv: inferred });
    expect(inferredRes.status).toBe(201);
    expect(inferredRes.body.data).toMatchObject({
      totalRows: 2,
      importedRows: 2,
      duplicateRows: 0,
      attendanceUpdated: 1,
    });

    const may7 = await AttendanceModel.findOne({
      employeeId: alice.employee._id,
      date: "2026-05-07",
    });
    expect(may7!.checkInTime!.toISOString()).toBe("2026-05-07T03:00:00.000Z");
    expect(may7!.checkOutTime!.toISOString()).toBe("2026-05-07T12:00:00.000Z");
    expect(may7!.totalWorkingMinutes).toBe(540);
    expect(may7!.overtimeMinutes).toBe(60);
  });
});
