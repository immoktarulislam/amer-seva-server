import { createApp } from "./app.js";
import { initAuth } from "./config/auth.js";
import { connectDatabase } from "./config/db.js";
import { env } from "./config/env.js";
import { getOrCreateCompanySettings } from "./services/settings.service.js";

async function bootstrap() {
  await connectDatabase();
  initAuth();
  await getOrCreateCompanySettings();

  const app = createApp();

  app.listen(env.PORT, () => {
    console.log(
      `[amer-porichoi API] Running on ${env.BETTER_AUTH_URL} (env: ${env.NODE_ENV})`
    );
  });
}

bootstrap().catch((error) => {
  console.error("[amer-porichoi API] Failed to start:", error);
  process.exit(1);
});
