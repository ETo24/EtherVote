import { ZodError } from "zod";

export function notFoundHandler(req, res) {
  res.status(404).json({ error: "Not found", path: req.path });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: "Validation failed", details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
  }
  if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON body" });
  const status = err.status && Number.isInteger(err.status) ? err.status : 500;
  if (status >= 500) console.error("[error]", req.method, req.path, err);
  res.status(status).json({
    error: status >= 500 && process.env.NODE_ENV === "production" ? "Internal server error" : err.message,
    ...(err.details ? { details: err.details } : {}),
  });
}
