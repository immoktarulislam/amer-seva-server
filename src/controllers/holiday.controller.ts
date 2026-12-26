import type { NextFunction, Request, Response } from "express";
import { HolidayModel } from "../models/holiday.model.js";
import { ApiError } from "../utils/api-error.js";

export async function listHolidays(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const filter: Record<string, unknown> = {};
    if (req.query.year) filter.year = Number(req.query.year);
    if (typeof req.query.type === "string" && req.query.type) {
      filter.type = req.query.type;
    }

    const items = await HolidayModel.find(filter).sort({ date: 1 }).lean();
    res.json({ success: true, data: items });
  } catch (error) {
    next(error);
  }
}

export async function createHoliday(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const year = Number(String(req.body.date).slice(0, 4));
    const holiday = await HolidayModel.create({
      ...req.body,
      year,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: holiday });
  } catch (error) {
    next(error);
  }
}

export async function updateHoliday(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const patch = { ...req.body } as Record<string, unknown>;
    if (typeof patch.date === "string") {
      patch.year = Number(patch.date.slice(0, 4));
    }

    const updated = await HolidayModel.findByIdAndUpdate(
      req.params.id,
      { $set: patch },
      { new: true, runValidators: true }
    );
    if (!updated) {
      throw ApiError.notFound("Holiday not found");
    }
    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}

export async function deleteHoliday(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const deleted = await HolidayModel.findByIdAndDelete(req.params.id);
    if (!deleted) {
      throw ApiError.notFound("Holiday not found");
    }
    res.json({ success: true, message: "Holiday deleted" });
  } catch (error) {
    next(error);
  }
}
