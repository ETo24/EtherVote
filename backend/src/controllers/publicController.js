import { z } from "zod";
import { config } from "../config/env.js";
import { chain } from "../config/chain.js";
import { dbState } from "../config/db.js";
import {
  BlockchainTransaction,
  Candidate,
  Election,
  VerificationLog,
  Vote,
  VotingSession,
} from "../models/index.js";
import { maybeSync, syncChain, getSyncStatus } from "../services/syncService.js";
import { confirmTransaction } from "../services/txService.js";
import { listOnChainCommitments } from "../services/integrityService.js";
import { badRequest, notFound } from "../utils/errors.js";
import { num } from "../utils/format.js";

const idParam = z.coerce.number().int().positive();
/** Parses a numeric id from the URL. A malformed id (e.g. /elections/abc) is reported as "not found", not as a validation error. */
function parseId(v, what) {
  const r = idParam.safeParse(v);
  if (!r.success) throw notFound(`${what} not found`);
  return r.data;
}
const addressParam = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "Invalid wallet address");

export async function health(_req, res) {
  const out = { ok: true, service: "ethervote-backend", time: new Date().toISOString(), db: dbState(), chain: null };
  try {
    const { provider } = chain();
    const [block, net] = await Promise.all([provider.getBlockNumber(), provider._detectNetwork().catch(() => null)]);
    out.chain = { configuredChainId: config.chainId, rpcChainId: net ? Number(net.chainId) : null, latestBlock: block, contract: config.contractAddress };
    if (net && Number(net.chainId) !== config.chainId) out.ok = false;
  } catch (err) {
    out.ok = false;
    out.chain = { error: err.message };
  }
  if (out.db !== "connected") out.ok = false;
  try {
    out.sync = await getSyncStatus();
  } catch {
    /* db not ready */
  }
  res.status(out.ok ? 200 : 503).json(out);
}

export function publicConfig(_req, res) {
  res.json({
    chainId: config.chainId,
    chainName: config.chainName,
    contractAddress: config.contractAddress,
    explorerUrl: config.explorerUrl,
    minConfirmations: config.minConfirmations,
    deployBlock: config.deployBlock,
  });
}

function shapeElection(e, extra = {}) {
  if (!e) return null;
  const { _id, __v, ...rest } = e;
  return { ...rest, ...extra };
}

export async function listElections(req, res) {
  await maybeSync();
  const q = z
    .object({ status: z.enum(["DRAFT", "SCHEDULED", "OPEN", "PAUSED", "CLOSED", "FINALIZED"]).optional(), includeDrafts: z.enum(["true", "false"]).optional() })
    .parse(req.query);
  const filter = {};
  if (q.status) filter.status = q.status;
  else if (q.includeDrafts !== "true") filter.status = { $ne: "DRAFT" };
  const elections = await Election.find(filter).sort({ electionId: -1 }).lean();
  const ids = elections.map((e) => e.electionId);
  const sessions = await VotingSession.find({ electionId: { $in: ids } }).sort({ sessionId: 1 }).lean();
  res.json({
    elections: elections.map((e) =>
      shapeElection(e, {
        sessions: sessions.filter((s) => s.electionId === e.electionId).map(({ _id, __v, ...s }) => s),
      })
    ),
  });
}

export async function getElection(req, res) {
  await maybeSync();
  const id = parseId(req.params.id, "Election");
  const e = await Election.findOne({ electionId: id }).lean();
  if (!e) throw notFound("Election not found");
  const [candidates, sessions] = await Promise.all([
    Candidate.find({ electionId: id }).sort({ candidateId: 1 }).lean(),
    VotingSession.find({ electionId: id }).sort({ sessionId: 1 }).lean(),
  ]);
  res.json({
    election: shapeElection(e),
    candidates: candidates.map(({ _id, __v, ...c }) => c),
    sessions: sessions.map(({ _id, __v, ...s }) => s),
  });
}

/** Results are read from the contract (authoritative) and cross-checked against MongoDB records. */
export async function getResults(req, res) {
  const id = parseId(req.params.id, "Election");
  const { contract } = chain();
  const count = num(await contract.electionCount());
  if (id > count) throw notFound("Election not found on-chain");
  const [e, cands, meta, offChain] = await Promise.all([
    contract.getElection(id),
    contract.getCandidates(id),
    Candidate.find({ electionId: id }).lean(),
    Vote.aggregate([{ $match: { electionId: id } }, { $group: { _id: "$candidateId", n: { $sum: 1 } } }]),
  ]);
  const status = ["DRAFT", "SCHEDULED", "OPEN", "PAUSED", "CLOSED", "FINALIZED"][num(e.status)];
  const total = num(e.totalVotes);
  const offMap = new Map(offChain.map((o) => [o._id, o.n]));
  const candidates = cands.map((c) => {
    const id_ = num(c.id);
    const m = meta.find((x) => x.candidateId === id_);
    const votes = num(c.votes);
    return {
      candidateId: id_,
      name: m?.name || `Candidate #${id_}`,
      imageUrl: m?.imageUrl || "",
      active: c.active,
      votes,
      percentage: total ? Math.round((votes / total) * 10000) / 100 : 0,
      offChainRecords: offMap.get(id_) || 0,
    };
  });
  const offTotal = offChain.reduce((s, o) => s + o.n, 0);
  // In sync only if the total AND every candidate's count match (an edited candidateId keeps the total unchanged).
  const perCandidateMatch = candidates.every((c) => c.offChainRecords === c.votes) && offChain.every((o) => candidates.some((c) => c.candidateId === o._id));
  res.json({
    electionId: id,
    status,
    resultType: status === "FINALIZED" ? "FINAL" : "PRELIMINARY",
    totalVotes: total,
    offChainRecordTotal: offTotal,
    offChainInSync: offTotal === total && perCandidateMatch,
    source: "Smart contract state (VoteCast-counted votes); off-chain counts shown for comparison only",
    candidates,
    readAt: new Date().toISOString(),
  });
}

export async function getSession(req, res) {
  await maybeSync();
  const id = parseId(req.params.id, "Session");
  const s = await VotingSession.findOne({ sessionId: id }).lean();
  if (!s) throw notFound("Session not found");
  const [uniqueWallets, recent, failed, integrity] = await Promise.all([
    Vote.distinct("voter", { sessionId: id }),
    Vote.find({ sessionId: id }).sort({ blockNumber: -1, logIndex: -1 }).limit(10).lean(),
    BlockchainTransaction.find({ sessionId: id, status: "FAILED" }).sort({ createdAt: -1 }).limit(10).lean(),
    VerificationLog.findOne({ electionId: s.electionId, target: "PRODUCTION", sessionId: { $in: [0, id] } }).sort({ verifiedAt: -1 }).lean(),
  ]);
  const { _id, __v, ...session } = s;
  res.json({
    session,
    stats: {
      confirmedVotes: s.votes,
      offChainRecords: await Vote.countDocuments({ sessionId: id }),
      uniqueWallets: uniqueWallets.length,
      failedTransactions: await BlockchainTransaction.countDocuments({ sessionId: id, status: "FAILED" }),
    },
    recentVotes: recent.map(({ _id, __v, ...v }) => v),
    failedTransactions: failed.map(({ _id, __v, ...t }) => t),
    integrity: integrity ? { status: integrity.status, verifiedAt: integrity.verifiedAt, commitmentVersion: integrity.commitmentVersion } : null,
  });
}

export async function getCommitments(req, res) {
  const id = parseId(req.params.id, "Election");
  res.json({ electionId: id, commitments: await listOnChainCommitments(id) });
}

export async function confirmTx(req, res) {
  const body = z.object({ txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/, "Invalid transaction hash") }).parse(req.body || {});
  const result = await confirmTransaction(body.txHash);
  res.status(result.status === "CONFIRMED" ? 200 : 202).json(result);
}

export async function voterHistory(req, res) {
  await maybeSync();
  const address = addressParam.parse(req.params.address).toLowerCase();
  const votes = await Vote.find({ voter: address }).sort({ blockNumber: -1 }).lean();
  const eids = [...new Set(votes.map((v) => v.electionId))];
  const elections = await Election.find({ electionId: { $in: eids } }).lean();
  const cands = await Candidate.find({ electionId: { $in: eids } }).lean();
  const failed = await BlockchainTransaction.find({ from: address, status: { $in: ["FAILED", "PENDING"] } }).sort({ createdAt: -1 }).limit(20).lean();
  res.json({
    address,
    votes: votes.map((v) => {
      const e = elections.find((x) => x.electionId === v.electionId);
      const c = cands.find((x) => x.electionId === v.electionId && x.candidateId === v.candidateId);
      return {
        electionId: v.electionId,
        electionTitle: e?.title || `Election #${v.electionId}`,
        electionStatus: e?.status,
        sessionId: v.sessionId,
        candidateId: v.candidateId,
        candidateName: c?.name || null,
        txHash: v.txHash,
        blockNumber: v.blockNumber,
        votedAt: new Date(v.blockTimestamp * 1000).toISOString(),
        status: v.status,
      };
    }),
    otherTransactions: failed.map((t) => ({ txHash: t.txHash, status: t.status, kind: t.kind, electionId: t.electionId, at: t.createdAt })),
  });
}

export async function triggerSync(req, res) {
  if (config.cronSecret && req.get("authorization") === `Bearer ${config.cronSecret}`) {
    return res.json(await syncChain());
  }
  if (req.method === "GET") throw badRequest("Use POST");
  res.json(await syncChain({ maxChunks: 5 }));
}

export async function cronSync(req, res) {
  if (!config.cronSecret || req.get("authorization") !== `Bearer ${config.cronSecret}`) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  res.json(await syncChain());
}
