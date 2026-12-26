import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { createApp } from "../src/app.js";
import { initAuth, resetAuth } from "../src/config/auth.js";
import { connectDatabase, disconnectDatabase } from "../src/config/db.js";
import {
  DepartmentModel,
  EmployeeModel,
  SalaryStructureModel,
  UserModel,
} from "../src/models/index.js";
import { getOrCreateCompanySettings } from "../src/services/settings.service.js";

let mongoServer: MongoMemoryServer | null = null;

export async function setupTestEnv() {
  process.env.NODE_ENV = "test";
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  await connectDatabase(uri, "smart_workforce_test");
  initAuth();
  await getOrCreateCompanySettings();
  return createApp();
}

export async function teardownTestEnv() {
  resetAuth();
  await disconnectDatabase();
  if (mongoServer) {
    await mongoServer.stop();
    mongoServer = null;
  }
}

export async function createAuthenticatedAgent(
  app: ReturnType<typeof createApp>,
  params: {
    email: string;
    password: string;
    name: string;
    role: "SUPER_ADMIN" | "HR_ADMIN" | "EMPLOYEE";
    employeeCode: string;
    departmentId: string;
    basicMonthlySalary?: number;
    bankAccountNumber?: string;
  }
) {
  const agent = request.agent(app);
  const signUpRes = await agent.post("/api/auth/sign-up/email").send({
    name: params.name,
    email: params.email,
    password: params.password,
  });

  if (signUpRes.status !== 200) {
    throw new Error(
      `Sign-up failed (${signUpRes.status}): ${JSON.stringify(signUpRes.body)}`
    );
  }

  const userId = signUpRes.body.user.id as string;

  const employee = await EmployeeModel.create({
    userId,
    employeeCode: params.employeeCode,
    fullName: params.name,
    email: params.email,
    phone: "+1-555-9999",
    designation: params.role === "EMPLOYEE" ? "Engineer" : "Administrator",
    departmentId: params.departmentId,
    joiningDate: new Date("2025-01-01T00:00:00.000Z"),
    employmentStatus: "ACTIVE",
    shift: {
      name: "Day Shift",
      startTime: "09:00",
      endTime: "18:00",
      workingHoursPerDay: 8,
    },
    weeklyOffDays: [0, 6],
  });

  await UserModel.findByIdAndUpdate(userId, {
    role: params.role,
    employeeId: employee._id.toString(),
    isActive: true,
    emailVerified: true,
  });

  if (params.basicMonthlySalary !== undefined) {
    await SalaryStructureModel.create({
      employeeId: employee._id,
      basicMonthlySalary: params.basicMonthlySalary,
      allowances: [{ title: "Transport", amount: 200 }],
      fixedDeductions: [{ title: "Tax", amount: 100 }],
      bankInfo: {
        bankName: "Test Bank",
        accountHolderName: params.name,
        accountNumber: params.bankAccountNumber ?? "9876543210",
        routingOrIfsc: "TEST001",
        paymentMethod: "BANK_TRANSFER",
      },
      isActive: true,
    });
  }

  // Re-sign in so session cookie reflects updated role/employeeId
  await agent.post("/api/auth/sign-in/email").send({
    email: params.email,
    password: params.password,
  });

  return { agent, userId, employee };
}

export async function createTestDepartment(name = "Engineering", code = "ENG") {
  return DepartmentModel.create({ name, code });
}
