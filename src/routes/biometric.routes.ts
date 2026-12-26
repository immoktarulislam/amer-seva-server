import { Router } from "express";
import * as biometricController from "../controllers/biometric.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireAdminOrHR } from "../middleware/rbac.middleware.js";
import { validateRequest } from "../middleware/validate.middleware.js";
import { importBiometricCsvSchema } from "../validators/biometric.validator.js";

const router = Router();

router.use(requireAuth, requireAdminOrHR);

router.get("/template", biometricController.downloadBiometricTemplate);
router.get("/imports", biometricController.getBiometricImports);
router.get("/punches", biometricController.getBiometricPunches);
router.post(
  "/import",
  validateRequest({ body: importBiometricCsvSchema }),
  biometricController.importBiometric
);

export default router;
