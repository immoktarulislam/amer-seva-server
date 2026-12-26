import { Router } from "express";
import * as opsController from "../controllers/operations.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdminOrHR } from "../middleware/rbac.middleware.js";
import { validateRequest } from "../middleware/validate.middleware.js";
import {
  createAnnouncementSchema,
  updateAnnouncementSchema,
  updateCompanySettingsSchema,
} from "../validators/operations.validator.js";

export const announcementRouter = Router();
announcementRouter.use(requireAuth);
announcementRouter.get("/", opsController.listAnnouncements);
announcementRouter.post(
  "/",
  requireAdminOrHR,
  validateRequest({ body: createAnnouncementSchema }),
  opsController.createAnnouncement
);
announcementRouter.patch(
  "/:id",
  requireAdminOrHR,
  validateRequest({ body: updateAnnouncementSchema }),
  opsController.updateAnnouncement
);
announcementRouter.delete("/:id", requireAdminOrHR, opsController.deleteAnnouncement);

export const notificationRouter = Router();
notificationRouter.use(requireAuth);
notificationRouter.get("/", opsController.listMyNotifications);
notificationRouter.patch("/read-all", opsController.markAllNotificationsRead);
notificationRouter.patch("/:id/read", opsController.markNotificationRead);

export const auditLogRouter = Router();
auditLogRouter.use(requireAuth, requireAdminOrHR);
auditLogRouter.get("/", opsController.listAuditLogs);

export const settingsRouter = Router();
settingsRouter.use(requireAuth);
settingsRouter.get("/", opsController.getSettings);
settingsRouter.patch(
  "/",
  requireAdminOrHR,
  validateRequest({ body: updateCompanySettingsSchema }),
  opsController.patchSettings
);
