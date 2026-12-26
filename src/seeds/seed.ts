import { initAuth } from "../config/auth.js";
import { connectDatabase, disconnectDatabase } from "../config/db.js";
import {
  AnnouncementModel,
  AttendanceModel,
  BiometricImportModel,
  BiometricPunchModel,
  DepartmentModel,
  EmployeeModel,
  HolidayModel,
  LeaveRequestModel,
  OvertimeModel,
  PayrollModel,
  SalaryStructureModel,
  UserModel,
} from "../models/index.js";
import { createEmployeeWithAccount } from "../services/employee.service.js";
import { generateMonthlyPayroll } from "../services/payroll.service.js";
import { getOrCreateCompanySettings } from "../services/settings.service.js";
import { formatDateInTimeZone } from "../utils/date-time.js";

async function runSeed() {
  await connectDatabase();
  const auth = initAuth();
  const settings = await getOrCreateCompanySettings();

  console.log("[Seed] Clearing existing collections...");
  await Promise.all([
    AnnouncementModel.deleteMany({}),
    AttendanceModel.deleteMany({}),
    BiometricImportModel.deleteMany({}),
    BiometricPunchModel.deleteMany({}),
    DepartmentModel.deleteMany({}),
    EmployeeModel.deleteMany({}),
    HolidayModel.deleteMany({}),
    LeaveRequestModel.deleteMany({}),
    OvertimeModel.deleteMany({}),
    PayrollModel.deleteMany({}),
    SalaryStructureModel.deleteMany({}),
    UserModel.deleteMany({}),
  ]);

  // Also clear Better Auth sessions/accounts
  const db = (await import("../config/db.js")).getNativeDb();
  await Promise.all([
    db.collection("session").deleteMany({}),
    db.collection("account").deleteMany({}),
    db.collection("verification").deleteMany({}),
  ]);

  console.log("[Seed] Creating departments...");
  const [engDept, hrDept, finDept, designDept] = await DepartmentModel.insertMany([
    { name: "Engineering", code: "ENG", description: "Software & Platform Engineering" },
    { name: "Human Resources", code: "HR", description: "People Operations & Talent" },
    { name: "Finance & Operations", code: "FIN", description: "Payroll, Accounting & Ops" },
    { name: "Product & Design", code: "DES", description: "Product Management & UX" },
  ]);

  console.log("[Seed] Creating Super Admin account...");
  const adminSignUp = await auth.api.signUpEmail({
    body: {
      name: "Aarav Rahman",
      email: "admin@smartworkforce.io",
      password: "Admin@12345",
    },
  });

  const superAdminEmployee = await EmployeeModel.create({
    userId: adminSignUp.user.id,
    employeeCode: "SW-1001",
    biometricId: "BIO-1001",
    fullName: "Aarav Rahman",
    email: "admin@smartworkforce.io",
    phone: "+1-555-0101",
    address: { city: "Dhaka", country: "Bangladesh" },
    designation: "Chief Technology & People Officer",
    departmentId: engDept!._id,
    joiningDate: new Date("2024-01-15"),
    employmentStatus: "ACTIVE",
    locationConsent: { granted: true, grantedAt: new Date() },
  });

  await UserModel.findByIdAndUpdate(adminSignUp.user.id, {
    role: "SUPER_ADMIN",
    employeeId: superAdminEmployee._id.toString(),
    isActive: true,
    emailVerified: true,
  });

  await SalaryStructureModel.create({
    employeeId: superAdminEmployee._id,
    basicMonthlySalary: 8500,
    allowances: [{ title: "Executive Housing", amount: 1200 }],
    fixedDeductions: [{ title: "Income Tax", amount: 650 }],
    bankInfo: {
      bankName: "Standard Chartered",
      accountHolderName: "Aarav Rahman",
      accountNumber: "100234890123",
      routingOrIfsc: "SCBL001",
      paymentMethod: "BANK_TRANSFER",
    },
    isActive: true,
    updatedBy: adminSignUp.user.id,
  });

  const actor = { userId: adminSignUp.user.id, role: "SUPER_ADMIN" as const };

  console.log("[Seed] Creating HR Admin & Demo Employees...");
  const hrEmployee = await createEmployeeWithAccount(
    {
      employeeCode: "SW-1002",
      biometricId: "BIO-1002",
      fullName: "Nadia Karim",
      email: "hr@smartworkforce.io",
      password: "HrAdmin@12345",
      role: "HR_ADMIN",
      phone: "+1-555-0102",
      address: { city: "Dhaka", country: "Bangladesh" },
      designation: "HR Manager",
      departmentId: hrDept!._id.toString(),
      joiningDate: new Date("2024-03-01"),
      employmentStatus: "ACTIVE",
      basicMonthlySalary: 5200,
      allowances: [{ title: "Medical Allowance", amount: 300 }],
      bankInfo: {
        bankName: "City Bank",
        accountHolderName: "Nadia Karim",
        accountNumber: "220198445511",
        routingOrIfsc: "CITY002",
        paymentMethod: "BANK_TRANSFER",
      },
    },
    actor
  );

  const alice = await createEmployeeWithAccount(
    {
      employeeCode: "SW-1003",
      biometricId: "BIO-1003",
      fullName: "Alice Johnson",
      email: "alice@smartworkforce.io",
      password: "Employee@12345",
      role: "EMPLOYEE",
      phone: "+1-555-0103",
      address: { city: "Dhaka", country: "Bangladesh" },
      designation: "Senior Software Engineer",
      departmentId: engDept!._id.toString(),
      joiningDate: new Date("2024-06-10"),
      employmentStatus: "ACTIVE",
      basicMonthlySalary: 4500,
      allowances: [
        { title: "Transport Allowance", amount: 250 },
        { title: "Internet Stipend", amount: 100 },
      ],
      bankInfo: {
        bankName: "HSBC",
        accountHolderName: "Alice Johnson",
        accountNumber: "998877665544",
        routingOrIfsc: "HSBC009",
        paymentMethod: "BANK_TRANSFER",
      },
    },
    actor
  );

  const bob = await createEmployeeWithAccount(
    {
      employeeCode: "SW-1004",
      biometricId: "BIO-1004",
      fullName: "Bob Martinez",
      email: "bob@smartworkforce.io",
      password: "Employee@12345",
      role: "EMPLOYEE",
      phone: "+1-555-0104",
      address: { city: "Dhaka", country: "Bangladesh" },
      designation: "UI/UX Product Designer",
      departmentId: designDept!._id.toString(),
      joiningDate: new Date("2025-01-10"),
      employmentStatus: "ACTIVE",
      basicMonthlySalary: 3600,
      allowances: [{ title: "Design Tools Allowance", amount: 150 }],
      bankInfo: {
        bankName: "BRAC Bank",
        accountHolderName: "Bob Martinez",
        accountNumber: "445566778899",
        routingOrIfsc: "BRAC012",
        paymentMethod: "BANK_TRANSFER",
      },
    },
    actor
  );

  const charlie = await createEmployeeWithAccount(
    {
      employeeCode: "SW-1005",
      biometricId: "BIO-1005",
      fullName: "Charlie Chen",
      email: "charlie@smartworkforce.io",
      password: "Employee@12345",
      role: "EMPLOYEE",
      phone: "+1-555-0105",
      address: { city: "Dhaka", country: "Bangladesh" },
      designation: "Financial Analyst",
      departmentId: finDept!._id.toString(),
      joiningDate: new Date("2025-02-01"),
      employmentStatus: "ACTIVE",
      basicMonthlySalary: 3900,
      allowances: [{ title: "Meal Allowance", amount: 200 }],
      bankInfo: {
        bankName: "Eastern Bank",
        accountHolderName: "Charlie Chen",
        accountNumber: "112233445566",
        routingOrIfsc: "EBL004",
        paymentMethod: "BANK_TRANSFER",
      },
    },
    actor
  );

  // Grant consent on Alice for demo map marker
  await EmployeeModel.findByIdAndUpdate(alice._id, {
    locationConsent: { granted: true, grantedAt: new Date() },
  });

  const now = new Date();
  const year = now.getUTCFullYear();

  console.log("[Seed] Creating holidays & announcements...");
  await HolidayModel.insertMany([
    {
      name: "New Year's Day",
      date: `${year}-01-01`,
      year,
      type: "NATIONAL",
      isPaid: true,
      description: "Public holiday",
    },
    {
      name: "Company Foundation Day",
      date: `${year}-05-15`,
      year,
      type: "COMPANY",
      isPaid: true,
      description: "Annual amer-porichoi celebration",
    },
    {
      name: "Victory Day",
      date: `${year}-12-16`,
      year,
      type: "NATIONAL",
      isPaid: true,
      description: "National holiday",
    },
    {
      name: "Year-End Optional Holiday",
      date: `${year}-12-31`,
      year,
      type: "OPTIONAL",
      isPaid: true,
      description: "Optional float holiday",
    },
  ]);

  await AnnouncementModel.insertMany([
    {
      title: "Welcome to amer-porichoi HRMS",
      content:
        "Please remember to check in via the Employee Self-Service portal at the start of your shift and review the holiday calendar for upcoming dates.",
      priority: "IMPORTANT",
      isPinned: true,
      createdBy: adminSignUp.user.id,
    },
    {
      title: "Monthly Payroll Cut-off Reminder",
      content:
        "Submit any attendance correction or overtime approval requests before the 28th of each month.",
      priority: "NORMAL",
      isPinned: false,
      createdBy: hrEmployee.userId,
    },
  ]);

  console.log("[Seed] Creating recent attendance & overtime samples...");
  const employees = [superAdminEmployee, hrEmployee, alice, bob, charlie];
  for (let offset = 1; offset <= 7; offset += 1) {
    const d = new Date(Date.now() - offset * 86400_000);
    const dateStr = formatDateInTimeZone(d, settings.timezone);
    const day = d.getUTCDay();
    if (day === 0 || day === 6) continue;

    for (const emp of employees) {
      const checkIn = new Date(`${dateStr}T03:05:00.000Z`);
      const isAliceOt = emp._id.toString() === alice._id.toString() && offset === 2;
      const checkOut = new Date(
        `${dateStr}T${isAliceOt ? "13:30" : "12:00"}:00.000Z`
      );
      const isBobLate = emp._id.toString() === bob._id.toString() && offset === 1;
      const actualCheckIn = isBobLate
        ? new Date(`${dateStr}T03:35:00.000Z`)
        : checkIn;

      const att = await AttendanceModel.create({
        employeeId: emp._id,
        date: dateStr,
        checkInTime: actualCheckIn,
        checkOutTime: checkOut,
        totalWorkingMinutes: isAliceOt ? 625 : isBobLate ? 505 : 535,
        lateMinutes: isBobLate ? 35 : 0,
        isLate: isBobLate,
        earlyDepartureMinutes: 0,
        overtimeMinutes: isAliceOt ? 145 : 0,
        status: "PRESENT",
        markedBy: "SELF",
        checkInLocation:
          emp._id.toString() === alice._id.toString()
            ? {
                lat: 23.8103,
                lng: 90.4125,
                accuracy: 15,
                address: "HQ Office, Dhaka",
                consentVerified: true,
              }
            : undefined,
      });

      if (isAliceOt) {
        await OvertimeModel.create({
          employeeId: emp._id,
          attendanceId: att._id,
          date: dateStr,
          calculatedMinutes: 145,
          approvedMinutes: 120,
          hourlyRateSnapshot: 18.75,
          rateMultiplier: 1.5,
          amount: 56.25,
          status: "APPROVED",
          reviewedBy: adminSignUp.user.id,
          reviewedAt: new Date(),
        });
      }
    }
  }

  // Generate sample payroll for previous month
  const prevMonthDate = new Date(Date.UTC(year, now.getUTCMonth() - 1, 1));
  await generateMonthlyPayroll(
    {
      month: prevMonthDate.getUTCMonth() + 1,
      year: prevMonthDate.getUTCFullYear(),
      calculationMethod: "PRESENT_DAY",
    },
    actor
  );

  console.log("[Seed] Completed successfully!");
  console.log("Demo Credentials:");
  console.log("  Super Admin : admin@smartworkforce.io / Admin@12345");
  console.log("  HR Admin    : hr@smartworkforce.io    / HrAdmin@12345");
  console.log("  Employee 1  : alice@smartworkforce.io / Employee@12345");
  console.log("  Employee 2  : bob@smartworkforce.io   / Employee@12345");

  await disconnectDatabase();
}

runSeed().catch(async (error) => {
  console.error("[Seed] Error:", error);
  await disconnectDatabase();
  process.exit(1);
});
