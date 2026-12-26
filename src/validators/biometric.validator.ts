import { z } from "zod";

export const importBiometricCsvSchema = z.object({
  csv: z
    .string()
    .min(1, "CSV content is required")
    .max(1_500_000, "CSV is too large (maximum ~1.5 MB per import)"),
  fileName: z.string().trim().max(200).optional(),
});
