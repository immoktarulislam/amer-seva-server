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
import {
  getDec2026AttendanceTimes,
  DEC_2026_ATTENDANCE_DATES,
} from "./attendance-dec-2026.js";
import { computeAttendanceMetrics } from "../services/attendance.service.js";
import { createEmployeeWithAccount } from "../services/employee.service.js";
import { generateMonthlyPayroll } from "../services/payroll.service.js";
import { getOrCreateCompanySettings } from "../services/settings.service.js";
import {
  formatDateInTimeZone,
  getDayOfWeekFromDateString,
  parseHHMMToMinutes,
  zonedDateTimeToUtc,
} from "../utils/date-time.js";

async function runSeed() {
  await connectDatabase();
  const auth = initAuth();
  const settings = await getOrCreateCompanySettings();

  settings.companyName = "amer-porichoi";
  settings.timezone = "Asia/Kolkata";
  settings.currency = "INR";
  settings.location.address = "Kolkata, West Bengal";
  settings.location.city = "Kolkata";
  settings.location.country = "India";
  settings.location.latitude = 22.5726;
  settings.location.longitude = 88.3639;
  settings.defaultShift.startTime = "10:00";
  settings.defaultShift.endTime = "18:00";
  settings.defaultShift.workingHoursPerDay = 8;
  settings.defaultShift.weeklyOffDays = [0];
  settings.payrollPolicy.latePenaltyAmount = 200;
  await settings.save();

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

  console.log("[Seed] Creating embroidery studio departments...");
  const [mgmtDept, khakaDept, embDept, prodDept, fashionDept, hrDept] =
    await DepartmentModel.insertMany([
    {
      name: "Management",
      code: "MGMT",
      description: "Founder's office & studio leadership",
    },
    {
      name: "Khaka & Sketch Studio",
      code: "KHAKA",
      description: "Sketchers, khaka artists & hand-drawn embroidery motif design",
    },
    {
      name: "Embroidery Production",
      code: "EMB",
      description: "Hand & machine embroidery production floor",
    },
    {
      name: "Production Management",
      code: "PROD",
      description: "Embroidery processors & production coordination",
    },
    {
      name: "Fashion Design & Merchandising",
      code: "FASHION",
      description: "Fashion collections, sampling & merchandising",
    },
    {
      name: "Human Resources & Admin",
      code: "HR",
      description: "People operations, payroll & studio administration",
    },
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
    employeeCode: "AP-1001",
    biometricId: "BIO-1001",
    fullName: "Aarav Rahman",
    email: "admin@smartworkforce.io",
    phone: "+91-98300-000101",
    address: { city: "Kolkata", state: "West Bengal", country: "India" },
    designation: "Founder & Managing Director",
    departmentId: mgmtDept!._id,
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
    basicMonthlySalary: 120000,
    allowances: [{ title: "Executive Housing", amount: 15000 }],
    fixedDeductions: [{ title: "Income Tax", amount: 8000 }],
    bankInfo: {
      bankName: "HDFC Bank",
      accountHolderName: "Aarav Rahman",
      accountNumber: "100234890123",
      routingOrIfsc: "HDFC0000123",
      paymentMethod: "BANK_TRANSFER",
    },
    isActive: true,
    updatedBy: adminSignUp.user.id,
  });

  const actor = { userId: adminSignUp.user.id, role: "SUPER_ADMIN" as const };

  console.log("[Seed] Creating HR Admin...");
  const hrEmployee = await createEmployeeWithAccount(
    {
      employeeCode: "AP-1002",
      biometricId: "BIO-1002",
      fullName: "Nadia Karim",
      email: "hr@smartworkforce.io",
      password: "HrAdmin@12345",
      role: "HR_ADMIN",
      phone: "+91-98300-000102",
      address: { city: "Kolkata", state: "West Bengal", country: "India" },
      designation: "HR & Admin Manager",
      departmentId: hrDept!._id.toString(),
      joiningDate: new Date("2024-03-01"),
      employmentStatus: "ACTIVE",
      basicMonthlySalary: 65000,
      allowances: [{ title: "Medical Allowance", amount: 4000 }],
      bankInfo: {
        bankName: "HDFC Bank",
        accountHolderName: "Nadia Karim",
        accountNumber: "220198445511",
        routingOrIfsc: "HDFC0000123",
        paymentMethod: "BANK_TRANSFER",
      },
    },
    actor
  );

  console.log("[Seed] Creating Khaka artists / sketchers...");
  const khakaArtistSeeds = [
    {
      fullName: "Kutub",
      email: "kutub@smartworkforce.io",
      employeeCode: "AP-1003",
      biometricId: "BIO-1003",
      phone: "+91-98300-000103",
      joiningDate: "2024-07-01",
      basicMonthlySalary: 45000,
      accountNumber: "220198445513",
    },
    {
      fullName: "Amit",
      email: "amit@smartworkforce.io",
      employeeCode: "AP-1004",
      biometricId: "BIO-1004",
      phone: "+91-98300-000104",
      joiningDate: "2024-09-15",
      basicMonthlySalary: 42000,
      accountNumber: "220198445514",
    },
    {
      fullName: "Hanif",
      email: "hanif@smartworkforce.io",
      employeeCode: "AP-1005",
      biometricId: "BIO-1005",
      phone: "+91-98300-000105",
      joiningDate: "2025-01-10",
      basicMonthlySalary: 40000,
      accountNumber: "220198445515",
    },
    {
      fullName: "Akram",
      email: "akram@smartworkforce.io",
      employeeCode: "AP-1006",
      biometricId: "BIO-1006",
      phone: "+91-98300-000106",
      joiningDate: "2025-04-01",
      basicMonthlySalary: 38000,
      accountNumber: "220198445516",
    },
    {
      fullName: "Asgar",
      email: "asgar@smartworkforce.io",
      employeeCode: "AP-1007",
      biometricId: "BIO-1007",
      phone: "+91-98300-000107",
      joiningDate: "2025-07-15",
      basicMonthlySalary: 35000,
      accountNumber: "220198445517",
    },
    {
      fullName: "Sajahan",
      email: "sajahan@smartworkforce.io",
      employeeCode: "AP-1008",
      biometricId: "BIO-1008",
      phone: "+91-98300-000108",
      joiningDate: "2025-10-01",
      basicMonthlySalary: 32000,
      accountNumber: "220198445518",
    },
  ];

  const khakaArtists: Array<Awaited<ReturnType<typeof createEmployeeWithAccount>>> = [];
  for (const artist of khakaArtistSeeds) {
    const created = await createEmployeeWithAccount(
      {
        employeeCode: artist.employeeCode,
        biometricId: artist.biometricId,
        fullName: artist.fullName,
        email: artist.email,
        password: "Employee@12345",
        role: "EMPLOYEE",
        phone: artist.phone,
        address: { city: "Kolkata", state: "West Bengal", country: "India" },
        designation: "Sketcher / Khaka Artist",
        departmentId: khakaDept!._id.toString(),
        joiningDate: new Date(artist.joiningDate),
        employmentStatus: "ACTIVE",
        basicMonthlySalary: artist.basicMonthlySalary,
        allowances: [{ title: "Art Materials Allowance", amount: 2000 }],
        bankInfo: {
          bankName: "HDFC Bank",
          accountHolderName: artist.fullName,
          accountNumber: artist.accountNumber,
          routingOrIfsc: "HDFC0000123",
          paymentMethod: "BANK_TRANSFER",
        },
      },
      actor
    );
    khakaArtists.push(created);
  }

  console.log("[Seed] Creating embroidery digitizers...");
  const digitizerSeeds = [
    {
      fullName: "Moktarul",
      email: "moktarul@smartworkforce.io",
      employeeCode: "AP-1009",
      biometricId: "BIO-1009",
      phone: "+91-98300-000109",
      joiningDate: "2024-05-01",
      basicMonthlySalary: 45000,
      accountNumber: "220198445519",
    },
    {
      fullName: "Sazid",
      email: "sazid@smartworkforce.io",
      employeeCode: "AP-1010",
      biometricId: "BIO-1010",
      phone: "+91-98300-000110",
      joiningDate: "2024-06-15",
      basicMonthlySalary: 42000,
      accountNumber: "220198445520",
    },
    {
      fullName: "Joshim",
      email: "joshim@smartworkforce.io",
      employeeCode: "AP-1011",
      biometricId: "BIO-1011",
      phone: "+91-98300-000111",
      joiningDate: "2024-08-01",
      basicMonthlySalary: 40000,
      accountNumber: "220198445521",
    },
    {
      fullName: "Viky",
      email: "viky@smartworkforce.io",
      employeeCode: "AP-1012",
      biometricId: "BIO-1012",
      phone: "+91-98300-000112",
      joiningDate: "2024-10-15",
      basicMonthlySalary: 38000,
      accountNumber: "220198445522",
    },
    {
      fullName: "Srikant",
      email: "srikant@smartworkforce.io",
      employeeCode: "AP-1013",
      biometricId: "BIO-1013",
      phone: "+91-98300-000113",
      joiningDate: "2025-01-01",
      basicMonthlySalary: 37000,
      accountNumber: "220198445523",
    },
    {
      fullName: "Nadeem",
      email: "nadeem@smartworkforce.io",
      employeeCode: "AP-1014",
      biometricId: "BIO-1014",
      phone: "+91-98300-000114",
      joiningDate: "2025-03-15",
      basicMonthlySalary: 36000,
      accountNumber: "220198445524",
    },
    {
      fullName: "Makibur",
      email: "makibur@smartworkforce.io",
      employeeCode: "AP-1015",
      biometricId: "BIO-1015",
      phone: "+91-98300-000115",
      joiningDate: "2025-05-01",
      basicMonthlySalary: 35000,
      accountNumber: "220198445525",
    },
    {
      fullName: "Rizwan",
      email: "rizwan@smartworkforce.io",
      employeeCode: "AP-1016",
      biometricId: "BIO-1016",
      phone: "+91-98300-000116",
      joiningDate: "2025-07-01",
      basicMonthlySalary: 34000,
      accountNumber: "220198445526",
    },
    {
      fullName: "Biswajit",
      email: "biswajit@smartworkforce.io",
      employeeCode: "AP-1017",
      biometricId: "BIO-1017",
      phone: "+91-98300-000117",
      joiningDate: "2025-09-01",
      basicMonthlySalary: 33000,
      accountNumber: "220198445527",
    },
    {
      fullName: "Ratan",
      email: "ratan@smartworkforce.io",
      employeeCode: "AP-1018",
      biometricId: "BIO-1018",
      phone: "+91-98300-000118",
      joiningDate: "2025-11-01",
      basicMonthlySalary: 32000,
      accountNumber: "220198445528",
    },
  ];

  const digitizers: Array<Awaited<ReturnType<typeof createEmployeeWithAccount>>> = [];
  for (const digitizer of digitizerSeeds) {
    const created = await createEmployeeWithAccount(
      {
        employeeCode: digitizer.employeeCode,
        biometricId: digitizer.biometricId,
        fullName: digitizer.fullName,
        email: digitizer.email,
        password: "Employee@12345",
        role: "EMPLOYEE",
        phone: digitizer.phone,
        address: { city: "Kolkata", state: "West Bengal", country: "India" },
        designation: "Embroidery Digitizer",
        departmentId: embDept!._id.toString(),
        joiningDate: new Date(digitizer.joiningDate),
        employmentStatus: "ACTIVE",
        basicMonthlySalary: digitizer.basicMonthlySalary,
        allowances: [{ title: "Production Allowance", amount: 2000 }],
        bankInfo: {
          bankName: "HDFC Bank",
          accountHolderName: digitizer.fullName,
          accountNumber: digitizer.accountNumber,
          routingOrIfsc: "HDFC0000123",
          paymentMethod: "BANK_TRANSFER",
        },
      },
      actor
    );
    digitizers.push(created);
  }

  console.log("[Seed] Creating fashion designers...");
  const designerSeeds = [
    {
      fullName: "Saikat",
      email: "saikat@smartworkforce.io",
      employeeCode: "AP-1019",
      biometricId: "BIO-1019",
      phone: "+91-98300-000119",
      joiningDate: "2024-04-01",
      basicMonthlySalary: 85000,
      accountNumber: "220198445529",
    },
    {
      fullName: "Puja",
      email: "puja@smartworkforce.io",
      employeeCode: "AP-1020",
      biometricId: "BIO-1020",
      phone: "+91-98300-000120",
      joiningDate: "2024-07-01",
      basicMonthlySalary: 80000,
      accountNumber: "220198445530",
    },
    {
      fullName: "Rekha",
      email: "rekha@smartworkforce.io",
      employeeCode: "AP-1021",
      biometricId: "BIO-1021",
      phone: "+91-98300-000121",
      joiningDate: "2024-11-01",
      basicMonthlySalary: 78000,
      accountNumber: "220198445531",
    },
    {
      fullName: "Bhavika",
      email: "bhavika@smartworkforce.io",
      employeeCode: "AP-1022",
      biometricId: "BIO-1022",
      phone: "+91-98300-000122",
      joiningDate: "2025-02-15",
      basicMonthlySalary: 75000,
      accountNumber: "220198445532",
    },
    {
      fullName: "Suvaam",
      email: "suvaam@smartworkforce.io",
      employeeCode: "AP-1023",
      biometricId: "BIO-1023",
      phone: "+91-98300-000123",
      joiningDate: "2025-06-01",
      basicMonthlySalary: 72000,
      accountNumber: "220198445533",
    },
  ];

  const designers: Array<Awaited<ReturnType<typeof createEmployeeWithAccount>>> = [];
  for (const designer of designerSeeds) {
    const created = await createEmployeeWithAccount(
      {
        employeeCode: designer.employeeCode,
        biometricId: designer.biometricId,
        fullName: designer.fullName,
        email: designer.email,
        password: "Employee@12345",
        role: "EMPLOYEE",
        phone: designer.phone,
        address: { city: "Kolkata", state: "West Bengal", country: "India" },
        designation: "Fashion Designer",
        departmentId: fashionDept!._id.toString(),
        joiningDate: new Date(designer.joiningDate),
        employmentStatus: "ACTIVE",
        basicMonthlySalary: designer.basicMonthlySalary,
        allowances: [{ title: "Design Materials Allowance", amount: 3000 }],
        bankInfo: {
          bankName: "HDFC Bank",
          accountHolderName: designer.fullName,
          accountNumber: designer.accountNumber,
          routingOrIfsc: "HDFC0000123",
          paymentMethod: "BANK_TRANSFER",
        },
      },
      actor
    );
    designers.push(created);
  }

  console.log("[Seed] Creating processors / production management team...");
  const processorSeeds = [
    { fullName: "Sabir", code: "AP-1024", bio: "BIO-1024", salary: 24000, joiningDate: "2025-08-01", accountNumber: "220198445534" },
    { fullName: "Kabir", code: "AP-1025", bio: "BIO-1025", salary: 23500, joiningDate: "2025-08-15", accountNumber: "220198445535" },
    { fullName: "Rabi", code: "AP-1026", bio: "BIO-1026", salary: 23000, joiningDate: "2025-09-01", accountNumber: "220198445536" },
    { fullName: "Manna", code: "AP-1027", bio: "BIO-1027", salary: 22500, joiningDate: "2025-09-15", accountNumber: "220198445537" },
    { fullName: "Abir", code: "AP-1028", bio: "BIO-1028", salary: 22000, joiningDate: "2025-10-01", accountNumber: "220198445538" },
    { fullName: "Khalil", code: "AP-1029", bio: "BIO-1029", salary: 21500, joiningDate: "2025-10-15", accountNumber: "220198445539" },
    { fullName: "Soumen", code: "AP-1030", bio: "BIO-1030", salary: 21000, joiningDate: "2025-11-01", accountNumber: "220198445540" },
    { fullName: "Nadia", code: "AP-1031", bio: "BIO-1031", salary: 20500, joiningDate: "2025-11-15", accountNumber: "220198445541" },
    { fullName: "Sabira", code: "AP-1032", bio: "BIO-1032", salary: 20000, joiningDate: "2025-12-01", accountNumber: "220198445542" },
    { fullName: "Rajibul", code: "AP-1033", bio: "BIO-1033", salary: 19500, joiningDate: "2025-12-15", accountNumber: "220198445543" },
    { fullName: "Akib", code: "AP-1034", bio: "BIO-1034", salary: 19000, joiningDate: "2026-01-01", accountNumber: "220198445544" },
    { fullName: "Pinki", code: "AP-1035", bio: "BIO-1035", salary: 18500, joiningDate: "2026-01-15", accountNumber: "220198445545" },
    { fullName: "Titi", code: "AP-1036", bio: "BIO-1036", salary: 18000, joiningDate: "2026-02-01", accountNumber: "220198445546" },
  ];

  const processors: Array<Awaited<ReturnType<typeof createEmployeeWithAccount>>> = [];
  for (const [index, processor] of processorSeeds.entries()) {
    const emailLocal = processor.fullName.toLowerCase();
    const created = await createEmployeeWithAccount(
      {
        employeeCode: processor.code,
        biometricId: processor.bio,
        fullName: processor.fullName,
        email: `${emailLocal}@smartworkforce.io`,
        password: "Employee@12345",
        role: "EMPLOYEE",
        phone: `+91-98300-000${String(124 + index).padStart(3, "0")}`,
        address: { city: "Kolkata", state: "West Bengal", country: "India" },
        designation: "Processor / Production Management",
        departmentId: prodDept!._id.toString(),
        joiningDate: new Date(processor.joiningDate),
        employmentStatus: "ACTIVE",
        basicMonthlySalary: processor.salary,
        allowances: [],
        bankInfo: {
          bankName: "HDFC Bank",
          accountHolderName: processor.fullName,
          accountNumber: processor.accountNumber,
          routingOrIfsc: "HDFC0000123",
          paymentMethod: "BANK_TRANSFER",
        },
      },
      actor
    );
    processors.push(created);
  }

  const kutub = khakaArtists[0]!;
  const amit = khakaArtists[1]!;

  // Grant consent on Kutub for demo map marker
  await EmployeeModel.findByIdAndUpdate(kutub._id, {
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
      name: "Republic Day",
      date: `${year}-01-26`,
      year,
      type: "NATIONAL",
      isPaid: true,
      description: "National holiday",
    },
    {
      name: "Company Foundation Day",
      date: `${year}-05-15`,
      year,
      type: "COMPANY",
      isPaid: true,
      description: "Annual amer-porichoi embroidery studio celebration",
    },
    {
      name: "Independence Day",
      date: `${year}-08-15`,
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
      title: "Welcome to amer-porichoi Embroidery HRMS",
      content:
        "Kolkata studio team: default duty is 10:00-18:00, designers work 11:00-19:00, and Saturday duty is 6-7 hours (less than 6 hours is marked late). Please check in via the Employee Self-Service portal at the start of your shift.",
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
  const employees = [
    superAdminEmployee,
    hrEmployee,
    ...khakaArtists,
    ...digitizers,
    ...designers,
    ...processors,
  ];

  const recentDates: string[] = [];
  for (let offset = 1; offset <= 12 && recentDates.length < 7; offset += 1) {
    const d = new Date(Date.now() - offset * 86400_000);
    const dateStr = formatDateInTimeZone(d, settings.timezone);
    if (getDayOfWeekFromDateString(dateStr) === 0) continue;
    recentDates.push(dateStr);
  }
  const weekdayDates = recentDates.filter(
    (dateStr) => getDayOfWeekFromDateString(dateStr) !== 6
  );
  const kutubOtDate = weekdayDates[0] ?? recentDates[0]!;
  const amitLateDate = weekdayDates[1] ?? recentDates[1] ?? recentDates[0]!;

  const minutesToHHMM = (minutes: number) =>
    `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(
      minutes % 60
    ).padStart(2, "0")}`;

  for (const dateStr of recentDates) {
    const day = getDayOfWeekFromDateString(dateStr);

    for (const emp of employees) {
      const shiftStart = parseHHMMToMinutes(emp.shift.startTime);
      const shiftEnd = parseHHMMToMinutes(emp.shift.endTime);
      const isKutubOt =
        emp._id.toString() === kutub._id.toString() && dateStr === kutubOtDate;
      const isAmitLate =
        emp._id.toString() === amit._id.toString() && dateStr === amitLateDate;

      const checkInMinutes = shiftStart + (isAmitLate ? 35 : 5);
      const checkOutMinutes = isKutubOt
        ? shiftEnd + 150
        : day === 6
          ? shiftStart + 420
          : shiftEnd;

      const actualCheckIn = zonedDateTimeToUtc(
        dateStr,
        minutesToHHMM(checkInMinutes),
        settings.timezone
      );
      const checkOut = zonedDateTimeToUtc(
        dateStr,
        minutesToHHMM(checkOutMinutes),
        settings.timezone
      );

      const metrics = computeAttendanceMetrics({
        checkInTime: actualCheckIn,
        checkOutTime: checkOut,
        employee: emp,
        timeZone: settings.timezone,
        gracePeriodMinutes: settings.attendancePolicy.gracePeriodMinutes,
        halfDayThresholdMinutes: settings.attendancePolicy.halfDayThresholdMinutes,
        overtimeEnabled: settings.overtimePolicy.enabled,
        minOvertimeMinutes: settings.overtimePolicy.minOvertimeMinutes,
      });

      const att = await AttendanceModel.create({
        employeeId: emp._id,
        date: dateStr,
        checkInTime: actualCheckIn,
        checkOutTime: checkOut,
        ...metrics,
        markedBy: "SELF",
        checkInLocation:
          emp._id.toString() === kutub._id.toString()
            ? {
                lat: 22.5726,
                lng: 88.3639,
                accuracy: 15,
                address: "amer-porichoi Khaka Studio, Kolkata, West Bengal",
                consentVerified: true,
              }
            : undefined,
      });

      if (isKutubOt) {
        await OvertimeModel.create({
          employeeId: emp._id,
          attendanceId: att._id,
          date: dateStr,
          calculatedMinutes: metrics.overtimeMinutes,
          approvedMinutes: 120,
          hourlyRateSnapshot: 187.5,
          rateMultiplier: 1.5,
          amount: 562.5,
          status: "APPROVED",
          reviewedBy: adminSignUp.user.id,
          reviewedAt: new Date(),
        });
      }
    }
  }

  console.log("[Seed] Creating December 1-5, 2026 project attendance...");
  for (const dateStr of DEC_2026_ATTENDANCE_DATES) {
    for (const emp of employees) {
      const { checkInTime, checkOutTime } = getDec2026AttendanceTimes(
        emp,
        dateStr,
        settings.timezone
      );

      const metrics = computeAttendanceMetrics({
        checkInTime,
        checkOutTime,
        employee: emp,
        timeZone: settings.timezone,
        gracePeriodMinutes: settings.attendancePolicy.gracePeriodMinutes,
        halfDayThresholdMinutes: settings.attendancePolicy.halfDayThresholdMinutes,
        overtimeEnabled: settings.overtimePolicy.enabled,
        minOvertimeMinutes: settings.overtimePolicy.minOvertimeMinutes,
      });

      await AttendanceModel.create({
        employeeId: emp._id,
        date: dateStr,
        checkInTime,
        checkOutTime,
        ...metrics,
        markedBy: "SELF",
      });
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
  for (const artist of khakaArtists) {
    console.log(
      `  Khaka Artist: ${artist.fullName.padEnd(8)} ${artist.email} / Employee@12345`
    );
  }
  for (const digitizer of digitizers) {
    console.log(
      `  Digitizer   : ${digitizer.fullName.padEnd(10)} ${digitizer.email} / Employee@12345`
    );
  }
  for (const designer of designers) {
    console.log(
      `  Designer    : ${designer.fullName.padEnd(10)} ${designer.email} / Employee@12345`
    );
  }
  for (const processor of processors) {
    console.log(
      `  Processor   : ${processor.fullName.padEnd(10)} ${processor.email} / Employee@12345`
    );
  }

  await disconnectDatabase();
}

runSeed().catch(async (error) => {
  console.error("[Seed] Error:", error);
  await disconnectDatabase();
  process.exit(1);
});
