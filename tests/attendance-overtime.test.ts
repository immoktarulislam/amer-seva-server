import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OvertimeModel } from "../src/models/overtime.model.js";
import { performCheckIn, performCheckOut } from "../src/services/attendance.service.js";
import {
  createAuthenticatedAgent,
  createTestDepartment,
  setupTestEnv,
  teardownTestEnv,
} from "./setup.js";

describe("Attendance, Location Consent & Overtime Engine", () => {
  let app: Awaited<ReturnType<typeof setupTestEnv>>;
  let admin: Awaited<ReturnType<typeof createAuthenticatedAgent>>;
  let alice: Awaited<ReturnType<typeof createAuthenticatedAgent>>;

  beforeAll(async () => {
    app = await setupTestEnv();
    const dept = await createTestDepartment("Ops", "OPS");

    admin = await createAuthenticatedAgent(app, {
      email: "admin-att@test.io",
      password: "Password@123",
      name: "Admin Att",
      role: "SUPER_ADMIN",
      employeeCode: "SW-8001",
      departmentId: dept._id.toString(),
      basicMonthlySalary: 6000,
    });

    alice = await createAuthenticatedAgent(app, {
      email: "alice-att@test.io",
      password: "Password@123",
      name: "Alice Att",
      role: "EMPLOYEE",
      employeeCode: "SW-8002",
      departmentId: dept._id.toString(),
      basicMonthlySalary: 4800,
    });
  });

  afterAll(async () => {
    await teardownTestEnv();
  });

  it("ignores check-in GPS coordinates unless employee explicitly granted locationConsent", async () => {
    // Asia/Kolkata is UTC+5:30: 09:05 local = 03:35 UTC
    const checkInTime = new Date("2026-11-10T03:35:00.000Z");
    const attWithoutConsent = await performCheckIn(
      alice.employee,
      { location: { lat: 23.81, lng: 90.41 } },
      checkInTime
    );
    expect(attWithoutConsent.checkInLocation).toBeUndefined();
    expect(attWithoutConsent.isLate).toBe(false); // within 15 min grace period
  });

  it("tracks late arrivals, overtime generation, and admin overtime approval", async () => {
    // 09:30 IST (04:00 UTC) -> 30 mins late (> 15 min grace)
    const checkInTime = new Date("2026-11-11T04:00:00.000Z");
    const att = await performCheckIn(alice.employee, {}, checkInTime);
    expect(att.isLate).toBe(true);
    expect(att.lateMinutes).toBe(30);

    // 19:30 IST (14:00 UTC) -> 10 hours worked (600 mins) -> 120 mins overtime (> 30 min threshold)
    const checkOutTime = new Date("2026-11-11T14:00:00.000Z");
    const checkedOut = await performCheckOut(alice.employee, {}, checkOutTime);
    expect(checkedOut.totalWorkingMinutes).toBe(600);
    expect(checkedOut.overtimeMinutes).toBe(120);
    expect(checkedOut.status).toBe("PRESENT");

    const otRecord = await OvertimeModel.findOne({ attendanceId: checkedOut._id });
    expect(otRecord).not.toBeNull();
    expect(otRecord!.status).toBe("PENDING");
    expect(otRecord!.calculatedMinutes).toBe(120);

    // Employee cannot approve own overtime
    const forbiddenApprove = await alice.agent
      .patch(`/api/overtime/${otRecord!._id}/review`)
      .send({ decision: "APPROVED" });
    expect(forbiddenApprove.status).toBe(403);

    // Admin approves overtime
    const approveRes = await admin.agent
      .patch(`/api/overtime/${otRecord!._id}/review`)
      .send({ decision: "APPROVED", approvedMinutes: 120, rateMultiplier: 1.5 });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.status).toBe("APPROVED");
    // 4800 / 30 / 8 = $20/hr * 2 hrs * 1.5 = $60
    expect(approveRes.body.data.amount).toBe(60);
  });

  it("marks short working duration as HALF_DAY and supports correction workflow", async () => {
    const checkInTime = new Date("2026-11-12T03:30:00.000Z");
    const att = await performCheckIn(alice.employee, {}, checkInTime);

    // Worked 3 hours (180 mins < 240 threshold) -> HALF_DAY
    const checkOutTime = new Date("2026-11-12T06:30:00.000Z");
    const checkedOut = await performCheckOut(alice.employee, {}, checkOutTime);
    expect(checkedOut.status).toBe("HALF_DAY");

    // Employee requests correction to full day
    const corrReq = await alice.agent
      .post(`/api/attendance/${checkedOut._id}/correction`)
      .send({
        requestedCheckOut: "2026-11-12T12:30:00.000Z",
        reason: "Forgot to check out before leaving office",
      });
    expect(corrReq.status).toBe(200);
    expect(corrReq.body.data.correction.status).toBe("PENDING");

    // Admin approves correction -> status recalculated to PRESENT
    const corrApprove = await admin.agent
      .patch(`/api/attendance/${checkedOut._id}/correction/review`)
      .send({ decision: "APPROVED", reviewNote: "Verified with security desk" });
    expect(corrApprove.status).toBe(200);
    expect(corrApprove.body.data.status).toBe("PRESENT");
    expect(corrApprove.body.data.totalWorkingMinutes).toBe(540);
  });

  it("marks Saturday duty under 6 hours as late, and accepts 6-7 hour duty", async () => {
    // Saturday 2026-11-14: 09:00-14:00 IST (03:30-08:30 UTC) => 5h worked (< 6h) -> late
    const shortCheckIn = new Date("2026-11-14T03:30:00.000Z");
    await performCheckIn(alice.employee, {}, shortCheckIn);
    const shortDay = await performCheckOut(
      alice.employee,
      {},
      new Date("2026-11-14T08:30:00.000Z")
    );
    expect(shortDay.totalWorkingMinutes).toBe(300);
    expect(shortDay.isLate).toBe(true);
    expect(shortDay.lateMinutes).toBe(60);
    expect(shortDay.status).toBe("PRESENT");

    // Saturday 2026-11-21: 09:00-15:00 IST (03:30-09:30 UTC) => 6h worked -> not late
    await performCheckIn(
      alice.employee,
      {},
      new Date("2026-11-21T03:30:00.000Z")
    );
    const fullDay = await performCheckOut(
      alice.employee,
      {},
      new Date("2026-11-21T09:30:00.000Z")
    );
    expect(fullDay.totalWorkingMinutes).toBe(360);
    expect(fullDay.isLate).toBe(false);
    expect(fullDay.lateMinutes).toBe(0);
    expect(fullDay.overtimeMinutes).toBe(0);
  });

  it("assigns 10:00-18:00 default shift and 11:00-19:00 designer shift", async () => {
    const dept = await createTestDepartment("Studio Design", "STUDIO");

    const designerRes = await admin.agent.post("/api/employees").send({
      fullName: "Designer Test",
      email: "designer-shift@test.io",
      phone: "+91-98300-000901",
      designation: "Fashion Designer",
      departmentId: dept._id.toString(),
      joiningDate: "2026-01-01",
    });
    expect(designerRes.status).toBe(201);
    expect(designerRes.body.data.shift).toMatchObject({
      name: "Designer Shift",
      startTime: "11:00",
      endTime: "19:00",
      workingHoursPerDay: 8,
    });
    expect(designerRes.body.data.weeklyOffDays).toEqual([0]);

    const processorRes = await admin.agent.post("/api/employees").send({
      fullName: "Processor Test",
      email: "processor-shift@test.io",
      phone: "+91-98300-000902",
      designation: "Processor / Production Management",
      departmentId: dept._id.toString(),
      joiningDate: "2026-01-01",
    });
    expect(processorRes.status).toBe(201);
    expect(processorRes.body.data.shift).toMatchObject({
      name: "General Shift",
      startTime: "10:00",
      endTime: "18:00",
      workingHoursPerDay: 8,
    });
    expect(processorRes.body.data.weeklyOffDays).toEqual([0]);
  });
});
