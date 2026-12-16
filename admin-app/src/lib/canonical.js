/**
 * EtherVote canonical serialization (schema family "ethervote.*.v1").
 *
 * THIS FILE IS SHARED. An identical copy lives in admin-app/src/lib/canonical.js so the
 * administrator's browser can recompute every SHA-256 digest independently of the backend.
 * CI fails if the two copies differ.
 *
 * Rules (documented in docs/INTEGRITY.md):
 *  1. Every leaf value is serialized as a JSON string. Integers are written in base-10 with no
 *     leading zeros, signs or exponents. Booleans are "true"/"false".
 *  2. null and undefined (missing fields) are serialized as the empty string "".
 *  3. Strings are trimmed and Unicode-normalized to NFC.
 *  4. Wallet addresses and transaction hashes are lower-case 0x-prefixed hex.
 *  5. Object keys are sorted in ascending UTF-16 code-unit order (JavaScript default sort).
 *  6. Arrays keep the order defined by the schema (vote records: blockNumber, then logIndex).
 *  7. No whitespace is emitted. The resulting text is UTF-8 encoded before hashing.
 *  8. The digest is SHA-256 over those UTF-8 bytes, written as 0x + 64 lower-case hex chars,
 *     which is exactly the bytes32 value stored on-chain.
 */
import { sha256, toUtf8Bytes } from "ethers";

export const SCHEMAS = Object.freeze({
  election: "ethervote.election.v1",
  candidate: "ethervote.candidate.v1",
  session: "ethervote.session.v1",
  commitment: "ethervote.commitment.v1",
});

export const VOTE_RECORD_FIELDS = Object.freeze([
  "blockNumber",
  "candidateId",
  "electionId",
  "logIndex",
  "sessionId",
  "timestamp",
  "txHash",
  "voter",
]);

export function leaf(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "bigint") return value.toString(10);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error(`Non-integer or unsafe number in canonical data: ${value}`);
    return String(value);
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value).trim().normalize("NFC");
}

export function canonicalStringify(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalStringify).join(",") + "]";
  if (value !== null && typeof value === "object" && !(value instanceof Date)) {
    const keys = Object.keys(value).sort();
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalStringify(value[k])).join(",") + "}";
  }
  if (value instanceof Date) return JSON.stringify(leaf(Math.floor(value.getTime() / 1000)));
  return JSON.stringify(leaf(value));
}

export function sha256Hex(text) {
  return sha256(toUtf8Bytes(text));
}

const hexLower = (v) => (v === null || v === undefined ? v : String(v).trim().toLowerCase());

export function electionMetadataDoc(m) {
  return {
    schema: SCHEMAS.election,
    title: m.title,
    description: m.description,
    category: m.category,
    timezone: m.timezone,
    imageUrl: m.imageUrl,
  };
}

export function candidateMetadataDoc(m) {
  return {
    schema: SCHEMAS.candidate,
    electionId: m.electionId,
    name: m.name,
    description: m.description,
    imageUrl: m.imageUrl,
  };
}

export function sessionMetadataDoc(m) {
  return {
    schema: SCHEMAS.session,
    electionId: m.electionId,
    title: m.title,
    description: m.description,
  };
}

export function voteRecordDoc(r) {
  return {
    blockNumber: r.blockNumber,
    candidateId: r.candidateId,
    electionId: r.electionId,
    logIndex: r.logIndex,
    sessionId: r.sessionId,
    timestamp: r.timestamp,
    txHash: hexLower(r.txHash),
    voter: hexLower(r.voter),
  };
}

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

export function sortVoteRecords(records) {
  return [...records].sort(
    (a, b) => toNum(a.blockNumber) - toNum(b.blockNumber) || toNum(a.logIndex) - toNum(b.logIndex)
  );
}

/**
 * The document whose SHA-256 is anchored on-chain by submitCommitment().
 * sessionId = 0 means "all sessions of the election".
 */
export function commitmentDoc({ chainId, contract, electionId, sessionId, upToBlock, records }) {
  const recs = sortVoteRecords(records).map(voteRecordDoc);
  return {
    schema: SCHEMAS.commitment,
    chainId,
    contract: hexLower(contract),
    electionId,
    sessionId: sessionId ?? 0,
    upToBlock,
    recordCount: recs.length,
    records: recs,
  };
}

export function hashDoc(doc) {
  const canonical = canonicalStringify(doc);
  return { canonical, hash: sha256Hex(canonical) };
}
