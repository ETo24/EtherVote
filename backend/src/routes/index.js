import { Router } from "express";
import * as pub from "../controllers/publicController.js";
import * as adm from "../controllers/adminController.js";
import * as auth from "../controllers/authController.js";
import { requireAdmin } from "../middleware/auth.js";
import { authLimiter, writeLimiter } from "../middleware/security.js";

const r = Router();

// ---- public, read-mostly
r.get("/health", pub.health);
r.get("/config", pub.publicConfig);
r.get("/elections", pub.listElections);
r.get("/elections/:id", pub.getElection);
r.get("/elections/:id/results", pub.getResults);
r.get("/elections/:id/commitments", pub.getCommitments);
r.get("/sessions/:id", pub.getSession);
r.get("/voters/:address/history", pub.voterHistory);
r.post("/tx/confirm", writeLimiter, pub.confirmTx);
r.post("/sync", writeLimiter, pub.triggerSync);
r.get("/cron/sync", pub.cronSync);

// ---- wallet sign-in (SIWE)
r.get("/auth/nonce", authLimiter, auth.nonce);
r.post("/auth/login", authLimiter, auth.login);
r.post("/auth/logout", auth.logout);

// ---- administrator only
const a = Router();
a.use(requireAdmin);
a.get("/me", adm.me);
a.get("/dashboard", adm.dashboard);
a.post("/drafts", adm.createDraft);
a.get("/voters", adm.listVoters);
a.post("/voters/validate", adm.validateAddresses);
a.get("/sessions", adm.sessionsOverview);
a.post("/integrity/prepare", adm.prepare);
a.post("/integrity/verify", adm.verify);
a.get("/integrity/commitments", adm.listCommitmentDrafts);
a.get("/integrity/logs", adm.verificationLogs);
a.get("/integrity/report", adm.verificationReport);
a.get("/simulations", adm.listSimulations);
a.post("/simulations", adm.createSimulation);
a.get("/simulations/:id", adm.getSimulation);
a.post("/simulations/:id/tamper", adm.tamperSimulation);
a.post("/simulations/:id/verify", adm.verifySimulation);
a.post("/simulations/:id/reset", adm.resetSimulation);
a.get("/activity", adm.activity);
a.get("/transactions", adm.transactions);
a.post("/sync", adm.sync);
r.use("/admin", a);

export default r;
