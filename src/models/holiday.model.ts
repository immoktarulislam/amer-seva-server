import mongoose, { Schema, type Document, type Model } from "mongoose";

export const HOLIDAY_TYPES = ["NATIONAL", "COMPANY", "OPTIONAL"] as const;
export type HolidayType = (typeof HOLIDAY_TYPES)[number];

export interface IHoliday extends Document {
  name: string;
  date: string; // YYYY-MM-DD
  year: number;
  type: HolidayType;
  isPaid: boolean;
  description?: string;
  createdBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const holidaySchema = new Schema<IHoliday>(
  {
    name: { type: String, required: true, trim: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/, unique: true },
    year: { type: Number, required: true, index: true },
    type: {
      type: String,
      enum: HOLIDAY_TYPES,
      required: true,
      default: "COMPANY",
    },
    isPaid: { type: Boolean, default: true },
    description: { type: String, trim: true },
    createdBy: { type: String },
  },
  {
    timestamps: true,
    collection: "holidays",
  }
);

export const HolidayModel: Model<IHoliday> =
  mongoose.models.Holiday || mongoose.model<IHoliday>("Holiday", holidaySchema);
