/**
 * Turns EtherVote contract logs into MongoDB documents.
 *
 * This is the ONLY code path that writes chain-derived collections (elections, candidates,
 * votingsessions, voters, votes, integritycommitments anchoring). Inputs are logs read from the
 * blockchain through the backend's own RPC connection, never values supplied by a browser.
 * Processing is idempotent: each (txHash, logIndex) is recorded in `chainevents` once.
 */
import { config } from "../config/env.js";
import { chain, iface, MODES, STATUS } from "../config/chain.js";
import {
  BlockchainTransaction,
  Candidate,
  ChainEvent,
  Election,
  IntegrityCommitment,
  MetadataDraft,
  Vote,
  Voter,
  VotingSession,
} from "../models/index.js";
import { lower, num, plainArgs, toDate } from "../utils/format.js";
import { logActivity } from "./activityLog.js";
import { clearAdminCache, revokeSessionsOf } from "./authService.js";

/**
 * A wallet that lost its admin role must lose console access at once, on every server instance:
 * its sessions are revoked in the database (checked on each request) and this instance's cache is cleared.
 * The current on-chain role is checked first, so replaying an old removal never logs out a re-added admin.
 */
async function revokeIfNoLongerAdmin(account) {
  clearAdminCache();
  if (!(await chain().contract.isAdmin(account))) await revokeSessionsOf(account);
}

const ADMIN_EVENTS = new Set([
  "ElectionCreated",
  "ElectionUpdated",
  "ElectionStatusChanged",
  "CandidateAdded",
  "CandidateUpdated",
  "CandidateRemoved",
  "VoterRegistered",
  "VoterRevoked",
  "SessionCreated",
  "SessionUpdated",
  "SessionStatusChanged",
  "CommitmentSubmitted",
  "AdminAdded",
  "AdminRemoved",
  "OwnershipTransferStarted",
  "OwnershipTransferred",
]);

async function draftData(kind, hash) {
  const d = await MetadataDraft.findOne({ kind, hash: lower(hash) }).lean();
  return d ? d.data : null;
}

export function createBlockTimeCache(provider) {
  const cache = new Map();
  return async (blockNumber) => {
    if (!cache.has(blockNumber)) {
      cache.set(
        blockNumber,
        provider.getBlock(blockNumber).then((b) => {
          if (!b) throw new Error(`Block ${blockNumber} not found`);
          return Number(b.timestamp);
        })
      );
    }
    return cache.get(blockNumber);
  };
}

const handlers = {
  async ElectionCreated(a, log) {
    const id = num(a.electionId);
    const meta = await draftData("election", a.metadataHash);
    await Election.updateOne(
      { electionId: id },
      {
        $set: {
          metadataHash: lower(a.metadataHash),
          eligibilityMode: MODES[num(a.mode)],
          startTime: toDate(a.startTime),
          endTime: toDate(a.endTime),
          createdBy: lower(a.createdBy),
          createdTxHash: lower(log.transactionHash),
          createdBlock: log.blockNumber,
          ...(meta
            ? { ...pickElectionMeta(meta), hasMetadata: true }
            : { hasMetadata: false }),
        },
        $setOnInsert: { status: "DRAFT", ...(meta ? {} : { title: `Election #${id}` }) },
      },
      { upsert: true }
    );
    return { electionId: id, actor: a.createdBy };
  },

  async ElectionUpdated(a) {
    const id = num(a.electionId);
    const meta = await draftData("election", a.metadataHash);
    await Election.updateOne(
      { electionId: id },
      {
        $set: {
          metadataHash: lower(a.metadataHash),
          eligibilityMode: MODES[num(a.mode)],
          startTime: toDate(a.startTime),
          endTime: toDate(a.endTime),
          ...(meta ? { ...pickElectionMeta(meta), hasMetadata: true } : { hasMetadata: false }),
        },
      },
      { upsert: true }
    );
    return { electionId: id, actor: a.by };
  },

  async ElectionStatusChanged(a) {
    const id = num(a.electionId);
    await Election.updateOne({ electionId: id }, { $set: { status: STATUS[num(a.to)] } });
    return { electionId: id, actor: a.by, details: { from: STATUS[num(a.from)], to: STATUS[num(a.to)] } };
  },

  async CandidateAdded(a) {
    return upsertCandidate(a);
  },
  async CandidateUpdated(a) {
    return upsertCandidate(a);
  },
  async CandidateRemoved(a) {
    const electionId = num(a.electionId);
    await Candidate.updateOne(
      { electionId, candidateId: num(a.candidateId) },
      { $set: { active: false } },
      { upsert: true }
    );
    return { electionId, actor: a.by, details: { candidateId: num(a.candidateId) } };
  },

  async VoterRegistered(a, log) {
    const electionId = num(a.electionId);
    await Voter.updateOne(
      { electionId, address: lower(a.voter) },
      { $set: { registered: true, registeredTxHash: lower(log.transactionHash), registeredBy: lower(a.by) } },
      { upsert: true }
    );
    return { electionId, actor: a.by, details: { voter: lower(a.voter) }, quiet: true };
  },
  async VoterRevoked(a, log) {
    const electionId = num(a.electionId);
    await Voter.updateOne(
      { electionId, address: lower(a.voter) },
      { $set: { registered: false, revokedTxHash: lower(log.transactionHash) } },
      { upsert: true }
    );
    return { electionId, actor: a.by, details: { voter: lower(a.voter) }, quiet: true };
  },

  async SessionCreated(a, log) {
    const r = await upsertSession(a);
    await VotingSession.updateOne(
      { sessionId: num(a.sessionId) },
      { $set: { createdBy: lower(a.by), createdTxHash: lower(log.transactionHash) } }
    );
    return r;
  },
  async SessionUpdated(a) {
    return upsertSession(a);
  },
  async SessionStatusChanged(a) {
    const sessionId = num(a.sessionId);
    await VotingSession.updateOne(
      { sessionId },
      { $set: { status: STATUS[num(a.to)], electionId: num(a.electionId) } },
      { upsert: true }
    );
    return {
      electionId: num(a.electionId),
      sessionId,
      actor: a.by,
      details: { from: STATUS[num(a.from)], to: STATUS[num(a.to)] },
    };
  },

  async VoteCast(a, log, ctx) {
    const electionId = num(a.electionId);
    const timestamp = await ctx.blockTime(log.blockNumber);
    const doc = {
      electionId,
      sessionId: num(a.sessionId),
      voter: lower(a.voter),
      candidateId: num(a.candidateId),
      txHash: lower(log.transactionHash),
      logIndex: log.index,
      blockNumber: log.blockNumber,
      blockTimestamp: timestamp,
      status: "CONFIRMED",
      verifiedAt: new Date(),
    };
    try {
      await Vote.updateOne({ txHash: doc.txHash, logIndex: doc.logIndex }, { $setOnInsert: doc }, { upsert: true });
    } catch (err) {
      if (err.code === 11000) {
        // (electionId, voter) already present from a different log — only possible after a chain reorg.
        console.warn("[events] duplicate vote record ignored", doc.txHash, err.message);
      } else throw err;
    }
    ctx.votes.push(doc);
    return { electionId, sessionId: doc.sessionId };
  },

  async CommitmentSubmitted(a, log) {
    const electionId = num(a.electionId);
    const version = num(a.version);
    const base = {
      electionId,
      sessionId: num(a.sessionId),
      sha256Hash: lower(a.sha256Hash),
      recordCount: num(a.recordCount),
      upToBlock: num(a.upToBlock),
    };
    const anchored = {
      version,
      status: "ANCHORED",
      txHash: lower(log.transactionHash),
      blockNumber: log.blockNumber,
      submittedBy: lower(a.submittedBy),
      anchoredAt: new Date(),
    };
    const already = await IntegrityCommitment.findOne({ electionId, version });
    if (!already) {
      const prepared = await IntegrityCommitment.findOneAndUpdate(
        { ...base, status: "PREPARED", version: { $exists: false } },
        { $set: anchored },
        { sort: { createdAt: -1 }, new: true }
      );
      if (!prepared) await IntegrityCommitment.create({ ...base, ...anchored });
    }
    return { electionId, sessionId: base.sessionId, actor: a.submittedBy, details: { version, ...base } };
  },

  async AdminAdded(a) {
    return { actor: a.by, details: { account: lower(a.account) } };
  },
  async AdminRemoved(a) {
    await revokeIfNoLongerAdmin(a.account);
    return { actor: a.by, details: { account: lower(a.account) } };
  },
  async OwnershipTransferStarted(a) {
    return { actor: a.previousOwner, details: { newOwner: lower(a.newOwner) } };
  },
  async OwnershipTransferred(a) {
    if (a.previousOwner && !/^0x0{40}$/i.test(a.previousOwner)) await revokeIfNoLongerAdmin(a.previousOwner);
    return { actor: a.newOwner, details: { previousOwner: lower(a.previousOwner) } };
  },
};

function pickElectionMeta(m) {
  return {
    title: m.title || "",
    description: m.description || "",
    category: m.category || "",
    timezone: m.timezone || "UTC",
    imageUrl: m.imageUrl || "",
  };
}

async function upsertCandidate(a) {
  const electionId = num(a.electionId);
  const candidateId = num(a.candidateId);
  const meta = await draftData("candidate", a.metadataHash);
  await Candidate.updateOne(
    { electionId, candidateId },
    {
      $set: {
        metadataHash: lower(a.metadataHash),
        active: true,
        ...(meta
          ? { name: meta.name || "", description: meta.description || "", imageUrl: meta.imageUrl || "", hasMetadata: true }
          : { hasMetadata: false }),
      },
      ...(meta ? {} : { $setOnInsert: { name: `Candidate #${candidateId}` } }),
    },
    { upsert: true }
  );
  return { electionId, actor: a.by, details: { candidateId, name: meta?.name } };
}

async function upsertSession(a) {
  const sessionId = num(a.sessionId);
  const electionId = num(a.electionId);
  const meta = await draftData("session", a.metadataHash);
  await VotingSession.updateOne(
    { sessionId },
    {
      $set: {
        electionId,
        metadataHash: lower(a.metadataHash),
        startTime: toDate(a.startTime),
        endTime: toDate(a.endTime),
        ...(meta ? { title: meta.title || "", description: meta.description || "", hasMetadata: true } : { hasMetadata: false }),
      },
      $setOnInsert: { status: "DRAFT", ...(meta ? {} : { title: `Session #${sessionId}` }) },
    },
    { upsert: true }
  );
  return { electionId, sessionId, actor: a.by, details: { title: meta?.title } };
}

/** Re-read authoritative state for the touched elections (status, counts, per-candidate and per-session votes). */
export async function refreshElectionsFromChain(electionIds) {
  const { contract } = chain();
  for (const id of electionIds) {
    const e = await contract.getElection(id);
    await Election.updateOne(
      { electionId: id },
      {
        $set: {
          status: STATUS[num(e.status)],
          eligibilityMode: MODES[num(e.mode)],
          metadataHash: lower(e.metadataHash),
          startTime: toDate(e.startTime),
          endTime: toDate(e.endTime),
          createdBy: lower(e.createdBy),
          createdBlock: num(e.createdBlock),
          candidateCount: num(e.candidateCount),
          activeCandidateCount: num(e.activeCandidateCount),
          sessionCount: num(e.sessionCount),
          commitmentCount: num(e.commitmentCount),
          totalVotes: num(e.totalVotes),
          registeredVoterCount: num(e.registeredVoterCount),
          finalizedAt: num(e.finalizedAt) ? toDate(e.finalizedAt) : null,
          chainSyncedAt: new Date(),
        },
        $setOnInsert: { title: `Election #${id}` },
      },
      { upsert: true }
    );
    const cands = await contract.getCandidates(id);
    for (const c of cands) {
      await Candidate.updateOne(
        { electionId: id, candidateId: num(c.id) },
        { $set: { active: c.active, votes: num(c.votes), metadataHash: lower(c.metadataHash) } },
        { upsert: true }
      );
    }
    const sessionIds = await contract.getElectionSessionIds(id);
    for (const sid of sessionIds) {
      const s = await contract.getSession(sid);
      await VotingSession.updateOne(
        { sessionId: num(s.id) },
        {
          $set: {
            electionId: id,
            status: STATUS[num(s.status)],
            votes: num(s.votes),
            startTime: toDate(s.startTime),
            endTime: toDate(s.endTime),
            metadataHash: lower(s.metadataHash),
          },
        },
        { upsert: true }
      );
    }
  }
}

/**
 * Process EtherVote logs (from a receipt or eth_getLogs). Returns a summary.
 * @param {import("ethers").Log[]} logs
 */
export async function processLogs(logs, { refresh = true } = {}) {
  const { provider } = chain();
  const contractAddr = config.contractAddress.toLowerCase();
  const ctx = { blockTime: createBlockTimeCache(provider), votes: [] };
  const touched = new Set();
  const processed = [];
  const byTx = new Map();

  const sorted = [...logs]
    .filter((l) => l.address.toLowerCase() === contractAddr && !l.removed)
    .sort((x, y) => x.blockNumber - y.blockNumber || x.index - y.index);

  for (const log of sorted) {
    let parsed;
    try {
      parsed = iface.parseLog({ topics: log.topics, data: log.data });
    } catch {
      parsed = null;
    }
    if (!parsed) continue;
    const txHash = lower(log.transactionHash);
    const args = plainArgs(parsed.fragment, parsed.args);
    const entry = byTx.get(txHash) || { events: [], blockNumber: log.blockNumber, electionId: null, sessionId: null, from: null };
    entry.events.push(parsed.name);
    byTx.set(txHash, entry);

    const seen = await ChainEvent.exists({ txHash, logIndex: log.index });
    const handler = handlers[parsed.name];
    let result = {};
    if (!seen && handler) {
      result = (await handler(args, log, ctx)) || {};
      if (ADMIN_EVENTS.has(parsed.name) && !result.quiet) {
        await logActivity({
          actor: result.actor,
          action: parsed.name,
          source: "CHAIN",
          electionId: result.electionId,
          sessionId: result.sessionId,
          txHash,
          details: result.details,
        });
      }
      try {
        await ChainEvent.create({ txHash, logIndex: log.index, blockNumber: log.blockNumber, name: parsed.name, args });
      } catch (err) {
        if (err.code !== 11000) throw err;
      }
    } else if (parsed.name === "VoteCast") {
      // Already processed: still report the stored record to the caller.
      const v = await Vote.findOne({ txHash, logIndex: log.index }).lean();
      if (v) ctx.votes.push(v);
    }
    const electionId = args.electionId !== undefined ? Number(args.electionId) : result.electionId;
    if (electionId) {
      touched.add(electionId);
      entry.electionId ??= electionId;
    }
    if (args.sessionId !== undefined && Number(args.sessionId) > 0) entry.sessionId ??= Number(args.sessionId);
    entry.from ??= args.voter || args.by || args.createdBy || args.submittedBy || null;
    processed.push({ name: parsed.name, txHash, logIndex: log.index, blockNumber: log.blockNumber, args, duplicate: !!seen });
  }

  for (const [txHash, e] of byTx) {
    const kind = e.events.find((n) => n !== "ElectionStatusChanged" && n !== "SessionStatusChanged") || e.events[0];
    await BlockchainTransaction.updateOne(
      { txHash },
      {
        $set: {
          status: "CONFIRMED",
          to: contractAddr,
          kind,
          events: e.events,
          blockNumber: e.blockNumber,
          ...(e.electionId ? { electionId: e.electionId } : {}),
          ...(e.sessionId ? { sessionId: e.sessionId } : {}),
          blockTimestamp: await ctx.blockTime(e.blockNumber).catch(() => undefined),
        },
        $setOnInsert: { from: e.from ? lower(e.from) : undefined },
      },
      { upsert: true }
    );
  }

  if (refresh && touched.size) await refreshElectionsFromChain([...touched]);
  return { processed, votes: ctx.votes, touchedElections: [...touched] };
}
