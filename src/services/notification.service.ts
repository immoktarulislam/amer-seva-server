import { NotificationModel, type NotificationType } from "../models/notification.model.js";
import { UserModel } from "../models/user.model.js";

export async function createNotification(input: {
  recipientUserId: string;
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
}) {
  return NotificationModel.create(input);
}

export async function notifyAdmins(input: {
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
}) {
  const admins = await UserModel.find({
    role: { $in: ["SUPER_ADMIN", "HR_ADMIN"] },
    isActive: true,
  })
    .select("_id")
    .lean();

  if (admins.length === 0) return;

  await NotificationModel.insertMany(
    admins.map((admin) => ({
      recipientUserId: String(admin._id),
      type: input.type,
      title: input.title,
      message: input.message,
      link: input.link,
    }))
  );
}
