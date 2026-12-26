import type { Types } from "mongoose";
import { AuditLogModel } from "../models/audit-log.model.js";

export interface AuditLogInput {
  actorUserId: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  targetEmployeeId?: Types.ObjectId | string;
  previousValue?: Record<string, unknown>;
  newValue?: Record<string, unknown>;
  ipAddress?: string;
}

export async function recordAuditLog(input: AuditLogInput): Promise<void> {
  try {
    await AuditLogModel.create({
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      targetEmployeeId: input.targetEmployeeId,
      previousValue: input.previousValue,
      newValue: input.newValue,
      ipAddress: input.ipAddress,
    });
  } catch (error) {
    // Audit log failures should not crash primary operations, but must be logged
    console.error("[AuditLogError]", error);
  }
}
