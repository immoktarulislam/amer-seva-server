import type { NextFunction, Request, Response } from "express";
import {
  BIOMETRIC_TEMPLATE_CSV,
  importBiometricCsv,
  listBiometricImports,
  listEmployeeBiometricPunches,
} from "../services/biometric.service.js";
import { ApiError } from "../utils/api-error.js";

export async function importBiometric(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const summary = await importBiometricCsv(
      { csv: req.body.csv, fileName: req.body.fileName },
      {
        userId: req.user!.id,
        role: req.user!.role,
        ipAddress: req.ip,
      }
    );
    res.status(201).json({ success: true, data: summary });
  } catch (error) {
    next(error);
  }
}

export async function getBiometricImports(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const items = await listBiometricImports();
    res.json({ success: true, data: items });
  } catch (error) {
    next(error);
  }
}

export async function downloadBiometricTemplate(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="biometric-import-template.csv"'
    );
    res.send(`${BIOMETRIC_TEMPLATE_CSV}\n`);
  } catch (error) {
    next(error);
  }
}

export async function getBiometricPunches(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const employeeId = req.query.employeeId;
    if (typeof employeeId !== "string" || !employeeId.trim()) {
      throw ApiError.badRequest("employeeId query parameter is required");
    }
    const dateFrom =
      typeof req.query.from === "string" ? req.query.from.trim() : undefined;
    const dateTo =
      typeof req.query.to === "string" ? req.query.to.trim() : undefined;
    const items = await listEmployeeBiometricPunches(
      employeeId.trim(),
      dateFrom || undefined,
      dateTo || undefined
    );
    res.json({ success: true, data: items });
  } catch (error) {
    next(error);
  }
}
