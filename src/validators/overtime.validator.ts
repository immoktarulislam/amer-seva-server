import { z } from "zod";

export const reviewOvertimeSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  approvedMinutes: z.coerce.number().int().min(0).optional(),
  rateMultiplier: z.coerce.number().min(1).max(5).optional(),
  reviewNote: z.string().max(500).optional(),
});
