/**
 * Blockchain -> MongoDB synchronisation by scanning contract logs block range by block range.
 * Serverless-friendly: each call processes a bounded number of chunks and stores a cursor, so it
 * can be triggered by API reads (throttled), by an admin button, or by a Vercel Cron job.
 */
import { config } from "../config/env.js";
import { chain } from "../config/chain.js";
import { SyncState } from "../models/index.js";
import { processLogs } from "./eventProcessor.js";

const KEY = "main";
const LOCK_MS = 55_000;

async function getState() {
  return SyncState.findOneAndUpdate(
    { key: KEY },
    { $setOnInsert: { key: KEY, lastBlock: Math.max(0, config.deployBlock - 1) } },
    { upsert: true, new: true }
  ).lean();
}

export async function getSyncStatus() {
  const s = await getState();
  return { lastBlock: s.lastBlock, lastSyncAt: s.lastSyncAt, lastError: s.lastError || null };
}

export async function syncChain({ maxChunks = config.syncMaxChunksPerRequest } = {}) {
  const { provider, contract } = chain();
  await getState();
  const now = new Date();
  const locked = await SyncState.findOneAndUpdate(
    { key: KEY, $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: null }, { lockedUntil: { $lt: now } }] },
    { $set: { lockedUntil: new Date(now.getTime() + LOCK_MS) } },
    { new: true }
  ).lean();
  if (!locked) return { busy: true, ...(await getSyncStatus()) };

  let from = locked.lastBlock + 1;
  let processedEvents = 0;
  let chunks = 0;
  try {
    const latest = await provider.getBlockNumber();
    const safe = latest - (config.minConfirmations - 1);
    while (from <= safe && chunks < maxChunks) {
      const to = Math.min(from + config.syncChunk - 1, safe);
      const logs = await provider.getLogs({ address: await contract.getAddress(), fromBlock: from, toBlock: to });
      const r = await processLogs(logs);
      processedEvents += r.processed.length;
      await SyncState.updateOne({ key: KEY }, { $set: { lastBlock: to, lastSyncAt: new Date(), lastError: null } });
      from = to + 1;
      chunks++;
    }
    await SyncState.updateOne({ key: KEY }, { $set: { lastSyncAt: new Date(), lastError: null } });
    return { busy: false, lastBlock: from - 1, latestBlock: latest, safeBlock: safe, caughtUp: from > safe, processedEvents };
  } catch (err) {
    await SyncState.updateOne({ key: KEY }, { $set: { lastError: String(err.message || err).slice(0, 500) } });
    throw err;
  } finally {
    await SyncState.updateOne({ key: KEY }, { $set: { lockedUntil: null } });
  }
}

/** Sync until caught up (bounded), used before preparing an integrity commitment. */
export async function syncUntilCaughtUp({ rounds = 5 } = {}) {
  let r;
  for (let i = 0; i < rounds; i++) {
    r = await syncChain();
    if (r.busy) {
      await new Promise((res) => setTimeout(res, 1500));
      continue;
    }
    if (r.caughtUp) return r;
  }
  return r;
}

let lastAttempt = 0;
/** Opportunistic, throttled sync on public reads. Never throws. */
export async function maybeSync({ minIntervalMs = 15_000, timeoutMs = 8_000 } = {}) {
  if (!config.rpcUrl || !config.contractAddress) return;
  if (Date.now() - lastAttempt < minIntervalMs) return;
  lastAttempt = Date.now();
  try {
    const s = await getState();
    if (s.lastSyncAt && Date.now() - new Date(s.lastSyncAt).getTime() < minIntervalMs) return;
    await Promise.race([syncChain({ maxChunks: 5 }), new Promise((res) => setTimeout(res, timeoutMs))]);
  } catch (err) {
    console.warn("[sync] background sync failed:", err.message);
  }
}
