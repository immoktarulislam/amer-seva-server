import { Router } from "express";
import * as salaryController from "../controllers/salary.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdminOrHR } from "../middleware/rbac.middleware.js";
import { validateRequest } from "../middleware/validate.middleware.js";
import { upsertSalaryStructureSchema } from "../validators/employee.validator.js";

const router = Router();

router.use(requireAuth);

// Employee self-service: strictly returns ONLY the authenticated user's own salary structure
router.get("/my", salaryController.getMySalaryStructure);

// Admin/HR restricted routes: employees can never read or modify another employee's salary/bank info
router.get(
  "/employee/:employeeId",
  requireAdminOrHR,
  salaryController.getEmployeeSalaryStructure
);
router.put(
  "/employee/:employeeId",
  requireAdminOrHR,
  validateRequest({ body: upsertSalaryStructureSchema }),
  salaryController.upsertEmployeeSalaryStructure
);

export default router;
