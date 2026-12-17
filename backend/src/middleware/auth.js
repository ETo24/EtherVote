import { isAdminOnChain, resolveSession } from "../services/authService.js";
import { forbidden, unauthorized } from "../utils/errors.js";

export function bearer(req) {
  const h = req.get("authorization") || "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : null;
}

/** Requires a valid admin session AND current on-chain admin rights. */
export async function requireAdmin(req, _res, next) {
  const session = await resolveSession(bearer(req));
  if (!session) throw unauthorized("Sign in with your administrator wallet");
  if (!(await isAdminOnChain(session.address))) throw forbidden("Wallet is no longer an administrator on-chain");
  req.admin = session.address;
  next();
}
