import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import type { Db } from "mongodb";
import { env } from "./env.js";
import { getNativeDb } from "./db.js";

function normalizeOrigin(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export function getTrustedOrigins(): string[] {
  const origins = [env.CLIENT_URL, env.BETTER_AUTH_URL];
  if (env.ALLOWED_ORIGINS) {
    origins.push(...env.ALLOWED_ORIGINS.split(","));
  }
  if (env.NODE_ENV !== "production") {
    origins.push("http://localhost:3000", "http://127.0.0.1:3000");
  }
  return Array.from(
    new Set(origins.map(normalizeOrigin).filter((origin) => origin.length > 0))
  );
}

function createAuthInstance(db: Db) {
  return betterAuth({
    database: mongodbAdapter(db),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: normalizeOrigin(env.BETTER_AUTH_URL),
    basePath: "/api/auth",
    trustedOrigins: getTrustedOrigins(),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      autoSignIn: true,
    },
    user: {
      modelName: "users",
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "EMPLOYEE",
          input: false,
        },
        employeeId: {
          type: "string",
          required: false,
          input: false,
        },
        isActive: {
          type: "boolean",
          required: false,
          defaultValue: true,
          input: false,
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // 1 day
    },
    advanced: {
      useSecureCookies: env.COOKIE_SECURE,
    },
  });
}

export type AuthInstance = ReturnType<typeof createAuthInstance>;

let authInstance: AuthInstance | null = null;

export function initAuth(db?: Db): AuthInstance {
  const targetDb = db ?? getNativeDb();
  authInstance = createAuthInstance(targetDb);
  return authInstance;
}

export function getAuth(): AuthInstance {
  if (!authInstance) {
    authInstance = createAuthInstance(getNativeDb());
  }
  return authInstance;
}

export function resetAuth(): void {
  authInstance = null;
}
