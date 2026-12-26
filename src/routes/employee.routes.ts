import { Router } from "express";
import * as employeeController from "../controllers/employee.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdminOrHR } from "../middleware/rbac.middleware.js";
import { validateRequest } from "../middleware/validate.middleware.js";
import {
  createEmployeeSchema,
  updateEmployeeSchema,
  updateSelfProfileSchema,
} from "../validators/employee.validator.js";

const router = Router();

router.use(requireAuth);

router.get("/me", employeeController.getMyProfile);
router.patch(
  "/me",
  validateRequest({ body: updateSelfProfileSchema }),
  employeeController.updateMyProfile
);

router.get("/export", requireAdminOrHR, employeeController.exportEmployees);
router.get("/", employeeController.listEmployees);
router.post(
  "/",
  requireAdminOrHR,
  validateRequest({ body: createEmployeeSchema }),
  employeeController.createEmployee
);
router.get("/:id/id-card", employeeController.getIdCardPdf);
router.get("/:id", employeeController.getEmployeeById);
router.patch(
  "/:id",
  requireAdminOrHR,
  validateRequest({ body: updateEmployeeSchema }),
  employeeController.updateEmployee
);
router.delete("/:id", requireAdminOrHR, employeeController.deleteEmployee);

export default router;
