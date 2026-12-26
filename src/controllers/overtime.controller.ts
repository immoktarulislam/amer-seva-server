import type { NextFunction, Request, Response } from "express";
import {
  listOvertimeRecords,
  reviewOvertimeRecord,
} from "../services/overtime.service.js";
import { ApiError } from "../utils/api-error.js";

export async function listMyOvertime(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.employee) {
      throw ApiError.forbidden("No employee profile linked to your account");
    }
    const result = await listOvertimeRecords(
      req.query as Record<string, unknown>,
      req.employee._id
    );
    res.json({ success: true, data: result.items, meta: result.meta });
  } catch (error) {
    next(error);
  }
}

export async function listAllOvertime(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = await listOvertimeRecords(
      req.query as Record<string, unknown>
    );
    res.json({ success: true, data: result.items, meta: result.meta });
  } catch (error) {
    next(error);
  }
}

export async function reviewOvertime(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const updated = await reviewOvertimeRecord(req.params.id!, req.body, {
      userId: req.user!.id,
      role: req.user!.role,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
}
