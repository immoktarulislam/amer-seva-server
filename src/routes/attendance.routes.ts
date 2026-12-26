import { Router } from "express";
import * as attendanceController from "../controllers/attendance.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdminOrHR } from "../middleware/rbac.middleware.js";
import { validateRequest } from "../middleware/validate.middleware.js";
import {
  checkInSchema,
  checkOutSchema,
  manualAttendanceSchema,
  requestCorrectionSchema,
  reviewCorrectionSchema,
} from "../validators/attendance.validator.js";

const router = Router();

router.use(requireAuth);

// Employee Self-Service routes
router.get("/my/today", attendanceController.getTodayMyAttendance);
router.get("/my", attendanceController.listMyAttendance);
router.post(
  "/check-in",
  validateRequest({ body: checkInSchema }),
  attendanceController.checkIn
);
router.post(
  "/check-out",
  validateRequest({ body: checkOutSchema }),
  attendanceController.checkOut
);
router.post(
  "/:id/correction",
  validateRequest({ body: requestCorrectionSchema }),
  attendanceController.requestCorrection
);

// Admin/HR routes
router.get("/", requireAdminOrHR, attendanceController.listAllAttendance);
router.get("/reports", requireAdminOrHR, attendanceController.getAttendanceReport);
router.post(
  "/manual",
  requireAdminOrHR,
  validateRequest({ body: manualAttendanceSchema }),
  attendanceController.manualAttendance
);
router.patch(
  "/:id/correction/review",
  requireAdminOrHR,
  validateRequest({ body: reviewCorrectionSchema }),
  attendanceController.reviewCorrection
);

export default router;
