import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { config } from "../config/env.js";

export function corsMiddleware() {
  return cors({
    origin(origin, cb) {
      // Non-browser clients (curl, health checks, cron) send no Origin header.
      if (!origin) return cb(null, true);
      if (config.corsOrigins.includes(origin)) return cb(null, true);
      return cb(null, false);
    },
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600,
  });
}

/** Strips keys starting with "$" or containing "." from bodies and queries (MongoDB operator injection). */
export function sanitize(req, _res, next) {
  const clean = (v, depth = 0) => {
    if (depth > 8) return undefined;
    if (Array.isArray(v)) return v.map((x) => clean(x, depth + 1));
    if (v && typeof v === "object") {
      const out = {};
      for (const [k, val] of Object.entries(v)) {
        if (k.startsWith("$") || k.includes(".")) continue;
        out[k] = clean(val, depth + 1);
      }
      return out;
    }
    return v;
  };
  if (req.body) req.body = clean(req.body);
  if (req.query) {
    const q = clean({ ...req.query });
    Object.defineProperty(req, "query", { value: q, writable: true, configurable: true });
  }
  next();
}

export const generalLimiter = rateLimit({ windowMs: 60_000, limit: () => config.rateLimitPerMinute, standardHeaders: "draft-7", legacyHeaders: false });
export const writeLimiter = rateLimit({ windowMs: 60_000, limit: () => config.writeRateLimitPerMinute, standardHeaders: "draft-7", legacyHeaders: false });
export const authLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false });
