import {
  CompanySettingsModel,
  type ICompanySettings,
} from "../models/company-settings.model.js";
import { APP_NAME } from "../config/app-info.js";

const LEGACY_DEFAULT_COMPANY_NAMES = new Set(["Smart Workforce", "smart-workforce"]);

export async function getOrCreateCompanySettings(): Promise<ICompanySettings> {
  let settings = await CompanySettingsModel.findOne({ singletonKey: "DEFAULT" });
  if (!settings) {
    settings = await CompanySettingsModel.create({ singletonKey: "DEFAULT" });
  } else if (
    !settings.companyName ||
    LEGACY_DEFAULT_COMPANY_NAMES.has(settings.companyName.trim())
  ) {
    settings.companyName = APP_NAME;
    await settings.save();
  }
  return settings;
}

export async function updateCompanySettings(
  patch: Partial<ICompanySettings>
): Promise<ICompanySettings> {
  const settings = await getOrCreateCompanySettings();
  Object.assign(settings, patch);
  await settings.save();
  return settings;
}
