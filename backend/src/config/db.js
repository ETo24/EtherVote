import mongoose from "mongoose";
import { config } from "./env.js";

mongoose.set("strictQuery", true);

// Serverless functions are reused between requests; cache the connection promise globally.
const g = globalThis;
g.__ethervoteMongo ??= { promise: null };

export async function connectDb() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  if (!config.mongoUri) throw Object.assign(new Error("MONGODB_URI is not configured"), { status: 503 });
  if (!g.__ethervoteMongo.promise) {
    g.__ethervoteMongo.promise = mongoose
      .connect(config.mongoUri, { dbName: config.mongoDbName, serverSelectionTimeoutMS: 8000, maxPoolSize: 10 })
      .then(async (m) => {
        await Promise.all(Object.values(m.models).map((model) => model.syncIndexes().catch(() => model.init())));
        return m.connection;
      })
      .catch((err) => {
        g.__ethervoteMongo.promise = null;
        throw err;
      });
  }
  return g.__ethervoteMongo.promise;
}

export function dbState() {
  return ["disconnected", "connected", "connecting", "disconnecting"][mongoose.connection.readyState] || "unknown";
}
