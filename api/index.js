// Vercel serverless entrypoint for the Express API.
// The build step (tsc) compiles src/ -> dist/, and this handler boots the app
// once per warm lambda (reusing the cached MongoDB connection).
import { createApp } from "../dist/app.js";
import { initAuth } from "../dist/config/auth.js";
import { connectDatabase } from "../dist/config/db.js";
import { getOrCreateCompanySettings } from "../dist/services/settings.service.js";

let appPromise = null;

function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      await connectDatabase();
      initAuth();
      await getOrCreateCompanySettings();
      return createApp();
    })().catch((error) => {
      appPromise = null;
      throw error;
    });
  }
  return appPromise;
}

export default async function handler(req, res) {
  try {
    const app = await getApp();
    return app(req, res);
  } catch (error) {
    console.error("[Vercel API] Bootstrap failed:", error);
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        success: false,
        error: {
          code: "BOOTSTRAP_FAILED",
          message:
            process.env.NODE_ENV === "production"
              ? "Server failed to initialize"
              : String(error && error.message ? error.message : error),
        },
      })
    );
  }
}
