import rateLimitImport from "express-rate-limit";
import type { RequestHandler } from "express";
import { env } from "../config/env.js";

interface RateLimitOptions {
  windowMs?: number;
  max?: number;
  standardHeaders?: boolean | "draft-6" | "draft-7" | "draft-8";
  legacyHeaders?: boolean;
  message?: unknown;
}

type RateLimitFactory = (options?: RateLimitOptions) => RequestHandler;

// Resolve the callable factory across CJS/ESM interop environments (local + Vercel build).
const rateLimit = ((rateLimitImport as unknown as { default?: RateLimitFactory }).default ??
  (rateLimitImport as unknown as RateLimitFactory)) as RateLimitFactory;

const isTest = env.NODE_ENV === "test";

export const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 10000 : 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "RATE_LIMIT_EXCEEDED",
      message: "Too many requests, please try again later.",
    },
  },
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: "AUTH_RATE_LIMIT_EXCEEDED",
      message: "Too many authentication attempts. Please try again later.",
    },
  },
});
