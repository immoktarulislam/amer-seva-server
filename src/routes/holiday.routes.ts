import { Router } from "express";
import * as holidayController from "../controllers/holiday.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdminOrHR } from "../middleware/rbac.middleware.js";
import { validateRequest } from "../middleware/validate.middleware.js";
import {
  createHolidaySchema,
  updateHolidaySchema,
} from "../validators/operations.validator.js";

const router = Router();

router.use(requireAuth);

router.get("/", holidayController.listHolidays);
router.post(
  "/",
  requireAdminOrHR,
  validateRequest({ body: createHolidaySchema }),
  holidayController.createHoliday
);
router.patch(
  "/:id",
  requireAdminOrHR,
  validateRequest({ body: updateHolidaySchema }),
  holidayController.updateHoliday
);
router.delete("/:id", requireAdminOrHR, holidayController.deleteHoliday);

export default router;
