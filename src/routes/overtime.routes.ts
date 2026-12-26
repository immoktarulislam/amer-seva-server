import { Router } from "express";
import * as overtimeController from "../controllers/overtime.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdminOrHR } from "../middleware/rbac.middleware.js";
import { validateRequest } from "../middleware/validate.middleware.js";
import { reviewOvertimeSchema } from "../validators/overtime.validator.js";

const router = Router();

router.use(requireAuth);

router.get("/my", overtimeController.listMyOvertime);
router.get("/", requireAdminOrHR, overtimeController.listAllOvertime);
router.patch(
  "/:id/review",
  requireAdminOrHR,
  validateRequest({ body: reviewOvertimeSchema }),
  overtimeController.reviewOvertime
);

export default router;
