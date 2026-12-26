import mongoose, { Schema, type Document, type Model } from "mongoose";

export const NOTIFICATION_TYPES = [
  "ATTENDANCE",
  "OVERTIME",
  "PAYROLL",
  "LEAVE",
  "ANNOUNCEMENT",
  "SYSTEM",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface INotification extends Document {
  recipientUserId: string;
  type: NotificationType;
  title: string;
  message: string;
  link?: string;
  isRead: boolean;
  readAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    recipientUserId: { type: String, required: true, index: true },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      default: "SYSTEM",
    },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    link: { type: String, trim: true },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date },
  },
  {
    timestamps: true,
    collection: "notifications",
  }
);

notificationSchema.index({ recipientUserId: 1, isRead: 1, createdAt: -1 });

export const NotificationModel: Model<INotification> =
  mongoose.models.Notification ||
  mongoose.model<INotification>("Notification", notificationSchema);
