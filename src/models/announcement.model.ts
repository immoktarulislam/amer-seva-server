import mongoose, { Schema, type Document, type Model } from "mongoose";

export const ANNOUNCEMENT_PRIORITIES = ["NORMAL", "IMPORTANT", "URGENT"] as const;
export type AnnouncementPriority = (typeof ANNOUNCEMENT_PRIORITIES)[number];

export interface IAnnouncement extends Document {
  title: string;
  content: string;
  priority: AnnouncementPriority;
  isPinned: boolean;
  expiresAt?: Date;
  createdBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const announcementSchema = new Schema<IAnnouncement>(
  {
    title: { type: String, required: true, trim: true },
    content: { type: String, required: true, trim: true },
    priority: {
      type: String,
      enum: ANNOUNCEMENT_PRIORITIES,
      default: "NORMAL",
    },
    isPinned: { type: Boolean, default: false },
    expiresAt: { type: Date },
    createdBy: { type: String },
  },
  {
    timestamps: true,
    collection: "announcements",
  }
);

announcementSchema.index({ isPinned: -1, createdAt: -1 });

export const AnnouncementModel: Model<IAnnouncement> =
  mongoose.models.Announcement ||
  mongoose.model<IAnnouncement>("Announcement", announcementSchema);
