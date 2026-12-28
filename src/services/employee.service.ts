import crypto from "node:crypto";
import { getAuth } from "../config/auth.js";
import { DepartmentModel } from "../models/department.model.js";
import { EmployeeModel, type IEmployee } from "../models/employee.model.js";
import { SalaryStructureModel } from "../models/salary-structure.model.js";
import { UserModel, type UserRole } from "../models/user.model.js";
import { ApiError } from "../utils/api-error.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";
import { recordAuditLog } from "./audit-log.service.js";
import { getOrCreateCompanySettings } from "./settings.service.js";

export const DESIGNER_SHIFT = {
  name: "Designer Shift",
  startTime: "11:00",
  endTime: "19:00",
  workingHoursPerDay: 8,
} as const;

export function resolveDefaultShift(
  designation: string,
  defaultShift: {
    startTime: string;
    endTime: string;
    workingHoursPerDay: number;
  }
) {
  if (/designer/i.test(designation)) {
    return { ...DESIGNER_SHIFT };
  }
  return {
    name: "General Shift",
    startTime: defaultShift.startTime,
    endTime: defaultShift.endTime,
    workingHoursPerDay: defaultShift.workingHoursPerDay,
  };
}

function generateEmployeeCode(): string {
  const rand = crypto.randomInt(1000, 9999);
  return `AP-${rand}`;
}

async function generateUniqueEmployeeCode(): Promise<string> {
  for (let i = 0; i < 10; i += 1) {
    const candidate = generateEmployeeCode();
    const exists = await EmployeeModel.exists({ employeeCode: candidate });
    if (!exists) return candidate;
  }
  return `AP-${Date.now().toString().slice(-6)}`;
}

export async function createEmployeeWithAccount(
  payload: {
    employeeCode?: string;
    biometricId?: string;
    fullName: string;
    profilePhoto?: string;
    email: string;
    password?: string;
    role: UserRole;
    phone: string;
    address?: Record<string, string | undefined>;
    designation: string;
    departmentId: string;
    joiningDate: Date;
    employmentStatus: IEmployee["employmentStatus"];
    shift?: IEmployee["shift"];
    weeklyOffDays?: number[];
    basicMonthlySalary?: number;
    allowances?: Array<{ title: string; amount: number }>;
    bankInfo?: {
      bankName?: string;
      accountHolderName?: string;
      accountNumber?: string;
      routingOrIfsc?: string;
      paymentMethod?: "BANK_TRANSFER" | "CASH" | "CHEQUE";
    };
  },
  actor: { userId: string; role: UserRole; ipAddress?: string }
) {
  if (payload.role === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") {
    throw ApiError.forbidden("Only a Super Admin can create a Super Admin account");
  }

  const department = await DepartmentModel.findById(payload.departmentId);
  if (!department) {
    throw ApiError.notFound("Department not found");
  }

  const normalizedEmail = payload.email.toLowerCase().trim();
  const existingEmail = await EmployeeModel.exists({ email: normalizedEmail });
  if (existingEmail) {
    throw ApiError.conflict("An employee with this email already exists");
  }

  const existingUser = await UserModel.exists({ email: normalizedEmail });
  if (existingUser) {
    throw ApiError.conflict("A user account with this email already exists");
  }

  const employeeCode = payload.employeeCode
    ? payload.employeeCode.toUpperCase().trim()
    : await generateUniqueEmployeeCode();

  const existingCode = await EmployeeModel.exists({ employeeCode });
  if (existingCode) {
    throw ApiError.conflict(`Employee ID "${employeeCode}" already exists`);
  }

  const biometricId = payload.biometricId?.trim().toUpperCase() || undefined;
  if (biometricId) {
    const existingBiometric = await EmployeeModel.exists({ biometricId });
    if (existingBiometric) {
      throw ApiError.conflict(
        `Biometric ID "${biometricId}" is already assigned to another employee`
      );
    }
  }

  const settings = await getOrCreateCompanySettings();
  const defaultPassword =
    payload.password || `SmartWork@${crypto.randomInt(100000, 999999)}`;

  const auth = getAuth();
  const signUpRes = await auth.api.signUpEmail({
    body: {
      name: payload.fullName,
      email: normalizedEmail,
      password: defaultPassword,
    },
  });

  if (!signUpRes || !signUpRes.user) {
    throw new ApiError(500, "Failed to create authentication account");
  }

  const createdUserId = signUpRes.user.id;

  const employee = await EmployeeModel.create({
    userId: createdUserId,
    employeeCode,
    biometricId,
    fullName: payload.fullName,
    profilePhoto: payload.profilePhoto || undefined,
    email: normalizedEmail,
    phone: payload.phone,
    address: payload.address ?? {},
    designation: payload.designation,
    departmentId: department._id,
    joiningDate: payload.joiningDate,
    employmentStatus: payload.employmentStatus,
    shift:
      payload.shift ??
      resolveDefaultShift(payload.designation, settings.defaultShift),
    weeklyOffDays: payload.weeklyOffDays ?? settings.defaultShift.weeklyOffDays,
  });

  await UserModel.findByIdAndUpdate(createdUserId, {
    role: payload.role,
    employeeId: employee._id.toString(),
    isActive: true,
    emailVerified: true,
  });

  await SalaryStructureModel.create({
    employeeId: employee._id,
    basicMonthlySalary: payload.basicMonthlySalary ?? 0,
    allowances: payload.allowances ?? [],
    fixedDeductions: [],
    bankInfo: payload.bankInfo ?? { paymentMethod: "BANK_TRANSFER" },
    isActive: true,
    updatedBy: actor.userId,
  });

  await recordAuditLog({
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: "EMPLOYEE_CREATED",
    resourceType: "employees",
    resourceId: employee._id.toString(),
    targetEmployeeId: employee._id,
    newValue: {
      employeeCode: employee.employeeCode,
      email: employee.email,
      role: payload.role,
      designation: employee.designation,
    },
    ipAddress: actor.ipAddress,
  });

  return employee.populate("departmentId", "name code");
}

export async function listEmployeesDirectory(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query, 20, 100);
  const filter: Record<string, unknown> = {};

  if (typeof query.departmentId === "string" && query.departmentId.trim()) {
    filter.departmentId = query.departmentId.trim();
  }

  if (typeof query.status === "string" && query.status.trim()) {
    filter.employmentStatus = query.status.trim();
  }

  if (typeof query.search === "string" && query.search.trim()) {
    const regex = new RegExp(query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [
      { fullName: regex },
      { employeeCode: regex },
      { biometricId: regex },
      { email: regex },
      { designation: regex },
    ];
  }

  const sortField =
    typeof query.sortBy === "string" &&
    ["fullName", "employeeCode", "joiningDate", "createdAt"].includes(query.sortBy)
      ? query.sortBy
      : "createdAt";
  const sortOrder = query.sortOrder === "asc" ? 1 : -1;

  const [items, total] = await Promise.all([
    EmployeeModel.find(filter)
      .populate("departmentId", "name code")
      .sort({ [sortField]: sortOrder })
      .skip(skip)
      .limit(limit)
      .lean(),
    EmployeeModel.countDocuments(filter),
  ]);

  return {
    items,
    meta: buildPaginationMeta(total, page, limit),
  };
}

export async function exportEmployeesToCsv(query: Record<string, unknown>): Promise<string> {
  const filter: Record<string, unknown> = {};
  if (typeof query.departmentId === "string" && query.departmentId.trim()) {
    filter.departmentId = query.departmentId.trim();
  }
  if (typeof query.status === "string" && query.status.trim()) {
    filter.employmentStatus = query.status.trim();
  }

  const employees = await EmployeeModel.find(filter)
    .populate("departmentId", "name code")
    .sort({ employeeCode: 1 })
    .lean();

  const escapeCsv = (value: unknown) => {
    const str = String(value ?? "");
    const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const header = [
    "Employee ID",
    "Biometric ID",
    "Full Name",
    "Email",
    "Phone",
    "Department",
    "Designation",
    "Status",
    "Joining Date",
    "Shift",
  ].join(",");

  const rows = employees.map((emp) => {
    const dept = emp.departmentId as unknown as { name?: string } | null;
    return [
      escapeCsv(emp.employeeCode),
      escapeCsv(emp.biometricId ?? ""),
      escapeCsv(emp.fullName),
      escapeCsv(emp.email),
      escapeCsv(emp.phone),
      escapeCsv(dept?.name ?? ""),
      escapeCsv(emp.designation),
      escapeCsv(emp.employmentStatus),
      escapeCsv(new Date(emp.joiningDate).toISOString().slice(0, 10)),
      escapeCsv(`${emp.shift.name} (${emp.shift.startTime}-${emp.shift.endTime})`),
    ].join(",");
  });

  return [header, ...rows].join("\n");
}
