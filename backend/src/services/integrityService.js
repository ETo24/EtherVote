/**
 * SHA-256 integrity commitments and independent verification.
 *
 *  prepareCommitment  -> builds the canonical document from MongoDB vote records, after checking
 *                        every record against the chain, and returns the SHA-256 digest that the
 *                        administrator signs on-chain with MetaMask (submitCommitment).
 *  verifyRecords      -> recomputes SHA-256 from records and compares it with the commitment READ
 *                        FROM THE CONTRACT (never from MongoDB), then logs the result.
 */
import { toUtf8Bytes } from "ethers";
import { config } from "../config/env.js";
import { chain } from "../config/chain.js";
import { IntegrityCommitment, SyncState, VerificationLog, Vote } from "../models/index.js";
import { commitmentDoc, hashDoc, sortVoteRecords, VOTE_RECORD_FIELDS, voteRecordDoc } from "../utils/canonical.js";
import { badRequest, conflict, notFound } from "../utils/errors.js";
import { lower, num } from "../utils/format.js";
import { createBlockTimeCache } from "./eventProcessor.js";
import { syncUntilCaughtUp } from "./syncService.js";

export const STATUSES = {
  VERIFIED: "INTEGRITY_VERIFIED",
  TAMPERED: "TAMPERING_DETECTED",
  NONE: "NO_COMMITMENT_FOUND",
  PENDING: "VERIFICATION_PENDING",
  ERROR: "VERIFICATION_ERROR",
};

/** Vote records stored off-chain (MongoDB) in canonical record shape. */
export async function dbVoteRecords(electionId, sessionId, upToBlock) {
  const q = { electionId, blockNumber: { $lte: upToBlock } };
  if (sessionId) q.sessionId = sessionId;
  const docs = await Vote.find(q).sort({ blockNumber: 1, logIndex: 1 }).lean();
  return docs.map((d) => ({
    blockNumber: d.blockNumber,
    candidateId: d.candidateId,
    electionId: d.electionId,
    logIndex: d.logIndex,
    sessionId: d.sessionId,
    timestamp: d.blockTimestamp,
    txHash: d.txHash,
    voter: d.voter,
  }));
}

/** Vote records rebuilt directly from VoteCast events on-chain (authoritative). */
export async function chainVoteRecords(electionId, sessionId, upToBlock) {
  const { provider, contract } = chain();
  const e = await contract.getElection(electionId);
  const fromBlock = num(e.createdBlock);
  const filter = contract.filters.VoteCast(electionId, sessionId ? sessionId : null);
  const blockTime = createBlockTimeCache(provider);
  const out = [];
  for (let from = fromBlock; from <= upToBlock; from += config.syncChunk) {
    const to = Math.min(from + config.syncChunk - 1, upToBlock);
    const logs = await contract.queryFilter(filter, from, to);
    for (const l of logs) {
      out.push({
        blockNumber: l.blockNumber,
        candidateId: num(l.args.candidateId),
        electionId: num(l.args.electionId),
        logIndex: l.index,
        sessionId: num(l.args.sessionId),
        timestamp: await blockTime(l.blockNumber),
        txHash: lower(l.transactionHash),
        voter: lower(l.args.voter),
      });
    }
  }
  return sortVoteRecords(out);
}

const keyOf = (r) => `${lower(String(r.txHash ?? ""))}:${String(r.logIndex ?? "")}`;

/** Field-level differences between the expected (reference) and actual record sets. */
export function diffRecords(expected, actual) {
  const exp = expected.map(voteRecordDoc);
  const act = actual.map(voteRecordDoc);
  const discrepancies = [];
  if (exp.length !== act.length) {
    discrepancies.push({
      type: "RECORD_COUNT",
      field: "recordCount",
      expected: String(exp.length),
      actual: String(act.length),
      note: "Number of records differs",
    });
  }
  const expMap = new Map(exp.map((r) => [keyOf(r), r]));
  const actMap = new Map(act.map((r) => [keyOf(r), r]));
  const unmatchedExp = exp.filter((r) => !actMap.has(keyOf(r)));
  const unmatchedAct = act.filter((r) => !expMap.has(keyOf(r)));
  const compare = (e, a, key) => {
    for (const f of VOTE_RECORD_FIELDS) {
      const ev = String(e[f] ?? "");
      const av = String(a[f] ?? "");
      if (ev !== av) discrepancies.push({ type: "FIELD_MODIFIED", recordKey: key, txHash: e.txHash, field: f, expected: ev, actual: av });
    }
  };
  for (const [k, e] of expMap) if (actMap.has(k)) compare(e, actMap.get(k), k);
  // Records whose identifying fields (txHash / logIndex) were altered: pair them up by position.
  const pairs = Math.min(unmatchedExp.length, unmatchedAct.length);
  for (let i = 0; i < pairs; i++) compare(unmatchedExp[i], unmatchedAct[i], keyOf(unmatchedExp[i]));
  for (const e of unmatchedExp.slice(pairs))
    discrepancies.push({ type: "RECORD_MISSING", recordKey: keyOf(e), txHash: e.txHash, note: "Record exists on-chain but is missing off-chain" });
  for (const a of unmatchedAct.slice(pairs))
    discrepancies.push({ type: "RECORD_ADDED", recordKey: keyOf(a), txHash: a.txHash, note: "Off-chain record has no matching on-chain vote" });
  return discrepancies;
}

function commitmentToPlain(c) {
  return {
    version: num(c.version),
    sessionId: num(c.sessionId),
    sha256Hash: lower(c.sha256Hash),
    recordCount: num(c.recordCount),
    upToBlock: num(c.upToBlock),
    timestamp: num(c.timestamp),
    blockNumber: num(c.blockNumber),
    submittedBy: lower(c.submittedBy),
  };
}

/** Reads an election from the contract, or throws a 404 (instead of a contract revert / 500) if it does not exist. */
async function onChainElection(contract, electionId) {
  const count = num(await contract.electionCount());
  if (!electionId || electionId > count) throw notFound("Election not found on-chain");
  return contract.getElection(electionId);
}

export async function getOnChainCommitment(electionId, version) {
  const { contract } = chain();
  const e = await onChainElection(contract, electionId);
  const count = num(e.commitmentCount);
  const v = version || count;
  if (!v || v > count) return null;
  const c = commitmentToPlain(await contract.getCommitment(electionId, v));
  if (!c.sha256Hash || /^0x0+$/.test(c.sha256Hash)) return null;
  return c;
}

export async function listOnChainCommitments(electionId) {
  const { contract } = chain();
  const e = await onChainElection(contract, electionId);
  const n = num(e.commitmentCount);
  const out = [];
  for (let v = 1; v <= n; v++) out.push(commitmentToPlain(await contract.getCommitment(electionId, v)));
  const local = await IntegrityCommitment.find({ electionId }).lean();
  return out.map((c) => ({ ...c, txHash: local.find((l) => l.version === c.version)?.txHash || null }));
}

export async function prepareCommitment({ electionId, sessionId = 0, admin }) {
  const { contract } = chain();
  if (!electionId) throw badRequest("electionId is required");
  const count = num(await contract.electionCount());
  if (electionId > count) throw notFound("Election not found on-chain");
  if (sessionId) {
    const s = await contract.getSession(sessionId).catch(() => null);
    if (!s || num(s.electionId) !== electionId) throw badRequest("Session does not belong to this election");
  }
  const sync = await syncUntilCaughtUp();
  if (!sync || sync.busy || !sync.caughtUp) {
    throw conflict("Blockchain sync is still catching up. Try again in a moment.", sync);
  }
  const state = await SyncState.findOne({ key: "main" }).lean();
  const upToBlock = state.lastBlock;

  const offChain = await dbVoteRecords(electionId, sessionId, upToBlock);
  const onChain = await chainVoteRecords(electionId, sessionId, upToBlock);
  const discrepancies = diffRecords(onChain, offChain);
  if (discrepancies.length) {
    throw conflict(
      "Off-chain records do not match the blockchain. Refusing to anchor a commitment over inconsistent data.",
      { discrepancies }
    );
  }
  const doc = commitmentDoc({
    chainId: config.chainId,
    contract: config.contractAddress,
    electionId,
    sessionId,
    upToBlock,
    records: offChain,
  });
  const { canonical, hash } = hashDoc(doc);
  const saved = await IntegrityCommitment.findOneAndUpdate(
    { electionId, sessionId, sha256Hash: hash, upToBlock, status: "PREPARED" },
    { $setOnInsert: { recordCount: offChain.length, preparedBy: lower(admin) } },
    { upsert: true, new: true }
  ).lean();
  return {
    commitment: saved,
    canonicalDocument: canonical,
    sha256Hash: hash,
    recordCount: offChain.length,
    upToBlock,
    contractCall: {
      function: "submitCommitment",
      args: [electionId, sessionId, hash, offChain.length, upToBlock],
    },
  };
}

/**
 * Core verification. `records` are the off-chain records being checked; `reference` is the set
 * used to explain differences (chain-derived for production, the original snapshot for simulations).
 */
export async function verifyRecords({ electionId, version, sessionId, target = "PRODUCTION", records, reference, simulationId, admin }) {
  const base = { electionId, sessionId: sessionId || 0, target, simulationId, verifiedBy: lower(admin), verifiedAt: new Date() };
  let log;
  try {
    const onChain = await getOnChainCommitment(electionId, version);
    if (!onChain) {
      const pending = await IntegrityCommitment.findOne({ electionId, status: "PREPARED" }).sort({ createdAt: -1 }).lean();
      log = {
        ...base,
        status: pending ? STATUSES.PENDING : STATUSES.NONE,
        commitmentVersion: version || null,
        message: pending
          ? "A commitment was prepared but no matching on-chain commitment is confirmed yet."
          : "No integrity commitment has been anchored on-chain for this election.",
      };
    } else {
      const scopeSession = onChain.sessionId;
      const recs = records ?? (await dbVoteRecords(electionId, scopeSession, onChain.upToBlock));
      const doc = commitmentDoc({
        chainId: config.chainId,
        contract: config.contractAddress,
        electionId,
        sessionId: scopeSession,
        upToBlock: onChain.upToBlock,
        records: recs,
      });
      const { canonical, hash } = hashDoc(doc);
      let onChainRecomputedHash = null;
      try {
        // Independent SHA-256 using the contract's EVM precompile (eth_call, no gas cost).
        const r = await chain().contract.verifyCommitmentPreimage(electionId, onChain.version, toUtf8Bytes(canonical));
        onChainRecomputedHash = lower(r.computed);
      } catch {
        /* very large documents can exceed RPC call limits; the off-chain SHA-256 still applies */
      }
      const verified = hash === onChain.sha256Hash;
      let discrepancies = [];
      if (!verified) {
        const ref = reference ?? (await chainVoteRecords(electionId, scopeSession, onChain.upToBlock));
        discrepancies = diffRecords(ref, recs);
        if (!discrepancies.length) {
          discrepancies.push({ type: "SCOPE", note: "Digest differs but no record-level difference was found (scope or serialization mismatch)." });
        }
      }
      const local = await IntegrityCommitment.findOne({ electionId, version: onChain.version }).lean();
      log = {
        ...base,
        sessionId: scopeSession,
        status: verified ? STATUSES.VERIFIED : STATUSES.TAMPERED,
        commitmentVersion: onChain.version,
        recordsChecked: recs.length,
        onChainHash: onChain.sha256Hash,
        calculatedHash: hash,
        onChainRecomputedHash,
        onChainRecordCount: onChain.recordCount,
        upToBlock: onChain.upToBlock,
        commitmentTxHash: local?.txHash || null,
        discrepancies,
        message: verified
          ? "Recalculated SHA-256 digest matches the commitment stored on-chain."
          : `Recalculated SHA-256 digest does not match the on-chain commitment (${discrepancies.length} discrepancy item(s)).`,
      };
    }
  } catch (err) {
    log = { ...base, status: STATUSES.ERROR, commitmentVersion: version || null, message: String(err.message || err).slice(0, 500) };
  }
  const saved = await VerificationLog.create(log);
  return saved.toObject();
}
