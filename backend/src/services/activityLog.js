import { AdminActivityLog } from "../models/index.js";

export async function logActivity({ actor, action, source = "API", electionId, sessionId, txHash, details }) {
  try {
    await AdminActivityLog.create({ actor: actor?.toLowerCase(), action, source, electionId, sessionId, txHash, details });
  } catch (err) {
    console.error("[activity-log] failed to write:", err.message);
  }
}
