import { toNodeHandler } from "better-auth/node";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmetImport from "helmet";
import { getAuth, getTrustedOrigins } from "./config/auth.js";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware.js";
import {
  authRateLimiter,
  globalRateLimiter,
} from "./middleware/rate-limit.middleware.js";
import apiRouter from "./routes/index.js";

type HelmetFactory = (
  options?: Record<string, unknown>
) => (req: Request, res: Response, next: NextFunction) => void;

// Resolve helmet's callable factory across CJS/ESM interop environments (local + Vercel build).
const helmet = ((helmetImport as unknown as { default?: HelmetFactory }).default ??
  (helmetImport as unknown as HelmetFactory)) as HelmetFactory;

export function createApp() {
  const app = express();

  app.set("trust proxy", 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );

  app.use(
    cors({
      origin: getTrustedOrigins(),
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    })
  );

  app.use(globalRateLimiter);

  // Mount Better Auth handler BEFORE express.json()
  app.use("/api/auth", authRateLimiter);
  app.all("/api/auth/*", (req, res, next) => {
    Promise.resolve(toNodeHandler(getAuth())(req, res)).catch(next);
  });

  app.use(express.json({ limit: "4mb" }));
  app.use(express.urlencoded({ extended: true, limit: "4mb" }));

  app.use("/api", apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
