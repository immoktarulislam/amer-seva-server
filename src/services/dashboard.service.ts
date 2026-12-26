import { AnnouncementModel } from "../models/announcement.model.js";
import { AttendanceModel } from "../models/attendance.model.js";
import { DepartmentModel } from "../models/department.model.js";
import { EmployeeModel, type IEmployee } from "../models/employee.model.js";
import { HolidayModel } from "../models/holiday.model.js";
import { LeaveRequestModel } from "../models/leave-request.model.js";
import { OvertimeModel } from "../models/overtime.model.js";
import { PayrollModel } from "../models/payroll.model.js";
import { SalaryStructureModel } from "../models/salary-structure.model.js";
import { formatDateInTimeZone } from "../utils/date-time.js";
import { getOrCreateCompanySettings } from "./settings.service.js";
import { getCompanyWeather } from "./weather.service.js";

export async function getAdminDashboardOverview() {
  const settings = await getOrCreateCompanySettings();
  const today = formatDateInTimeZone(new Date(), settings.timezone);
  const currentYear = Number(today.slice(0, 4));
  const currentMonth = Number(today.slice(5, 7));
  const monthPrefix = `^${today.slice(0, 7)}-`;

  const [
    totalEmployees,
    todayAttendance,
    onLeaveTodayCount,
    salaryStructures,
    monthPayrolls,
    monthOvertime,
    departments,
    deptEmployeeCounts,
    upcomingHolidays,
    announcements,
    pendingCorrections,
    pendingLeaves,
    pendingOvertime,
    weather,
  ] = await Promise.all([
    EmployeeModel.countDocuments({
      employmentStatus: { $in: ["ACTIVE", "PROBATION", "ON_LEAVE"] },
    }),
    AttendanceModel.find({ date: today })
      .populate("employeeId", "employeeCode fullName profilePhoto designation")
      .lean(),
    LeaveRequestModel.countDocuments({
      status: "APPROVED",
      startDate: { $lte: today },
      endDate: { $gte: today },
    }),
    SalaryStructureModel.find({ isActive: true }).select("basicMonthlySalary").lean(),
    PayrollModel.find({ year: currentYear, month: currentMonth })
      .select("netSalary")
      .lean(),
    OvertimeModel.aggregate([
      { $match: { status: "APPROVED", date: { $regex: monthPrefix } } },
      { $group: { _id: null, totalMinutes: { $sum: "$approvedMinutes" } } },
    ]),
    DepartmentModel.find({ isActive: true }).select("name code").lean(),
    EmployeeModel.aggregate([
      { $match: { employmentStatus: { $in: ["ACTIVE", "PROBATION", "ON_LEAVE"] } } },
      { $group: { _id: "$departmentId", count: { $sum: 1 } } },
    ]),
    HolidayModel.find({ date: { $gte: today } }).sort({ date: 1 }).limit(5).lean(),
    AnnouncementModel.find().sort({ isPinned: -1, createdAt: -1 }).limit(5).lean(),
    AttendanceModel.countDocuments({ "correction.status": "PENDING" }),
    LeaveRequestModel.countDocuments({ status: "PENDING" }),
    OvertimeModel.countDocuments({ status: "PENDING" }),
    getCompanyWeather(),
  ]);

  const presentToday = todayAttendance.filter(
    (a) => a.status === "PRESENT" || a.status === "HALF_DAY"
  ).length;
  const lateArrivalsToday = todayAttendance.filter((a) => a.isLate).length;
  const employeesOnLeave = Math.max(
    onLeaveTodayCount,
    todayAttendance.filter((a) => a.status === "ON_LEAVE").length
  );
  const absentToday = Math.max(0, totalEmployees - presentToday - employeesOnLeave);

  const totalMonthlySalary =
    monthPayrolls.length > 0
      ? monthPayrolls.reduce((acc, p) => acc + p.netSalary, 0)
      : salaryStructures.reduce((acc, s) => acc + s.basicMonthlySalary, 0);

  const totalOvertimeHours = Number(
    (((monthOvertime[0]?.totalMinutes as number | undefined) ?? 0) / 60).toFixed(2)
  );

  // Last 14 days attendance analytics
  const fourteenDaysAgo = new Date(Date.now() - 13 * 86400_000);
  const startDate = formatDateInTimeZone(fourteenDaysAgo, settings.timezone);
  const attendanceTrend = await AttendanceModel.aggregate([
    { $match: { date: { $gte: startDate, $lte: today } } },
    {
      $group: {
        _id: "$date",
        present: {
          $sum: {
            $cond: [{ $in: ["$status", ["PRESENT", "HALF_DAY"]] }, 1, 0],
          },
        },
        late: { $sum: { $cond: ["$isLate", 1, 0] } },
        absent: { $sum: { $cond: [{ $eq: ["$status", "ABSENT"] }, 1, 0] } },
        onLeave: { $sum: { $cond: [{ $eq: ["$status", "ON_LEAVE"] }, 1, 0] } },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  const deptMap = new Map(deptEmployeeCounts.map((d) => [String(d._id), d.count]));
  const departmentStats = departments.map((dept) => ({
    departmentId: dept._id,
    name: dept.name,
    code: dept.code,
    employeeCount: deptMap.get(String(dept._id)) ?? 0,
  }));

  const checkInLocations = todayAttendance
    .filter((a) => a.checkInLocation?.consentVerified)
    .map((a) => ({
      attendanceId: a._id,
      employee: a.employeeId,
      checkInTime: a.checkInTime,
      checkInLocation: a.checkInLocation,
      checkOutLocation: a.checkOutLocation,
    }));

  return {
    today,
    kpis: {
      totalEmployees,
      presentToday,
      absentToday,
      lateArrivalsToday,
      employeesOnLeave,
      totalMonthlySalary: Math.round(totalMonthlySalary * 100) / 100,
      totalOvertimeHours,
    },
    pendingApprovals: {
      attendanceCorrections: pendingCorrections,
      leaveRequests: pendingLeaves,
      overtimeRequests: pendingOvertime,
    },
    attendanceTrend,
    departmentStats,
    checkInLocations,
    upcomingHolidays,
    announcements,
    weather,
    companySettings: {
      companyName: settings.companyName,
      timezone: settings.timezone,
      currency: settings.currency,
      location: settings.location,
    },
  };
}

export async function getEmployeePortalOverview(employee: IEmployee) {
  const settings = await getOrCreateCompanySettings();
  const today = formatDateInTimeZone(new Date(), settings.timezone);
  const monthPrefix = `^${today.slice(0, 7)}-`;

  const [
    todayAttendance,
    monthAttendance,
    monthOvertime,
    upcomingHolidays,
    announcements,
    latestPayslip,
    pendingLeavesCount,
    weather,
  ] = await Promise.all([
    AttendanceModel.findOne({ employeeId: employee._id, date: today }).lean(),
    AttendanceModel.find({
      employeeId: employee._id,
      date: { $regex: monthPrefix },
    }).lean(),
    OvertimeModel.find({
      employeeId: employee._id,
      date: { $regex: monthPrefix },
    }).lean(),
    HolidayModel.find({ date: { $gte: today } }).sort({ date: 1 }).limit(5).lean(),
    AnnouncementModel.find().sort({ isPinned: -1, createdAt: -1 }).limit(5).lean(),
    PayrollModel.findOne({ employeeId: employee._id })
      .sort({ year: -1, month: -1 })
      .lean(),
    LeaveRequestModel.countDocuments({
      employeeId: employee._id,
      status: "PENDING",
    }),
    getCompanyWeather(),
  ]);

  const presentDays = monthAttendance.filter((a) => a.status === "PRESENT").length;
  const halfDays = monthAttendance.filter((a) => a.status === "HALF_DAY").length;
  const lateDays = monthAttendance.filter((a) => a.isLate).length;
  const approvedOvertimeHours = Number(
    (
      monthOvertime
        .filter((o) => o.status === "APPROVED")
        .reduce((acc, o) => acc + o.approvedMinutes, 0) / 60
    ).toFixed(2)
  );

  return {
    today,
    todayAttendance,
    monthlySummary: {
      presentDays,
      halfDays,
      lateDays,
      approvedOvertimeHours,
      pendingLeavesCount,
    },
    latestPayslip,
    upcomingHolidays,
    announcements,
    weather,
    companySettings: {
      companyName: settings.companyName,
      timezone: settings.timezone,
      currency: settings.currency,
      location: settings.location,
      enableLocationCapture: settings.attendancePolicy.enableLocationCapture,
    },
  };
}
