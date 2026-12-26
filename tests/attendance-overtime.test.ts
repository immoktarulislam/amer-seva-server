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
    // Asia/Dhaka is UTC+6: 09:05 local = 03:05 UTC
    const checkInTime = new Date("2026-11-10T03:05:00.000Z");
    const attWithoutConsent = await performCheckIn(
      alice.employee,
      { location: { lat: 23.81, lng: 90.41 } },
      checkInTime
    );
    expect(attWithoutConsent.checkInLocation).toBeUndefined();
    expect(attWithoutConsent.isLate).toBe(false); // within 15 min grace period
  });

  it("tracks late arrivals, overtime generation, and admin overtime approval", async () => {
    // 09:30 local (03:30 UTC) -> 30 mins late (> 15 min grace)
    const checkInTime = new Date("2026-11-11T03:30:00.000Z");
    const att = await performCheckIn(alice.employee, {}, checkInTime);
    expect(att.isLate).toBe(true);
    expect(att.lateMinutes).toBe(30);

    // 19:30 local (13:30 UTC) -> 10 hours worked (600 mins) -> 120 mins overtime (> 30 min threshold)
    const checkOutTime = new Date("2026-11-11T13:30:00.000Z");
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
    const checkInTime = new Date("2026-11-12T03:00:00.000Z");
    const att = await performCheckIn(alice.employee, {}, checkInTime);

    // Worked 3 hours (180 mins < 240 threshold) -> HALF_DAY
    const checkOutTime = new Date("2026-11-12T06:00:00.000Z");
    const checkedOut = await performCheckOut(alice.employee, {}, checkOutTime);
    expect(checkedOut.status).toBe("HALF_DAY");

    // Employee requests correction to full day
    const corrReq = await alice.agent
      .post(`/api/attendance/${checkedOut._id}/correction`)
      .send({
        requestedCheckOut: "2026-11-12T12:00:00.000Z",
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
});
