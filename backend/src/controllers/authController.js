import { z } from "zod";
import * as svc from "../services/authService.js";
import { bearer } from "../middleware/auth.js";
import { logActivity } from "../services/activityLog.js";

export async function nonce(_req, res) {
  res.json(await svc.issueNonce());
}

export async function login(req, res) {
  const body = z.object({ message: z.string().max(2000), signature: z.string().max(200) }).parse(req.body || {});
  const result = await svc.login({ ...body, userAgent: req.get("user-agent") });
  await logActivity({ actor: result.address, action: "ADMIN_SIGN_IN" });
  res.json(result);
}

export async function logout(req, res) {
  await svc.logout(bearer(req));
  res.json({ ok: true });
}
