import { Router } from "express";
import * as leaveController from "../controllers/leave.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdminOrHR } from "../middleware/rbac.middleware.js";
import { validateRequest } from "../middleware/validate.middleware.js";
import {
  createLeaveRequestSchema,
  reviewLeaveRequestSchema,
} from "../validators/operations.validator.js";

const router = Router();

router.use(requireAuth);

router.get("/my", leaveController.listMyLeaves);
router.post(
  "/",
  validateRequest({ body: createLeaveRequestSchema }),
  leaveController.createLeaveRequest
);
router.patch("/:id/cancel", leaveController.cancelMyLeaveRequest);

router.get("/", requireAdminOrHR, leaveController.listAllLeaves);
router.patch(
  "/:id/review",
  requireAdminOrHR,
  validateRequest({ body: reviewLeaveRequestSchema }),
  leaveController.reviewLeaveRequest
);

export default router;
