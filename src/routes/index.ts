import { Router } from "express";
import attendanceRoutes from "./attendance.routes.js";
import dashboardRoutes from "./dashboard.routes.js";
import departmentRoutes from "./department.routes.js";
import employeeRoutes from "./employee.routes.js";
import holidayRoutes from "./holiday.routes.js";
import leaveRoutes from "./leave.routes.js";
import {
  announcementRouter,
  auditLogRouter,
  notificationRouter,
  settingsRouter,
} from "./operations.routes.js";
import biometricRoutes from "./biometric.routes.js";
import overtimeRoutes from "./overtime.routes.js";
import payrollRoutes from "./payroll.routes.js";
import salaryRoutes from "./salary.routes.js";

const apiRouter = Router();

apiRouter.get("/health", (_req, res) => {
  res.json({
    success: true,
    service: "amer-porichoi Embroidery HRMS API",
    timestamp: new Date().toISOString(),
  });
});

apiRouter.use("/employees", employeeRoutes);
apiRouter.use("/departments", departmentRoutes);
apiRouter.use("/salary-structures", salaryRoutes);
apiRouter.use("/attendance", attendanceRoutes);
apiRouter.use("/biometric", biometricRoutes);
apiRouter.use("/overtime", overtimeRoutes);
apiRouter.use("/payroll", payrollRoutes);
apiRouter.use("/holidays", holidayRoutes);
apiRouter.use("/leaves", leaveRoutes);
apiRouter.use("/announcements", announcementRouter);
apiRouter.use("/notifications", notificationRouter);
apiRouter.use("/audit-logs", auditLogRouter);
apiRouter.use("/settings", settingsRouter);
apiRouter.use("/dashboard", dashboardRoutes);

export default apiRouter;
