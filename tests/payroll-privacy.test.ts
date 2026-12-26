import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AttendanceModel } from "../src/models/attendance.model.js";
import { CompanySettingsModel } from "../src/models/company-settings.model.js";
import { HolidayModel } from "../src/models/holiday.model.js";
import { OvertimeModel } from "../src/models/overtime.model.js";
import { PayrollModel } from "../src/models/payroll.model.js";
import { calculateEmployeePayrollData } from "../src/services/payroll.service.js";
import { getMonthDateStrings } from "../src/utils/date-time.js";
import {
  createAuthenticatedAgent,
  createTestDepartment,
  setupTestEnv,
  teardownTestEnv,
} from "./setup.js";

describe("Payroll Engine (Method 1 & Method 2) & Strict Salary Privacy", () => {
  let app: Awaited<ReturnType<typeof setupTestEnv>>;
  let admin: Awaited<ReturnType<typeof createAuthenticatedAgent>>;
  let alice: Awaited<ReturnType<typeof createAuthenticatedAgent>>;
  let bob: Awaited<ReturnType<typeof createAuthenticatedAgent>>;

  beforeAll(async () => {
    app = await setupTestEnv();
    const dept = await createTestDepartment("Finance", "FIN");

    admin = await createAuthenticatedAgent(app, {
      email: "admin-pay@test.io",
      password: "Password@123",
      name: "Admin Pay",
      role: "SUPER_ADMIN",
      employeeCode: "SW-7001",
      departmentId: dept._id.toString(),
      basicMonthlySalary: 9000,
      bankAccountNumber: "999988887777",
    });

    alice = await createAuthenticatedAgent(app, {
      email: "alice-pay@test.io",
      password: "Password@123",
      name: "Alice Pay",
      role: "EMPLOYEE",
      employeeCode: "SW-7002",
      departmentId: dept._id.toString(),
      basicMonthlySalary: 3000, // Daily rate under FIXED_30 = $100/day
      bankAccountNumber: "111122223333",
    });

    bob = await createAuthenticatedAgent(app, {
      email: "bob-pay@test.io",
      password: "Password@123",
      name: "Bob Pay",
      role: "EMPLOYEE",
      employeeCode: "SW-7003",
      departmentId: dept._id.toString(),
      basicMonthlySalary: 6000,
      bankAccountNumber: "444455556666",
    });

    // Seed April 2026 (30 days) attendance for Alice:
    // Mark all weekdays present EXCEPT 2 absent days & 3 late arrivals
    const dates = getMonthDateStrings(2026, 4);
    let absentMarked = 0;
    let lateMarked = 0;

    for (const dateStr of dates) {
      const dow = new Date(`${dateStr}T00:00:00.000Z`).getUTCDay();
      if (dow === 0 || dow === 6) continue;

      if (absentMarked < 2) {
        await AttendanceModel.create({
          employeeId: alice.employee._id,
          date: dateStr,
          status: "ABSENT",
          markedBy: "SYSTEM",
        });
        absentMarked += 1;
        continue;
      }

      const isLate = lateMarked < 3;
      if (isLate) lateMarked += 1;

      await AttendanceModel.create({
        employeeId: alice.employee._id,
        date: dateStr,
        checkInTime: new Date(`${dateStr}T03:30:00.000Z`),
        checkOutTime: new Date(`${dateStr}T12:00:00.000Z`),
        totalWorkingMinutes: 510,
        lateMinutes: isLate ? 30 : 0,
        isLate,
        status: "PRESENT",
        markedBy: "SELF",
      });
    }

    // Add 1 approved overtime ($50) for Alice in April 2026
    const firstAtt = await AttendanceModel.findOne({
      employeeId: alice.employee._id,
      status: "PRESENT",
    });
    await OvertimeModel.create({
      employeeId: alice.employee._id,
      attendanceId: firstAtt!._id,
      date: firstAtt!.date,
      calculatedMinutes: 120,
      approvedMinutes: 120,
      hourlyRateSnapshot: 12.5,
      rateMultiplier: 2,
      amount: 50,
      status: "APPROVED",
    });

    await HolidayModel.create({
      name: "Spring Day",
      date: "2026-04-14",
      year: 2026,
      type: "COMPANY",
      isPaid: true,
    });
  });

  afterAll(async () => {
    await teardownTestEnv();
  });

  it("calculates Method 1 (PRESENT_DAY) accurately with overtime, allowances & fixed deductions", async () => {
    const result = await calculateEmployeePayrollData({
      employee: alice.employee,
      month: 4,
      year: 2026,
      method: "PRESENT_DAY",
    });

    // 30 calendar days, 2 absent days -> 28 payable days * $100/day = $2800
    expect(result.calculationMethod).toBe("PRESENT_DAY");
    expect(result.salarySnapshot.dailyRate).toBe(100);
    expect(result.attendanceSummary.absentDays).toBe(2);
    expect(result.attendanceSummary.payableDays).toBe(28);
    expect(result.earnings.attendanceSalary).toBe(2800);
    expect(result.earnings.overtimePay).toBe(50);
    expect(result.earnings.allowancesTotal).toBe(200);
    expect(result.earnings.grossEarnings).toBe(3050);
    expect(result.deductions.fixedDeductions).toBe(100);
    expect(result.netSalary).toBe(2950);
  });

  it("calculates Method 2 (LATE_DEDUCTION) accurately with configurable late penalty & absence deduction", async () => {
    await CompanySettingsModel.findOneAndUpdate(
      { singletonKey: "DEFAULT" },
      {
        $set: {
          "payrollPolicy.lateDeductionMode": "FIXED_PER_LATE",
          "payrollPolicy.latePenaltyAmount": 25,
          "payrollPolicy.deductForAbsence": true,
        },
      }
    );

    const result = await calculateEmployeePayrollData({
      employee: alice.employee,
      month: 4,
      year: 2026,
      method: "LATE_DEDUCTION",
    });

    // Base $3000 + OT $50 + Allowance $200 = $3250 gross
    // 3 lates * $25 = $75 late deduction
    // 2 absent * $100 = $200 absence deduction
    // Fixed deduction = $100 -> Total deductions = $375 -> Net = $2875
    expect(result.calculationMethod).toBe("LATE_DEDUCTION");
    expect(result.earnings.attendanceSalary).toBe(3000);
    expect(result.deductions.lateDeductions).toBe(75);
    expect(result.deductions.absenceDeductions).toBe(200);
    expect(result.deductions.totalDeductions).toBe(375);
    expect(result.netSalary).toBe(2875);
  });

  it("never exposes salary/bank data in employee directory and blocks cross-employee salary/payslip access", async () => {
    // Generate payroll for both Alice and Bob via Admin API
    const genRes = await admin.agent.post("/api/payroll/generate").send({
      month: 4,
      year: 2026,
      calculationMethod: "PRESENT_DAY",
    });
    expect(genRes.status).toBe(201);

    const bobPayroll = await PayrollModel.findOne({
      employeeId: bob.employee._id,
      month: 4,
      year: 2026,
    });
    const alicePayroll = await PayrollModel.findOne({
      employeeId: alice.employee._id,
      month: 4,
      year: 2026,
    });
    expect(bobPayroll).not.toBeNull();
    expect(alicePayroll).not.toBeNull();

    // 1. Public employee directory MUST NOT contain salary or bankInfo
    const dirRes = await alice.agent.get("/api/employees");
    expect(dirRes.status).toBe(200);
    const serializedDir = JSON.stringify(dirRes.body);
    expect(serializedDir).not.toContain("basicMonthlySalary");
    expect(serializedDir).not.toContain("444455556666");
    expect(serializedDir).not.toContain("999988887777");

    // 2. Alice CANNOT view Bob's salary structure endpoint
    const bobStructAttempt = await alice.agent.get(
      `/api/salary-structures/employee/${bob.employee._id}`
    );
    expect(bobStructAttempt.status).toBe(403);

    // 3. Alice CANNOT query all payrolls or spoof ?employeeId=bob
    const allPayrollAttempt = await alice.agent.get(
      `/api/payroll?employeeId=${bob.employee._id}`
    );
    expect(allPayrollAttempt.status).toBe(403);

    const myPayrollSpoofAttempt = await alice.agent.get(
      `/api/payroll/my?employeeId=${bob.employee._id}`
    );
    expect(myPayrollSpoofAttempt.status).toBe(200);
    // Must ONLY contain Alice's payroll, never Bob's!
    expect(
      myPayrollSpoofAttempt.body.data.every(
        (p: { employeeId: { _id: string } }) =>
          p.employeeId._id === alice.employee._id.toString()
      )
    ).toBe(true);

    // 4. Alice CANNOT view Bob's payroll by ID or download Bob's PDF payslip
    const bobPayrollAttempt = await alice.agent.get(
      `/api/payroll/${bobPayroll!._id}`
    );
    expect(bobPayrollAttempt.status).toBe(403);

    const bobPayslipAttempt = await alice.agent.get(
      `/api/payroll/${bobPayroll!._id}/payslip`
    );
    expect(bobPayslipAttempt.status).toBe(403);

    // 5. Alice CAN download her OWN PDF payslip
    const ownPayslipRes = await alice.agent.get(
      `/api/payroll/${alicePayroll!._id}/payslip`
    );
    expect(ownPayslipRes.status).toBe(200);
    expect(ownPayslipRes.headers["content-type"]).toContain("application/pdf");
  });
});
