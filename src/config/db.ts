import mongoose from "mongoose";
import type { Db } from "mongodb";
import { env } from "./env.js";

let isConnected = false;

export async function connectDatabase(
  uri: string = env.MONGODB_URI,
  dbName: string = env.MONGODB_DB_NAME
): Promise<typeof mongoose> {
  if (isConnected && mongoose.connection.readyState === 1) {
    return mongoose;
  }

  mongoose.set("strictQuery", true);

  await mongoose.connect(uri, {
    dbName,
    autoIndex: true,
  });

  isConnected = true;
  return mongoose;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  isConnected = false;
}

export function getNativeDb(): Db {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error("Database must be connected before accessing native Db");
  }
  return mongoose.connection.db as unknown as Db;
}
