import { Router } from "express";
import * as departmentController from "../controllers/department.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdminOrHR } from "../middleware/rbac.middleware.js";
import { validateRequest } from "../middleware/validate.middleware.js";
import {
  createDepartmentSchema,
  updateDepartmentSchema,
} from "../validators/department.validator.js";

const router = Router();

router.use(requireAuth);

router.get("/", departmentController.listDepartments);
router.post(
  "/",
  requireAdminOrHR,
  validateRequest({ body: createDepartmentSchema }),
  departmentController.createDepartment
);
router.patch(
  "/:id",
  requireAdminOrHR,
  validateRequest({ body: updateDepartmentSchema }),
  departmentController.updateDepartment
);
router.delete("/:id", requireAdminOrHR, departmentController.deleteDepartment);

export default router;
