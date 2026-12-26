import { Router } from "express";
import * as payrollController from "../controllers/payroll.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdminOrHR } from "../middleware/rbac.middleware.js";
import { validateRequest } from "../middleware/validate.middleware.js";
import {
  generatePayrollSchema,
  markPayrollPaidSchema,
  updatePayrollAdjustmentsSchema,
} from "../validators/payroll.validator.js";

const router = Router();

router.use(requireAuth);

// Employee Self-Service: strictly returns ONLY the logged-in employee's payroll records
router.get("/my", payrollController.listMyPayroll);

// Admin/HR Management routes
router.get("/", requireAdminOrHR, payrollController.listAllPayroll);
router.post(
  "/generate",
  requireAdminOrHR,
  validateRequest({ body: generatePayrollSchema }),
  payrollController.generatePayroll
);
router.patch(
  "/:id",
  requireAdminOrHR,
  validateRequest({ body: updatePayrollAdjustmentsSchema }),
  payrollController.updatePayroll
);
router.patch("/:id/approve", requireAdminOrHR, payrollController.approvePayroll);
router.patch(
  "/:id/pay",
  requireAdminOrHR,
  validateRequest({ body: markPayrollPaidSchema }),
  payrollController.markPaid
);

// Single record & PDF payslip (ownership enforced inside controller: Admin/HR or own employeeId only)
router.get("/:id", payrollController.getPayrollById);
router.get("/:id/payslip", payrollController.downloadPayslipPdf);

export default router;
