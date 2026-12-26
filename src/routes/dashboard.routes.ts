import { Router } from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdminOrHR } from "../middleware/rbac.middleware.js";
import {
  getAdminDashboardOverview,
  getEmployeePortalOverview,
} from "../services/dashboard.service.js";
import { getCompanyWeather } from "../services/weather.service.js";
import { ApiError } from "../utils/api-error.js";

const router = Router();

router.use(requireAuth);

router.get("/admin", requireAdminOrHR, async (_req, res, next) => {
  try {
    const data = await getAdminDashboardOverview();
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get("/portal", async (req, res, next) => {
  try {
    if (!req.employee) {
      throw ApiError.forbidden("No employee profile linked to your account");
    }
    const data = await getEmployeePortalOverview(req.employee);
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.get("/weather", async (_req, res, next) => {
  try {
    const data = await getCompanyWeather();
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
