import { getAddress, isAddress } from "ethers";
import { z } from "zod";
import { chain } from "../config/chain.js";
import { config } from "../config/env.js";
import {
  AdminActivityLog,
  BlockchainTransaction,
  Election,
  IntegrityCommitment,
  MetadataDraft,
  TamperSimulation,
  VerificationLog,
  Vote,
  Voter,
  VotingSession,
} from "../models/index.js";
import { logActivity } from "../services/activityLog.js";
import { prepareCommitment, verifyRecords } from "../services/integrityService.js";
import { getSyncStatus, syncChain } from "../services/syncService.js";
import * as tamperSvc from "../services/tamperService.js";
import { candidateMetadataDoc, electionMetadataDoc, hashDoc, sessionMetadataDoc } from "../utils/canonical.js";
import { badRequest } from "../utils/errors.js";

const STATUSES = ["DRAFT", "SCHEDULED", "OPEN", "PAUSED", "CLOSED", "FINALIZED"];
const text = (max) => z.string().trim().max(max);
const url = z.union([z.literal(""), z.string().trim().url().max(500).refine((u) => /^https:\/\//.test(u), "Image URL must use https")]);

const draftSchemas = {
  election: z.object({
    title: text(140).min(3),
    description: text(4000).min(1),
    category: text(80).min(1),
    timezone: text(64).refine((tz) => {
      try {
        Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Unknown IANA time zone"),
    imageUrl: url.default(""),
  }),
  candidate: z.object({
    electionId: z.coerce.number().int().positive(),
    name: text(120).min(1),
    description: text(2000).default(""),
    imageUrl: url.default(""),
  }),
  session: z.object({
    electionId: z.coerce.number().int().positive(),
    title: text(140).min(1),
    description: text(2000).default(""),
  }),
};
const docBuilders = { election: electionMetadataDoc, candidate: candidateMetadataDoc, session: sessionMetadataDoc };

/** Stores off-chain metadata and returns the SHA-256 hash the admin must put in the contract call. */
export async function createDraft(req, res) {
  const { kind, data } = z.object({ kind: z.enum(["election", "candidate", "session"]), data: z.record(z.any()) }).parse(req.body);
  const clean = draftSchemas[kind].parse(data);
  const { canonical, hash } = hashDoc(docBuilders[kind](clean));
  await MetadataDraft.updateOne({ kind, hash }, { $setOnInsert: { kind, hash, data: clean, createdBy: req.admin } }, { upsert: true });
  await logActivity({ actor: req.admin, action: `DRAFT_${kind.toUpperCase()}_PREPARED`, electionId: clean.electionId, details: { hash, title: clean.title || clean.name } });
  res.status(201).json({ kind, hash, canonical, data: clean });
}

export async function dashboard(_req, res) {
  const byStatus = await Election.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]);
  const statusCounts = Object.fromEntries(STATUSES.map((s) => [s, byStatus.find((b) => b._id === s)?.n || 0]));
  const since = Math.floor(Date.now() / 1000) - 14 * 86400;
  const [totalVotes, chainVotes, txByDay, txTotals, recent, latestVerifications, sync] = await Promise.all([
    Vote.countDocuments({ status: "CONFIRMED" }),
    Election.aggregate([{ $group: { _id: null, n: { $sum: "$totalVotes" } } }]),
    BlockchainTransaction.aggregate([
      { $match: { blockTimestamp: { $gte: since } } },
      {
        $group: {
          _id: { day: { $dateToString: { format: "%Y-%m-%d", date: { $toDate: { $multiply: ["$blockTimestamp", 1000] } } } }, status: "$status" },
          n: { $sum: 1 },
        },
      },
      { $sort: { "_id.day": 1 } },
    ]),
    BlockchainTransaction.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    AdminActivityLog.find().sort({ createdAt: -1 }).limit(15).lean(),
    VerificationLog.aggregate([
      { $match: { target: "PRODUCTION" } },
      { $sort: { verifiedAt: -1 } },
      { $group: { _id: "$electionId", status: { $first: "$status" }, verifiedAt: { $first: "$verifiedAt" }, version: { $first: "$commitmentVersion" } } },
      { $sort: { _id: -1 } },
    ]),
    getSyncStatus(),
  ]);
  res.json({
    elections: { total: Object.values(statusCounts).reduce((a, b) => a + b, 0), byStatus: statusCounts },
    votes: { offChainConfirmedRecords: totalVotes, onChainTotal: chainVotes[0]?.n || 0 },
    transactions: { byStatus: Object.fromEntries(txTotals.map((t) => [t._id, t.n])), last14Days: txByDay.map((t) => ({ day: t._id.day, status: t._id.status, count: t.n })) },
    integrity: latestVerifications.map((v) => ({ electionId: v._id, status: v.status, verifiedAt: v.verifiedAt, commitmentVersion: v.version })),
    recentActivity: recent.map(({ _id, __v, ...a }) => a),
    sync,
  });
}

export async function listVoters(req, res) {
  const q = z.object({ electionId: z.coerce.number().int().positive(), search: z.string().max(42).optional(), includeRevoked: z.enum(["true", "false"]).optional() }).parse(req.query);
  const filter = { electionId: q.electionId };
  if (q.includeRevoked !== "true") filter.registered = true;
  if (q.search) filter.address = { $regex: "^" + q.search.toLowerCase().replace(/[^0-9a-fx]/g, "") };
  const voters = await Voter.find(filter).sort({ createdAt: -1 }).limit(1000).lean();
  const voted = new Set(await Vote.distinct("voter", { electionId: q.electionId }));
  res.json({ voters: voters.map(({ _id, __v, ...v }) => ({ ...v, hasVoted: voted.has(v.address) })), total: await Voter.countDocuments(filter) });
}

/** Validates a pasted / uploaded list of wallet addresses before the admin registers them on-chain. */
export async function validateAddresses(req, res) {
  const { text: raw, electionId } = z.object({ text: z.string().max(200_000), electionId: z.coerce.number().int().positive().optional() }).parse(req.body);
  const tokens = raw.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean);
  const valid = [];
  const invalid = [];
  const seen = new Set();
  let duplicates = 0;
  for (const t of tokens) {
    if (!isAddress(t)) {
      invalid.push(t);
      continue;
    }
    const a = getAddress(t);
    if (a === "0x0000000000000000000000000000000000000000") {
      invalid.push(t);
      continue;
    }
    if (seen.has(a)) {
      duplicates++;
      continue;
    }
    seen.add(a);
    valid.push(a);
  }
  let alreadyRegistered = [];
  if (electionId) {
    const existing = await Voter.find({ electionId, registered: true, address: { $in: valid.map((v) => v.toLowerCase()) } }).lean();
    alreadyRegistered = existing.map((e) => getAddress(e.address));
  }
  const toRegister = valid.filter((v) => !alreadyRegistered.includes(v));
  const batches = [];
  for (let i = 0; i < toRegister.length; i += 200) batches.push(toRegister.slice(i, i + 200));
  res.json({ valid, invalid, duplicates, alreadyRegistered, toRegister, batches });
}

export async function prepare(req, res) {
  const body = z.object({ electionId: z.coerce.number().int().positive(), sessionId: z.coerce.number().int().min(0).default(0) }).parse(req.body);
  const result = await prepareCommitment({ ...body, admin: req.admin });
  await logActivity({ actor: req.admin, action: "COMMITMENT_PREPARED", electionId: body.electionId, sessionId: body.sessionId, details: { sha256Hash: result.sha256Hash, recordCount: result.recordCount, upToBlock: result.upToBlock } });
  res.json(result);
}

export async function verify(req, res) {
  const body = z.object({ electionId: z.coerce.number().int().positive(), version: z.coerce.number().int().positive().optional() }).parse(req.body);
  const log = await verifyRecords({ electionId: body.electionId, version: body.version, admin: req.admin });
  await logActivity({ actor: req.admin, action: "INTEGRITY_VERIFIED_RUN", electionId: body.electionId, details: { status: log.status, version: log.commitmentVersion } });
  res.json(log);
}

const logFilter = z.object({
  electionId: z.coerce.number().int().positive().optional(),
  sessionId: z.coerce.number().int().min(0).optional(),
  status: z.enum(["INTEGRITY_VERIFIED", "TAMPERING_DETECTED", "NO_COMMITMENT_FOUND", "VERIFICATION_PENDING", "VERIFICATION_ERROR"]).optional(),
  target: z.enum(["PRODUCTION", "SIMULATION"]).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(100),
});

export async function verificationLogs(req, res) {
  const q = logFilter.parse(req.query);
  const f = {};
  for (const k of ["electionId", "sessionId", "status", "target"]) if (q[k] !== undefined) f[k] = q[k];
  const logs = await VerificationLog.find(f).sort({ verifiedAt: -1 }).limit(q.limit).lean();
  res.json({ logs });
}

export async function verificationReport(req, res) {
  const q = logFilter.extend({ format: z.enum(["csv", "json"]).default("csv") }).parse(req.query);
  const f = {};
  for (const k of ["electionId", "sessionId", "status", "target"]) if (q[k] !== undefined) f[k] = q[k];
  const logs = await VerificationLog.find(f).sort({ verifiedAt: -1 }).limit(q.limit).lean();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  await logActivity({ actor: req.admin, action: "REPORT_DOWNLOADED", details: { format: q.format, count: logs.length } });
  if (q.format === "json") {
    res.setHeader("Content-Disposition", `attachment; filename="ethervote-verification-${stamp}.json"`);
    return res.json({ generatedAt: new Date().toISOString(), chainId: config.chainId, contract: config.contractAddress, filters: f, logs });
  }
  const cols = ["verifiedAt", "target", "electionId", "sessionId", "commitmentVersion", "status", "recordsChecked", "onChainRecordCount", "upToBlock", "onChainHash", "calculatedHash", "onChainRecomputedHash", "commitmentTxHash", "verifiedBy", "discrepancyCount", "discrepancies", "message"];
  const esc = (v) => {
    const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = logs.map((l) =>
    cols
      .map((c) =>
        esc(
          c === "discrepancyCount"
            ? l.discrepancies?.length || 0
            : c === "discrepancies"
              ? (l.discrepancies || []).map((d) => `${d.type}${d.field ? ":" + d.field : ""}${d.expected !== undefined ? ` expected=${d.expected}` : ""}${d.actual !== undefined ? ` actual=${d.actual}` : ""}`).join(" | ")
              : l[c]
        )
      )
      .join(",")
  );
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="ethervote-verification-${stamp}.csv"`);
  res.send([cols.join(","), ...rows].join("\n"));
}

export async function listCommitmentDrafts(req, res) {
  const q = z.object({ electionId: z.coerce.number().int().positive().optional() }).parse(req.query);
  const items = await IntegrityCommitment.find(q.electionId ? { electionId: q.electionId } : {}).sort({ createdAt: -1 }).limit(200).lean();
  res.json({ commitments: items });
}

// ------------------------------------------------------------ tampering simulation
const objectId = z.string().regex(/^[0-9a-f]{24}$/);

export async function createSimulation(req, res) {
  const body = z.object({ electionId: z.coerce.number().int().positive(), version: z.coerce.number().int().positive().optional(), title: z.string().max(140).optional() }).parse(req.body);
  res.status(201).json(await tamperSvc.createSimulation({ ...body, admin: req.admin }));
}
export async function listSimulations(_req, res) {
  const sims = await TamperSimulation.find().sort({ createdAt: -1 }).limit(50).select("-originalRecords -workingRecords").lean();
  res.json({ simulations: sims });
}
export async function getSimulation(req, res) {
  res.json(await tamperSvc.getSimulation(objectId.parse(req.params.id)));
}
export async function tamperSimulation(req, res) {
  const body = z
    .object({
      action: z.enum(["MODIFY_FIELD", "DELETE_RECORD", "INSERT_RECORD"]).default("MODIFY_FIELD"),
      recordIndex: z.number().int().min(0).optional(),
      field: z.string().max(40).optional(),
      value: z.union([z.string().max(200), z.number(), z.record(z.string().max(200))]).optional(),
    })
    .parse(req.body);
  res.json(await tamperSvc.tamper(objectId.parse(req.params.id), body, req.admin));
}
export async function verifySimulation(req, res) {
  res.json(await tamperSvc.verifySimulation(objectId.parse(req.params.id), req.admin));
}
export async function resetSimulation(req, res) {
  res.json(await tamperSvc.resetSimulation(objectId.parse(req.params.id), req.admin));
}

// ------------------------------------------------------------ monitoring
export async function activity(req, res) {
  const q = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100), electionId: z.coerce.number().int().positive().optional(), source: z.enum(["API", "CHAIN"]).optional() }).parse(req.query);
  const f = {};
  if (q.electionId) f.electionId = q.electionId;
  if (q.source) f.source = q.source;
  res.json({ activity: await AdminActivityLog.find(f).sort({ createdAt: -1 }).limit(q.limit).lean() });
}

export async function transactions(req, res) {
  const q = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100), electionId: z.coerce.number().int().positive().optional(), status: z.enum(["PENDING", "CONFIRMED", "FAILED"]).optional() }).parse(req.query);
  const f = {};
  if (q.electionId) f.electionId = q.electionId;
  if (q.status) f.status = q.status;
  res.json({ transactions: await BlockchainTransaction.find(f).sort({ blockNumber: -1, createdAt: -1 }).limit(q.limit).lean() });
}

export async function sessionsOverview(req, res) {
  const q = z.object({ electionId: z.coerce.number().int().positive().optional() }).parse(req.query);
  const sessions = await VotingSession.find(q.electionId ? { electionId: q.electionId } : {}).sort({ sessionId: -1 }).limit(200).lean();
  res.json({ sessions });
}

export async function sync(_req, res) {
  res.json(await syncChain());
}

export async function me(req, res) {
  const { contract } = chain();
  const [owner, admins] = await Promise.all([contract.owner(), contract.getAdmins()]);
  res.json({ address: req.admin, isOwner: owner.toLowerCase() === req.admin, owner, admins });
}

export function assertBody(req) {
  if (!req.body || typeof req.body !== "object") throw badRequest("JSON body required");
}
