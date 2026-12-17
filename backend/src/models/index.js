// MongoDB Atlas collections for EtherVote 2.0. All Date fields are stored in UTC (BSON dates).
// Chain-derived collections (elections, candidates, votingsessions, voters, votes,
// blockchaintransactions) are written ONLY by the event processor after reading the chain.
import mongoose from "mongoose";

const { Schema, model, models } = mongoose;
const STATUSES = ["DRAFT", "SCHEDULED", "OPEN", "PAUSED", "CLOSED", "FINALIZED"];
const MODES = ["OPEN_WALLET", "REGISTERED_WALLET"];
const addr = { type: String, lowercase: true, trim: true, match: /^0x[0-9a-f]{40}$/ };
const hash32 = { type: String, lowercase: true, trim: true, match: /^0x[0-9a-f]{64}$/ };
const opts = { timestamps: true };

function m(name, schema, collection) {
  return models[name] || model(name, schema, collection);
}

// ---------------------------------------------------------------- Elections
const ElectionSchema = new Schema(
  {
    electionId: { type: Number, required: true, unique: true }, // on-chain id
    metadataHash: hash32,
    hasMetadata: { type: Boolean, default: false },
    title: { type: String, default: "" },
    description: { type: String, default: "" },
    category: { type: String, default: "" },
    timezone: { type: String, default: "UTC" },
    imageUrl: { type: String, default: "" },
    startTime: Date,
    endTime: Date,
    eligibilityMode: { type: String, enum: MODES },
    status: { type: String, enum: STATUSES, default: "DRAFT", index: true },
    createdBy: addr,
    createdTxHash: hash32,
    createdBlock: Number,
    candidateCount: { type: Number, default: 0 },
    activeCandidateCount: { type: Number, default: 0 },
    sessionCount: { type: Number, default: 0 },
    commitmentCount: { type: Number, default: 0 },
    totalVotes: { type: Number, default: 0 },
    registeredVoterCount: { type: Number, default: 0 },
    finalizedAt: Date,
    chainSyncedAt: Date,
  },
  opts
);
export const Election = m("Election", ElectionSchema, "elections");

// ---------------------------------------------------------------- Candidates
const CandidateSchema = new Schema(
  {
    electionId: { type: Number, required: true, index: true },
    candidateId: { type: Number, required: true },
    metadataHash: hash32,
    hasMetadata: { type: Boolean, default: false },
    name: { type: String, default: "" },
    description: { type: String, default: "" },
    imageUrl: { type: String, default: "" },
    active: { type: Boolean, default: true },
    votes: { type: Number, default: 0 }, // mirrored from chain, never edited by hand
  },
  opts
);
CandidateSchema.index({ electionId: 1, candidateId: 1 }, { unique: true });
export const Candidate = m("Candidate", CandidateSchema, "candidates");

// ---------------------------------------------------------------- Voting sessions
const VotingSessionSchema = new Schema(
  {
    sessionId: { type: Number, required: true, unique: true }, // on-chain id
    electionId: { type: Number, required: true, index: true },
    metadataHash: hash32,
    hasMetadata: { type: Boolean, default: false },
    title: { type: String, default: "" },
    description: { type: String, default: "" },
    startTime: Date,
    endTime: Date,
    status: { type: String, enum: STATUSES, default: "DRAFT" },
    createdBy: addr,
    createdTxHash: hash32,
    votes: { type: Number, default: 0 },
  },
  opts
);
export const VotingSession = m("VotingSession", VotingSessionSchema, "votingsessions");

// ---------------------------------------------------------------- Voter eligibility
const VoterSchema = new Schema(
  {
    electionId: { type: Number, required: true },
    address: { ...addr, required: true },
    registered: { type: Boolean, default: true },
    registeredTxHash: hash32,
    registeredBy: addr,
    revokedTxHash: hash32,
  },
  opts
);
VoterSchema.index({ electionId: 1, address: 1 }, { unique: true });
export const Voter = m("Voter", VoterSchema, "voters");

// ---------------------------------------------------------------- Votes (off-chain records)
const VoteSchema = new Schema(
  {
    electionId: { type: Number, required: true },
    sessionId: { type: Number, required: true },
    voter: { ...addr, required: true },
    candidateId: { type: Number, required: true },
    txHash: { ...hash32, required: true },
    logIndex: { type: Number, required: true },
    blockNumber: { type: Number, required: true },
    blockTimestamp: { type: Number, required: true }, // unix seconds (UTC) of the block
    status: { type: String, enum: ["CONFIRMED"], default: "CONFIRMED" },
    confirmations: Number,
    verifiedAt: Date, // when the backend validated the receipt + VoteCast event
  },
  opts
);
VoteSchema.index({ txHash: 1, logIndex: 1 }, { unique: true });
VoteSchema.index({ electionId: 1, voter: 1 }, { unique: true }); // mirrors the contract's one-vote rule
VoteSchema.index({ electionId: 1, blockNumber: 1, logIndex: 1 });
VoteSchema.index({ voter: 1 });
export const Vote = m("Vote", VoteSchema, "votes");

// ---------------------------------------------------------------- Integrity commitments
const IntegrityCommitmentSchema = new Schema(
  {
    electionId: { type: Number, required: true },
    sessionId: { type: Number, default: 0 },
    version: Number, // set once anchored on-chain
    sha256Hash: { ...hash32, required: true },
    recordCount: { type: Number, required: true },
    upToBlock: { type: Number, required: true },
    status: { type: String, enum: ["PREPARED", "ANCHORED"], default: "PREPARED" },
    preparedBy: addr,
    txHash: hash32,
    blockNumber: Number,
    submittedBy: addr,
    anchoredAt: Date,
  },
  opts
);
IntegrityCommitmentSchema.index(
  { electionId: 1, version: 1 },
  { unique: true, partialFilterExpression: { version: { $type: "number" } } }
);
export const IntegrityCommitment = m("IntegrityCommitment", IntegrityCommitmentSchema, "integritycommitments");

// ---------------------------------------------------------------- Verification logs
const DiscrepancySchema = new Schema(
  {
    type: { type: String, enum: ["FIELD_MODIFIED", "RECORD_MISSING", "RECORD_ADDED", "RECORD_COUNT", "SCOPE"] },
    recordKey: String,
    txHash: String,
    field: String,
    expected: String,
    actual: String,
    note: String,
  },
  { _id: false }
);
const VerificationLogSchema = new Schema(
  {
    electionId: { type: Number, required: true, index: true },
    sessionId: { type: Number, default: 0 },
    commitmentVersion: Number,
    target: { type: String, enum: ["PRODUCTION", "SIMULATION"], default: "PRODUCTION" },
    simulationId: { type: Schema.Types.ObjectId, ref: "TamperSimulation" },
    status: {
      type: String,
      enum: ["INTEGRITY_VERIFIED", "TAMPERING_DETECTED", "NO_COMMITMENT_FOUND", "VERIFICATION_PENDING", "VERIFICATION_ERROR"],
      required: true,
      index: true,
    },
    recordsChecked: { type: Number, default: 0 },
    onChainHash: String,
    calculatedHash: String,
    onChainRecomputedHash: String, // SHA-256 recomputed by the contract's precompile (eth_call)
    onChainRecordCount: Number,
    upToBlock: Number,
    commitmentTxHash: String,
    discrepancies: [DiscrepancySchema],
    message: String,
    verifiedBy: addr,
    verifiedAt: { type: Date, default: Date.now },
  },
  opts
);
export const VerificationLog = m("VerificationLog", VerificationLogSchema, "verificationlogs");

// ---------------------------------------------------------------- Admin activity logs
const AdminActivityLogSchema = new Schema(
  {
    actor: addr,
    action: { type: String, required: true },
    source: { type: String, enum: ["API", "CHAIN"], default: "API" },
    electionId: Number,
    sessionId: Number,
    txHash: String,
    details: Schema.Types.Mixed,
  },
  opts
);
AdminActivityLogSchema.index({ createdAt: -1 });
export const AdminActivityLog = m("AdminActivityLog", AdminActivityLogSchema, "adminactivitylogs");

// ---------------------------------------------------------------- Blockchain transactions
const BlockchainTransactionSchema = new Schema(
  {
    txHash: { ...hash32, required: true, unique: true },
    from: addr,
    to: addr,
    status: { type: String, enum: ["PENDING", "CONFIRMED", "FAILED"], required: true },
    kind: String, // main EtherVote event, e.g. VoteCast, ElectionCreated
    events: [String],
    electionId: Number,
    sessionId: Number,
    blockNumber: Number,
    blockTimestamp: Number,
    gasUsed: String,
    reportedAt: Date,
  },
  opts
);
BlockchainTransactionSchema.index({ createdAt: -1 });
BlockchainTransactionSchema.index({ electionId: 1, status: 1 });
export const BlockchainTransaction = m("BlockchainTransaction", BlockchainTransactionSchema, "blockchaintransactions");

// ---------------------------------------------------------------- Supporting collections
// Every processed contract log (idempotency for the event processor).
const ChainEventSchema = new Schema(
  {
    txHash: { ...hash32, required: true },
    logIndex: { type: Number, required: true },
    blockNumber: Number,
    name: String,
    args: Schema.Types.Mixed,
  },
  opts
);
ChainEventSchema.index({ txHash: 1, logIndex: 1 }, { unique: true });
export const ChainEvent = m("ChainEvent", ChainEventSchema, "chainevents");

// Off-chain metadata prepared by an admin; linked to the on-chain entity whose event carries the same hash.
const MetadataDraftSchema = new Schema(
  {
    kind: { type: String, enum: ["election", "candidate", "session"], required: true },
    hash: { ...hash32, required: true },
    data: Schema.Types.Mixed,
    createdBy: addr,
  },
  opts
);
MetadataDraftSchema.index({ kind: 1, hash: 1 }, { unique: true });
export const MetadataDraft = m("MetadataDraft", MetadataDraftSchema, "metadatadrafts");

const AuthNonceSchema = new Schema({
  nonce: { type: String, required: true, unique: true },
  used: { type: Boolean, default: false },
  expiresAt: { type: Date, required: true },
});
AuthNonceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 });
export const AuthNonce = m("AuthNonce", AuthNonceSchema, "authnonces");

// Server-side admin sessions created after a verified wallet signature (no passwords, no JWT).
const AdminSessionSchema = new Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    address: { ...addr, required: true },
    expiresAt: { type: Date, required: true },
    revoked: { type: Boolean, default: false },
    userAgent: String,
  },
  opts
);
AdminSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 86400 });
export const AdminSession = m("AdminSession", AdminSessionSchema, "adminsessions");

const SyncStateSchema = new Schema({
  key: { type: String, required: true, unique: true },
  lastBlock: { type: Number, default: 0 },
  lastSyncAt: Date,
  lastError: String,
  lockedUntil: Date,
});
export const SyncState = m("SyncState", SyncStateSchema, "syncstates");

// Isolated demonstration dataset for the controlled tampering simulation.
const SimRecordSchema = new Schema(
  {
    blockNumber: Schema.Types.Mixed,
    candidateId: Schema.Types.Mixed,
    electionId: Schema.Types.Mixed,
    logIndex: Schema.Types.Mixed,
    sessionId: Schema.Types.Mixed,
    timestamp: Schema.Types.Mixed,
    txHash: Schema.Types.Mixed,
    voter: Schema.Types.Mixed,
  },
  { _id: false }
);
const TamperSimulationSchema = new Schema(
  {
    title: String,
    electionId: { type: Number, required: true },
    sessionId: { type: Number, default: 0 },
    commitmentVersion: { type: Number, required: true },
    commitmentHash: String,
    upToBlock: Number,
    originalRecords: [SimRecordSchema],
    workingRecords: [SimRecordSchema],
    modifications: [
      {
        _id: false,
        action: { type: String, enum: ["MODIFY_FIELD", "DELETE_RECORD", "INSERT_RECORD", "RESET"] },
        recordIndex: Number,
        field: String,
        before: String,
        after: String,
        at: { type: Date, default: Date.now },
        by: addr,
      },
    ],
    lastStatus: String,
    createdBy: addr,
    isSimulation: { type: Boolean, default: true },
  },
  opts
);
export const TamperSimulation = m("TamperSimulation", TamperSimulationSchema, "tampersimulations");
