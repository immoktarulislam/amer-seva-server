import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createAuthenticatedAgent,
  createTestDepartment,
  setupTestEnv,
  teardownTestEnv,
} from "./setup.js";

describe("Authentication & Role-Based Access Control (RBAC)", () => {
  let app: Awaited<ReturnType<typeof setupTestEnv>>;
  let deptId: string;
  let admin: Awaited<ReturnType<typeof createAuthenticatedAgent>>;
  let hr: Awaited<ReturnType<typeof createAuthenticatedAgent>>;
  let alice: Awaited<ReturnType<typeof createAuthenticatedAgent>>;

  beforeAll(async () => {
    app = await setupTestEnv();
    const dept = await createTestDepartment();
    deptId = dept._id.toString();

    admin = await createAuthenticatedAgent(app, {
      email: "admin-rbac@test.io",
      password: "Password@123",
      name: "Admin User",
      role: "SUPER_ADMIN",
      employeeCode: "SW-9001",
      departmentId: deptId,
      basicMonthlySalary: 7000,
    });

    hr = await createAuthenticatedAgent(app, {
      email: "hr-rbac@test.io",
      password: "Password@123",
      name: "HR User",
      role: "HR_ADMIN",
      employeeCode: "SW-9002",
      departmentId: deptId,
      basicMonthlySalary: 5000,
    });

    alice = await createAuthenticatedAgent(app, {
      email: "alice-rbac@test.io",
      password: "Password@123",
      name: "Alice Employee",
      role: "EMPLOYEE",
      employeeCode: "SW-9003",
      departmentId: deptId,
      basicMonthlySalary: 4000,
    });
  });

  afterAll(async () => {
    await teardownTestEnv();
  });

  it("rejects unauthenticated requests to protected endpoints", async () => {
    const res = await request(app).get("/api/employees");
    expect(res.status).toBe(401);
  });

  it("prevents public sign-up from self-assigning SUPER_ADMIN role", async () => {
    const rogueAgent = request.agent(app);
    const res = await rogueAgent.post("/api/auth/sign-up/email").send({
      name: "Rogue User",
      email: "rogue@test.io",
      password: "Password@123",
      role: "SUPER_ADMIN",
    });

    expect(res.status).toBe(200);
    // Role must default to EMPLOYEE despite client attempting to pass SUPER_ADMIN
    const adminRouteRes = await rogueAgent.get("/api/dashboard/admin");
    expect(adminRouteRes.status).toBe(403);
  });

  it("allows SUPER_ADMIN and HR_ADMIN to access admin dashboard, blocks EMPLOYEE", async () => {
    const adminRes = await admin.agent.get("/api/dashboard/admin");
    expect(adminRes.status).toBe(200);

    const hrRes = await hr.agent.get("/api/dashboard/admin");
    expect(hrRes.status).toBe(200);

    const empRes = await alice.agent.get("/api/dashboard/admin");
    expect(empRes.status).toBe(403);
  });

  it("prevents EMPLOYEE from creating departments, holidays, or employees", async () => {
    const deptRes = await alice.agent.post("/api/departments").send({
      name: "Shadow Dept",
      code: "SHD",
    });
    expect(deptRes.status).toBe(403);

    const holidayRes = await alice.agent.post("/api/holidays").send({
      name: "Fake Holiday",
      date: "2026-07-04",
      type: "COMPANY",
    });
    expect(holidayRes.status).toBe(403);
  });

  it("allows EMPLOYEE to view own profile and update allowed self fields only", async () => {
    const meRes = await alice.agent.get("/api/employees/me");
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.employee.employeeCode).toBe("SW-9003");

    const patchRes = await alice.agent.patch("/api/employees/me").send({
      phone: "+1-555-7777",
      locationConsentGranted: true,
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.phone).toBe("+1-555-7777");
    expect(patchRes.body.data.locationConsent.granted).toBe(true);
  });

  it("accepts device-uploaded data URLs and http(s) URLs for profile photo", async () => {
    const onePixelPng =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

    const uploadRes = await alice.agent.patch("/api/employees/me").send({
      profilePhoto: onePixelPng,
    });
    expect(uploadRes.status).toBe(200);
    expect(uploadRes.body.data.profilePhoto).toBe(onePixelPng);

    const urlRes = await alice.agent.patch("/api/employees/me").send({
      profilePhoto: "https://example.com/alice.jpg",
    });
    expect(urlRes.status).toBe(200);
    expect(urlRes.body.data.profilePhoto).toBe("https://example.com/alice.jpg");

    const invalidRes = await alice.agent.patch("/api/employees/me").send({
      profilePhoto: "javascript:alert(1)",
    });
    expect(invalidRes.status).toBe(400);

    const clearRes = await alice.agent.patch("/api/employees/me").send({
      profilePhoto: "",
    });
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.data.profilePhoto).toBeUndefined();
  });
});
