/**
 * Controlled tampering simulation (administrator-only, for the FYP demonstration).
 *
 * A simulation copies the records covered by an on-chain commitment into an ISOLATED collection
 * (`tampersimulations`). Edits are applied only to that copy; production `votes` are never touched.
 * Verification of the copy uses the real on-chain commitment, so a mismatch is a genuine
 * SHA-256 mismatch, not a flag.
 */
import { TamperSimulation } from "../models/index.js";
import { VOTE_RECORD_FIELDS, voteRecordDoc } from "../utils/canonical.js";
import { badRequest, notFound } from "../utils/errors.js";
import { lower } from "../utils/format.js";
import { dbVoteRecords, getOnChainCommitment, verifyRecords } from "./integrityService.js";
import { logActivity } from "./activityLog.js";

export async function createSimulation({ electionId, version, title, admin }) {
  const c = await getOnChainCommitment(electionId, version);
  if (!c) throw badRequest("This election has no on-chain commitment yet. Anchor a commitment first.");
  const records = (await dbVoteRecords(electionId, c.sessionId, c.upToBlock)).map(voteRecordDoc);
  const sim = await TamperSimulation.create({
    title: title || `Simulation for election #${electionId} commitment v${c.version}`,
    electionId,
    sessionId: c.sessionId,
    commitmentVersion: c.version,
    commitmentHash: c.sha256Hash,
    upToBlock: c.upToBlock,
    originalRecords: records,
    workingRecords: records,
    createdBy: lower(admin),
  });
  await logActivity({ actor: admin, action: "SIMULATION_CREATED", electionId, details: { simulationId: sim._id, version: c.version } });
  return sim.toObject();
}

export async function getSimulation(id) {
  const sim = await TamperSimulation.findById(id).lean();
  if (!sim) throw notFound("Simulation not found");
  return sim;
}

export async function tamper(id, { action = "MODIFY_FIELD", recordIndex, field, value }, admin) {
  const sim = await TamperSimulation.findById(id);
  if (!sim) throw notFound("Simulation not found");
  const records = sim.workingRecords.map((r) => ({ ...r.toObject() }));
  let mod;
  if (action === "MODIFY_FIELD") {
    if (!VOTE_RECORD_FIELDS.includes(field)) throw badRequest(`field must be one of ${VOTE_RECORD_FIELDS.join(", ")}`);
    if (!Number.isInteger(recordIndex) || recordIndex < 0 || recordIndex >= records.length) throw badRequest("recordIndex out of range");
    const before = String(records[recordIndex][field] ?? "");
    const after = String(value ?? "");
    if (after.length > 200) throw badRequest("value too long");
    records[recordIndex][field] = after;
    mod = { action, recordIndex, field, before, after };
  } else if (action === "DELETE_RECORD") {
    if (!Number.isInteger(recordIndex) || recordIndex < 0 || recordIndex >= records.length) throw badRequest("recordIndex out of range");
    const [removed] = records.splice(recordIndex, 1);
    mod = { action, recordIndex, before: JSON.stringify(removed), after: "" };
  } else if (action === "INSERT_RECORD") {
    const fake = {
      blockNumber: String(sim.upToBlock ?? 0),
      candidateId: "1",
      electionId: String(sim.electionId),
      logIndex: "999",
      sessionId: String(sim.sessionId || 1),
      timestamp: String(Math.floor(Date.now() / 1000)),
      txHash: "0x" + "f".repeat(64),
      voter: "0x" + "b".repeat(40),
      ...(value && typeof value === "object" ? value : {}),
    };
    records.push(fake);
    mod = { action, recordIndex: records.length - 1, before: "", after: JSON.stringify(fake) };
  } else {
    throw badRequest("Unknown action");
  }
  sim.workingRecords = records;
  sim.modifications.push({ ...mod, by: lower(admin) });
  await sim.save();
  await logActivity({ actor: admin, action: "SIMULATION_TAMPER", electionId: sim.electionId, details: { simulationId: id, ...mod } });
  return sim.toObject();
}

export async function resetSimulation(id, admin) {
  const sim = await TamperSimulation.findById(id);
  if (!sim) throw notFound("Simulation not found");
  sim.workingRecords = sim.originalRecords.map((r) => r.toObject());
  sim.modifications.push({ action: "RESET", by: lower(admin) });
  await sim.save();
  return sim.toObject();
}

export async function verifySimulation(id, admin) {
  const sim = await TamperSimulation.findById(id);
  if (!sim) throw notFound("Simulation not found");
  const log = await verifyRecords({
    electionId: sim.electionId,
    version: sim.commitmentVersion,
    target: "SIMULATION",
    records: sim.workingRecords.map((r) => r.toObject()),
    reference: sim.originalRecords.map((r) => r.toObject()),
    simulationId: sim._id,
    admin,
  });
  sim.lastStatus = log.status;
  await sim.save();
  return { simulation: sim.toObject(), verification: log };
}
