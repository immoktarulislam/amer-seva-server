import type { NextFunction, Request, Response } from "express";
import { AnnouncementModel } from "../models/announcement.model.js";
import { AuditLogModel } from "../models/audit-log.model.js";
import { NotificationModel } from "../models/notification.model.js";
import { UserModel } from "../models/user.model.js";
import { recordAuditLog } from "../services/audit-log.service.js";
import {
  getOrCreateCompanySettings,
  updateCompanySettings,
} from "../services/settings.service.js";
import { ApiError } from "../utils/api-error.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";

// Announcements
export async function listAnnouncements(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const now = new Date();
    const items = await AnnouncementModel.find({
      $or: [{ expiresAt: { $exists: false } }, { expiresAt: null }, { expiresAt: { $gt: now } }],
    })
      .sort({ isPinned: -1, createdAt: -1 })
      .limit(30)
      .lean();

    res.json({ success: true, data: items });
  } catch (error) {
    next(error);
  }
}

export async function createAnnouncement(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const item = await AnnouncementModel.create({
      ...req.body,
      createdBy: req.user!.id,
    });

    const activeUsers = await UserModel.find({ isActive: true }).select("_id").lean();
    if (activeUsers.length > 0) {
      await NotificationModel.insertMany(
        activeUsers.map((u) => ({
          recipientUserId: String(u._id),
          type: "ANNOUNCEMENT",
          title: item.title,
          message: item.content.slice(0, 140),
          link: "/portal",
        }))
      );
    }

    res.status(201).json({ success: true, data: item });
  } catch (error) {
    next(error);
  }
}

export async function updateAnnouncement(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const updated = await AnnouncementModel.findByIdAndUpdate(
      req.params.id,
      { $set: req.body },
      { new: true, runValidators: true }
    );
    if (!updated) throw ApiError.notFound("Announcement not found");
    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}

export async function deleteAnnouncement(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const deleted = await AnnouncementModel.findByIdAndDelete(req.params.id);
    if (!deleted) throw ApiError.notFound("Announcement not found");
    res.json({ success: true, message: "Announcement deleted" });
  } catch (error) {
    next(error);
  }
}

// Notifications
export async function listMyNotifications(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const items = await NotificationModel.find({ recipientUserId: req.user!.id })
      .sort({ createdAt: -1 })
      .limit(40)
      .lean();

    const unreadCount = await NotificationModel.countDocuments({
      recipientUserId: req.user!.id,
      isRead: false,
    });

    res.json({ success: true, data: { items, unreadCount } });
  } catch (error) {
    next(error);
  }
}

export async function markNotificationRead(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const updated = await NotificationModel.findOneAndUpdate(
      { _id: req.params.id, recipientUserId: req.user!.id },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true }
    );
    if (!updated) throw ApiError.notFound("Notification not found");
    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}

export async function markAllNotificationsRead(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    await NotificationModel.updateMany(
      { recipientUserId: req.user!.id, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    res.json({ success: true, message: "All notifications marked as read" });
  } catch (error) {
    next(error);
  }
}

// Audit Logs (Admin/HR)
export async function listAuditLogs(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { page, limit, skip } = parsePagination(
      req.query as Record<string, unknown>,
      30,
      100
    );
    const filter: Record<string, unknown> = {};
    if (typeof req.query.resourceType === "string" && req.query.resourceType) {
      filter.resourceType = req.query.resourceType;
    }
    if (typeof req.query.action === "string" && req.query.action) {
      filter.action = req.query.action;
    }

    const [items, total] = await Promise.all([
      AuditLogModel.find(filter)
        .populate("targetEmployeeId", "employeeCode fullName")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AuditLogModel.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: items,
      meta: buildPaginationMeta(total, page, limit),
    });
  } catch (error) {
    next(error);
  }
}

// Company Settings
export async function getSettings(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const settings = await getOrCreateCompanySettings();
    res.json({ success: true, data: settings });
  } catch (error) {
    next(error);
  }
}

export async function patchSettings(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const previous = await getOrCreateCompanySettings();
    const prevSnapshot = previous.toObject();
    const updated = await updateCompanySettings(req.body);

    await recordAuditLog({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: "COMPANY_SETTINGS_UPDATED",
      resourceType: "companySettings",
      resourceId: updated._id.toString(),
      previousValue: {
        payrollPolicy: prevSnapshot.payrollPolicy,
        attendancePolicy: prevSnapshot.attendancePolicy,
      },
      newValue: {
        payrollPolicy: updated.payrollPolicy,
        attendancePolicy: updated.attendancePolicy,
      },
      ipAddress: req.ip,
    });

    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}
