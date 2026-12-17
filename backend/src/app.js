import express from "express";
import helmet from "helmet";
import { connectDb } from "./config/db.js";
import { corsMiddleware, generalLimiter, sanitize } from "./middleware/security.js";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";
import routes from "./routes/index.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1); // Vercel / reverse proxy: rate limiting by client IP
  app.use(helmet());
  app.use(corsMiddleware());
  app.use(express.json({ limit: "300kb" }));
  app.use(sanitize);
  app.use(generalLimiter);

  app.get("/", (_req, res) => res.json({ service: "EtherVote API", docs: "/api/health" }));
  // Connect lazily (serverless-friendly) before any API route.
  app.use("/api", async (req, _res, next) => {
    if (req.path === "/config") return next();
    await connectDb();
    next();
  });
  app.use("/api", routes);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

export default createApp();
