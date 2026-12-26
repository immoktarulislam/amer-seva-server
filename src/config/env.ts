import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGODB_URI: z
    .string()
    .min(1)
    .default("mongodb://127.0.0.1:27017/smart_workforce"),
  MONGODB_DB_NAME: z.string().min(1).default("smart_workforce"),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters")
    .default("smart-workforce-dev-secret-key-please-change-in-prod-2026"),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:5000"),
  CLIENT_URL: z.string().url().default("http://localhost:3000"),
  ALLOWED_ORIGINS: z.string().optional().default(""),
  WEATHER_API_KEY: z.string().optional().default(""),
  WEATHER_PROVIDER: z.enum(["open-meteo", "openweathermap"]).default("open-meteo"),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === "true"),
});

export type Env = z.infer<typeof envSchema>;

export const env: Env = envSchema.parse(process.env);
