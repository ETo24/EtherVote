/**
 * End-to-end backend test against a REAL EVM node (Hardhat JSON-RPC) and a REAL MongoDB.
 *
 * Requires:
 *   TEST_RPC_URL      e.g. http://127.0.0.1:8545   (npx hardhat node, in contracts/)
 *   TEST_MONGODB_URI  e.g. mongodb://127.0.0.1:27017
 * The contract is compiled from contracts/ (artifacts must exist: npx hardhat compile).
 * Skipped automatically when the variables are not set.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ContractFactory, JsonRpcProvider, Wallet, sha256, toUtf8Bytes } from "ethers";
import request from "supertest";

const RPC = process.env.TEST_RPC_URL;
const MONGO = process.env.TEST_MONGODB_URI;
const skip = !RPC || !MONGO;

// Hardhat's well-known PUBLIC development accounts (test-only, never used on a real network).
const HARDHAT_KEYS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
  "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba",
];

describe("EtherVote backend end-to-end", { skip }, () => {
  let provider, owner, admin2, voter1, voter2, voter3, outsider, contract, app, mongoose, models;
  let token;
  const api = () => request(app);
  const authed = (method, path) => api()[method](path).set("Authorization", `Bearer ${token}`).set("Origin", "http://localhost:5174");

  async function mine(n = 1) {
    for (let i = 0; i < n; i++) await provider.send("evm_mine", []);
  }
  async function increaseTime(sec) {
    await provider.send("evm_increaseTime", [sec]);
    await mine();
  }
  async function now() {
    return (await provider.getBlock("latest")).timestamp;
  }
  async function send(txPromise) {
    const tx = await txPromise;
    await tx.wait();
    await mine(1); // reach MIN_CONFIRMATIONS=2
    return tx.hash;
  }
  async function confirm(hash) {
    const r = await api().post("/api/tx/confirm").send({ txHash: hash });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.status, "CONFIRMED");
    return r.body;
  }
  async function draft(kind, data) {
    const r = await authed("post", "/api/admin/drafts").send({ kind, data });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.hash;
  }
  async function siweLogin(wallet, overrides = {}) {
    const n = (await api().get("/api/auth/nonce")).body.nonce;
    const issued = new Date();
    const msg = [
      `${overrides.domain || "localhost:5174"} wants you to sign in with your Ethereum account:`,
      wallet.address,
      "",
      "Sign in to the EtherVote administrator console.",
      "",
      "URI: http://localhost:5174",
      "Version: 1",
      `Chain ID: ${overrides.chainId || 31337}`,
      `Nonce: ${overrides.nonce || n}`,
      `Issued At: ${issued.toISOString()}`,
      `Expiration Time: ${new Date(issued.getTime() + 5 * 60000).toISOString()}`,
    ].join("\n");
    const signature = await wallet.signMessage(msg);
    return { msg, signature, res: await api().post("/api/auth/login").send({ message: msg, signature }) };
  }

  before(async () => {
    provider = new JsonRpcProvider(RPC, undefined, { pollingInterval: 100, cacheTimeout: -1 });
    const ws = HARDHAT_KEYS.map((k) => new Wallet(k, provider));
    [owner, admin2, voter1, voter2, voter3, outsider] = ws;
    for (const w of ws) w.raw = w;

    const artifact = JSON.parse(readFileSync(new URL("../../contracts/artifacts/contracts/EtherVote.sol/EtherVote.json", import.meta.url)));
    const factory = new ContractFactory(artifact.abi, artifact.bytecode, owner);
    contract = await factory.deploy(owner.address);
    const deployTx = contract.deploymentTransaction();
    const receipt = await deployTx.wait();

    Object.assign(process.env, {
      MONGODB_URI: MONGO,
      MONGODB_DB: `ethervote_test_${Date.now()}`,
      RPC_URL: RPC,
      CHAIN_ID: "31337",
      CONTRACT_ADDRESS: await contract.getAddress(),
      CONTRACT_DEPLOY_BLOCK: String(receipt.blockNumber),
      MIN_CONFIRMATIONS: "2",
      CORS_ORIGINS: "http://localhost:5173,http://localhost:5174",
      SYNC_BLOCK_CHUNK: "50",
      WRITE_RATE_LIMIT_PER_MINUTE: "1000",
      RATE_LIMIT_PER_MINUTE: "5000",
    });
    const env = await import("../src/config/env.js");
    env.reloadConfig();
    (await import("../src/config/chain.js")).resetChain();
    app = (await import("../src/app.js")).default;
    mongoose = (await import("mongoose")).default;
    models = await import("../src/models/index.js");
  });

  after(async () => {
    if (mongoose?.connection?.readyState === 1) {
      await mongoose.connection.db.dropDatabase();
      await mongoose.disconnect();
    }
    provider?.destroy();
  });

  // ------------------------------------------------------------------ basics
  test("health reports database and chain connectivity", async () => {
    const r = await api().get("/api/health");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.db, "connected");
    assert.equal(r.body.chain.rpcChainId, 31337);
  });

  test("unknown or malformed ids return 404, never a server error", async () => {
    for (const path of ["/api/elections/999/commitments", "/api/elections/999/results", "/api/elections/abc", "/api/sessions/abc", "/api/elections/0/commitments"]) {
      const r = await api().get(path);
      assert.equal(r.status, 404, `${path} -> ${r.status} ${JSON.stringify(r.body)}`);
    }
  });

  test("admin routes reject requests without a wallet session", async () => {
    const r = await api().get("/api/admin/dashboard");
    assert.equal(r.status, 401);
  });

  // ------------------------------------------------------------------ SIWE
  test("non-admin wallets cannot sign in", async () => {
    const { res } = await siweLogin(outsider.raw);
    assert.equal(res.status, 403);
  });

  test("wrong domain and wrong chain are rejected", async () => {
    assert.equal((await siweLogin(owner.raw, { domain: "evil.example" })).res.status, 401);
    assert.equal((await siweLogin(owner.raw, { chainId: 1 })).res.status, 401);
  });

  test("owner signs in; replaying the same signature fails", async () => {
    const { msg, signature, res } = await siweLogin(owner.raw);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    token = res.body.token;
    const replay = await api().post("/api/auth/login").send({ message: msg, signature });
    assert.equal(replay.status, 401);
    assert.match(replay.body.error, /Nonce/);
  });

  test("a tampered message fails signature verification", async () => {
    const { msg, signature } = await siweLogin(owner.raw);
    const forged = msg.replace(owner.address, admin2.address);
    const r = await api().post("/api/auth/login").send({ message: forged, signature });
    assert.equal(r.status, 401);
  });

  // ------------------------------------------------------------------ full lifecycle
  const E = {};
  test("admin creates an election, candidates and a session through drafts + on-chain txs", async () => {
    const t = await now();
    E.start = t + 60;
    E.end = t + 7200;
    const h = await draft("election", { title: "Student Council 2026", description: "Annual election", category: "Student", timezone: "Asia/Kuala_Lumpur" });
    const res = await confirm(await send(contract.connect(owner).createElection(h, E.start, E.end, 0)));
    const created = res.events.find((e) => e.name === "ElectionCreated");
    E.id = Number(created.args.electionId);

    for (const name of ["Alice", "Bob", "Carol"]) {
      const ch = await draft("candidate", { electionId: E.id, name, description: `${name}'s manifesto` });
      await confirm(await send(contract.connect(owner).addCandidate(E.id, ch)));
    }
    // Remove Carol before voting starts
    await confirm(await send(contract.connect(owner).removeCandidate(E.id, 3)));

    const sh = await draft("session", { electionId: E.id, title: "Morning session", description: "" });
    const sres = await confirm(await send(contract.connect(owner).createSession(E.id, sh, E.start, E.start + 3000)));
    E.session1 = Number(sres.events.find((e) => e.name === "SessionCreated").args.sessionId);
    const sh2 = await draft("session", { electionId: E.id, title: "Afternoon session", description: "" });
    const s2 = await confirm(await send(contract.connect(owner).createSession(E.id, sh2, E.start + 3000, E.end)));
    E.session2 = Number(s2.events.find((e) => e.name === "SessionCreated").args.sessionId);

    const r = await api().get(`/api/elections/${E.id}`);
    assert.equal(r.body.election.title, "Student Council 2026");
    assert.equal(r.body.election.status, "DRAFT");
    assert.equal(r.body.election.hasMetadata, true);
    assert.deepEqual(r.body.candidates.map((c) => [c.name, c.active]), [["Alice", true], ["Bob", true], ["Carol", false]]);
    assert.deepEqual(r.body.sessions.map((s) => s.title), ["Morning session", "Afternoon session"]);
  });

  test("draft elections are hidden from the public list but visible with includeDrafts", async () => {
    assert.equal((await api().get("/api/elections")).body.elections.length, 0);
    assert.equal((await api().get("/api/elections?includeDrafts=true")).body.elections.length, 1);
  });

  test("election and session open only through the contract", async () => {
    await confirm(await send(contract.connect(owner).scheduleElection(E.id)));
    await confirm(await send(contract.connect(owner).scheduleSession(E.session1)));
    await increaseTime(120);
    await confirm(await send(contract.connect(owner).openElection(E.id)));
    await confirm(await send(contract.connect(owner).openSession(E.session1)));
    const r = await api().get(`/api/elections/${E.id}`);
    assert.equal(r.body.election.status, "OPEN");
    assert.equal(r.body.sessions[0].status, "OPEN");
  });

  test("a confirmed vote is verified from the receipt and stored off-chain", async () => {
    const hash = await send(contract.connect(voter1).vote(E.id, E.session1, 1));
    const body = await confirm(hash);
    assert.equal(body.votes.length, 1);
    assert.equal(body.votes[0].voter, voter1.address.toLowerCase());
    assert.equal(body.votes[0].candidateId, 1);
    await confirm(await send(contract.connect(voter2).vote(E.id, E.session1, 2)));
    const count = await models.Vote.countDocuments({ electionId: E.id });
    assert.equal(count, 2);
  });

  test("confirming the same transaction twice does not duplicate the record", async () => {
    const v = await models.Vote.findOne({ voter: voter1.address.toLowerCase() });
    await confirm(v.txHash);
    assert.equal(await models.Vote.countDocuments({ electionId: E.id }), 2);
  });

  test("a pending transaction (not enough confirmations) is not marked confirmed", async () => {
    const tx = await contract.connect(voter3).vote(E.id, E.session1, 2);
    await tx.wait(); // 1 confirmation only
    const r = await api().post("/api/tx/confirm").send({ txHash: tx.hash });
    assert.equal(r.status, 202);
    assert.equal(r.body.status, "PENDING");
    assert.equal(await models.Vote.countDocuments({ txHash: tx.hash.toLowerCase() }), 0);
    await mine(1);
    await confirm(tx.hash);
  });

  test("duplicate votes are rejected by the smart contract", async () => {
    await assert.rejects(contract.connect(voter1).vote(E.id, E.session1, 2), /AlreadyVoted|reverted/);
  });

  test("a reverted transaction is recorded as FAILED, never as a vote", async () => {
    // Forcing a gas limit skips estimation so the reverting transaction is actually mined
    // (as it would be on Sepolia). Hardhat's node still reports the revert, with the tx hash.
    let txHash;
    try {
      const tx = await contract.connect(voter1).vote(E.id, E.session1, 2, { gasLimit: 200000 });
      txHash = tx.hash;
      await provider.waitForTransaction(tx.hash).catch(() => {});
    } catch (err) {
      txHash = err?.error?.data?.txHash || err?.info?.error?.data?.txHash || JSON.stringify(err).match(/"txHash":"(0x[0-9a-f]{64})"/)?.[1];
    }
    assert.ok(txHash, "reverted transaction hash");
    await mine(1);
    const r = await api().post("/api/tx/confirm").send({ txHash });
    assert.equal(r.body.status, "FAILED");
    const t = await models.BlockchainTransaction.findOne({ txHash: txHash.toLowerCase() });
    assert.equal(t.status, "FAILED");
  });

  test("transactions to other contracts or malformed hashes are rejected", async () => {
    const tx = await voter2.sendTransaction({ to: outsider.address, value: 1 });
    await tx.wait();
    assert.equal((await api().post("/api/tx/confirm").send({ txHash: tx.hash })).status, 400);
    assert.equal((await api().post("/api/tx/confirm").send({ txHash: "0x1234" })).status, 400);
    assert.equal((await api().post("/api/tx/confirm").send({ txHash: { $gt: "" } })).status, 400);
  });

  test("votes never reported by a browser are picked up by chain sync", async () => {
    const [w] = [new Wallet(Wallet.createRandom().privateKey, provider)];
    await (await owner.sendTransaction({ to: w.address, value: 10n ** 17n })).wait();
    const tx = await contract.connect(w).vote(E.id, E.session1, 1);
    await tx.wait();
    await mine(2);
    const r = await authed("post", "/api/admin/sync");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await models.Vote.countDocuments({ txHash: tx.hash.toLowerCase() }), 1);
    E.syncVoter = w;
  });

  test("results come from the contract and match off-chain records", async () => {
    const r = await api().get(`/api/elections/${E.id}/results`);
    assert.equal(r.body.totalVotes, 4);
    assert.equal(r.body.resultType, "PRELIMINARY");
    assert.equal(r.body.offChainInSync, true);
    const alice = r.body.candidates.find((c) => c.name === "Alice");
    assert.equal(alice.votes, 2);
    assert.equal(alice.percentage, 50);
  });

  test("session monitoring reports votes, unique wallets and failed transactions", async () => {
    const r = await api().get(`/api/sessions/${E.session1}`);
    assert.equal(r.body.stats.confirmedVotes, 4);
    assert.equal(r.body.stats.uniqueWallets, 4);
    assert.ok(r.body.stats.failedTransactions >= 1);
  });

  test("voter history only returns that wallet's records", async () => {
    const r = await api().get(`/api/voters/${voter1.address}/history`);
    assert.equal(r.body.votes.length, 1);
    assert.equal(r.body.votes[0].electionTitle, "Student Council 2026");
    assert.equal(r.body.votes[0].candidateName, "Alice");
  });

  // ------------------------------------------------------------------ integrity
  test("verification before any commitment returns NO_COMMITMENT_FOUND", async () => {
    const r = await authed("post", "/api/admin/integrity/verify").send({ electionId: E.id });
    assert.equal(r.body.status, "NO_COMMITMENT_FOUND");
  });

  test("prepare -> admin signs commitment -> verification returns INTEGRITY_VERIFIED", async () => {
    const p = await authed("post", "/api/admin/integrity/prepare").send({ electionId: E.id, sessionId: 0 });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.recordCount, 4);
    // Independent recomputation (what the admin browser does before signing)
    assert.equal(sha256(toUtf8Bytes(p.body.canonicalDocument)), p.body.sha256Hash);
    const args = p.body.contractCall.args;
    await confirm(await send(contract.connect(owner).submitCommitment(...args)));
    const stored = await models.IntegrityCommitment.findOne({ electionId: E.id, version: 1 });
    assert.equal(stored.status, "ANCHORED");

    const v = await authed("post", "/api/admin/integrity/verify").send({ electionId: E.id });
    assert.equal(v.body.status, "INTEGRITY_VERIFIED", JSON.stringify(v.body));
    assert.equal(v.body.calculatedHash, v.body.onChainHash);
    assert.equal(v.body.onChainRecomputedHash, v.body.onChainHash); // EVM SHA-256 precompile agrees
    assert.equal(v.body.recordsChecked, 4);
  });

  test("votes after the commitment block do not break the earlier commitment", async () => {
    await confirm(await send(contract.connect(outsider).vote(E.id, E.session1, 2)));
    const v = await authed("post", "/api/admin/integrity/verify").send({ electionId: E.id, version: 1 });
    assert.equal(v.body.status, "INTEGRITY_VERIFIED");
  });

  test("controlled tampering simulation: unchanged copy passes, modified copy fails with field detail", async () => {
    const c = await authed("post", "/api/admin/simulations").send({ electionId: E.id, version: 1 });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    const id = c.body._id;
    let v = await authed("post", `/api/admin/simulations/${id}/verify`);
    assert.equal(v.body.verification.status, "INTEGRITY_VERIFIED");

    await authed("post", `/api/admin/simulations/${id}/tamper`).send({ recordIndex: 0, field: "candidateId", value: "2" });
    v = await authed("post", `/api/admin/simulations/${id}/verify`);
    assert.equal(v.body.verification.status, "TAMPERING_DETECTED");
    assert.notEqual(v.body.verification.calculatedHash, v.body.verification.onChainHash);
    const d = v.body.verification.discrepancies.find((x) => x.type === "FIELD_MODIFIED");
    assert.equal(d.field, "candidateId");
    assert.equal(d.expected, "1");
    assert.equal(d.actual, "2");

    await authed("post", `/api/admin/simulations/${id}/reset`);
    v = await authed("post", `/api/admin/simulations/${id}/verify`);
    assert.equal(v.body.verification.status, "INTEGRITY_VERIFIED");

    await authed("post", `/api/admin/simulations/${id}/tamper`).send({ action: "DELETE_RECORD", recordIndex: 1 });
    v = await authed("post", `/api/admin/simulations/${id}/verify`);
    assert.equal(v.body.verification.status, "TAMPERING_DETECTED");
    assert.ok(v.body.verification.discrepancies.some((x) => x.type === "RECORD_MISSING"));

    // Production records were not touched by the simulation
    const prod = await authed("post", "/api/admin/integrity/verify").send({ electionId: E.id, version: 1 });
    assert.equal(prod.body.status, "INTEGRITY_VERIFIED");
  });

  test("a real direct edit of a production record in MongoDB is detected against the chain", async () => {
    const victim = await models.Vote.findOne({ voter: voter2.address.toLowerCase() });
    const originalWallet = victim.voter;
    await models.Vote.updateOne({ _id: victim._id }, { $set: { candidateId: 1, blockTimestamp: victim.blockTimestamp + 5 } });
    const v = await authed("post", "/api/admin/integrity/verify").send({ electionId: E.id, version: 1 });
    assert.equal(v.body.status, "TAMPERING_DETECTED");
    const fields = v.body.discrepancies.filter((d) => d.type === "FIELD_MODIFIED").map((d) => d.field).sort();
    assert.deepEqual(fields, ["candidateId", "timestamp"]);

    // The results cross-check notices a changed candidate even though the total is unchanged
    const res = await api().get(`/api/elections/${E.id}/results`);
    assert.equal(res.body.offChainInSync, false);

    // Refuses to anchor a new commitment over tampered data
    const p = await authed("post", "/api/admin/integrity/prepare").send({ electionId: E.id });
    assert.equal(p.status, 409);

    await models.Vote.updateOne({ _id: victim._id }, { $set: { candidateId: 2, blockTimestamp: victim.blockTimestamp, voter: originalWallet } });
    const ok = await authed("post", "/api/admin/integrity/verify").send({ electionId: E.id, version: 1 });
    assert.equal(ok.body.status, "INTEGRITY_VERIFIED");
  });

  test("verification logs are stored, filterable and downloadable", async () => {
    const all = await authed("get", `/api/admin/integrity/logs?electionId=${E.id}`);
    assert.ok(all.body.logs.length >= 6);
    const tampered = await authed("get", `/api/admin/integrity/logs?status=TAMPERING_DETECTED`);
    assert.ok(tampered.body.logs.every((l) => l.status === "TAMPERING_DETECTED"));
    const csv = await authed("get", `/api/admin/integrity/report?format=csv&electionId=${E.id}`);
    assert.equal(csv.status, 200);
    assert.match(csv.text.split("\n")[0], /verifiedAt,target,electionId/);
    assert.match(csv.text, /TAMPERING_DETECTED/);
  });

  // ------------------------------------------------------------------ sessions & multi-election
  test("opening another session never resets a wallet's vote for the election", async () => {
    await confirm(await send(contract.connect(owner).closeSession(E.session1)));
    await confirm(await send(contract.connect(owner).scheduleSession(E.session2)));
    await increaseTime(3000);
    await confirm(await send(contract.connect(owner).openSession(E.session2)));
    await assert.rejects(contract.connect(voter1).vote(E.id, E.session2, 2), /AlreadyVoted|reverted/);
  });

  test("registered-wallet election: only registered wallets can vote; validation helper normalizes input", async () => {
    const t = await now();
    const h = await draft("election", { title: "Faculty referendum", description: "Registered voters only", category: "Faculty", timezone: "UTC" });
    const res = await confirm(await send(contract.connect(owner).createElection(h, t + 10, t + 5000, 1)));
    const id = Number(res.events.find((e) => e.name === "ElectionCreated").args.electionId);
    for (const name of ["Yes", "No"]) await confirm(await send(contract.connect(owner).addCandidate(id, await draft("candidate", { electionId: id, name }))));
    const sres = await confirm(await send(contract.connect(owner).createSession(id, await draft("session", { electionId: id, title: "Only session" }), t + 10, t + 4000)));
    const sid = Number(sres.events.find((e) => e.name === "SessionCreated").args.sessionId);

    const val = await authed("post", "/api/admin/voters/validate").send({ electionId: id, text: `${voter1.address}, ${voter1.address.toLowerCase()}\nnot-an-address ${voter3.address}` });
    assert.deepEqual(val.body.toRegister, [voter1.address, voter3.address]);
    assert.equal(val.body.duplicates, 1);
    assert.deepEqual(val.body.invalid, ["not-an-address"]);
    await confirm(await send(contract.connect(owner).registerVoters(id, val.body.toRegister)));
    const list = await authed("get", `/api/admin/voters?electionId=${id}`);
    assert.equal(list.body.voters.length, 2);

    await confirm(await send(contract.connect(owner).scheduleElection(id)));
    await confirm(await send(contract.connect(owner).scheduleSession(sid)));
    await increaseTime(20);
    await confirm(await send(contract.connect(owner).openElection(id)));
    await confirm(await send(contract.connect(owner).openSession(sid)));

    await confirm(await send(contract.connect(voter1).vote(id, sid, 1)));
    await assert.rejects(contract.connect(voter2).vote(id, sid, 1), /NotEligible|reverted/);
    // The same wallet voted in BOTH elections, once each.
    const hist = await api().get(`/api/voters/${voter1.address}/history`);
    assert.equal(hist.body.votes.length, 2);
  });

  test("admin roles: an added admin can sign in; a removed admin loses API access", async () => {
    await confirm(await send(contract.connect(owner).addAdmin(admin2.address)));
    const { res } = await siweLogin(admin2.raw);
    assert.equal(res.status, 200);
    const t2 = res.body.token;
    assert.equal((await api().get("/api/admin/me").set("Authorization", `Bearer ${t2}`)).status, 200);
    // No manual cache clearing: confirming the removal transaction must end the session immediately.
    await confirm(await send(contract.connect(owner).removeAdmin(admin2.address)));
    // The removed admin's session is revoked (401), so the console signs them out.
    assert.equal((await api().get("/api/admin/me").set("Authorization", `Bearer ${t2}`)).status, 401);
    // ...and they cannot sign in again.
    const again = await siweLogin(admin2.raw);
    assert.equal(again.res.status, 403);
  });

  test("dashboard figures come from stored records", async () => {
    const r = await authed("get", "/api/admin/dashboard");
    assert.equal(r.status, 200);
    assert.equal(r.body.elections.total, 2);
    assert.equal(r.body.elections.byStatus.OPEN, 2);
    assert.equal(r.body.votes.offChainConfirmedRecords, 6);
    assert.equal(r.body.votes.onChainTotal, 6);
    assert.ok(r.body.recentActivity.length > 0);
  });

  test("close and finalize produce FINAL results", async () => {
    await confirm(await send(contract.connect(owner).closeElection(E.id)));
    await confirm(await send(contract.connect(owner).finalizeElection(E.id)));
    const r = await api().get(`/api/elections/${E.id}/results`);
    assert.equal(r.body.status, "FINALIZED");
    assert.equal(r.body.resultType, "FINAL");
  });

  test("CORS only allows configured origins", async () => {
    const ok = await api().get("/api/config").set("Origin", "http://localhost:5173");
    assert.equal(ok.headers["access-control-allow-origin"], "http://localhost:5173");
    const bad = await api().get("/api/config").set("Origin", "https://evil.example");
    assert.equal(bad.headers["access-control-allow-origin"], undefined);
  });

  test("smart-account transactions (sent via a wallet contract) are accepted by their EtherVote events", async () => {
    // MetaMask Smart Accounts (EIP-7702) send the transaction to a DelegationManager, which then calls EtherVote.
    const fa = JSON.parse(readFileSync(new URL("../../contracts/artifacts/contracts/test/TestForwarder.sol/TestForwarder.json", import.meta.url)));
    const fwd = await new ContractFactory(fa.abi, fa.bytecode, owner).deploy();
    await fwd.waitForDeployment();
    const fwdAddr = await fwd.getAddress();
    await confirm(await send(contract.connect(owner).addAdmin(fwdAddr)));

    const t = await now();
    const d = await draft("election", { title: "Via smart account", description: "Created through a wallet contract", category: "Test", timezone: "UTC" });
    const data = contract.interface.encodeFunctionData("createElection", [d, t + 3600, t + 7200, 0]);
    const hash = await send(fwd.forward(await contract.getAddress(), data));
    const tx = await provider.getTransaction(hash);
    assert.equal(tx.to.toLowerCase(), fwdAddr.toLowerCase());
    const body = await confirm(hash);
    assert.equal(body.function, "ElectionCreated");
    assert.ok(body.events.some((e) => e.name === "ElectionCreated"));
    const id = Number(body.events.find((e) => e.name === "ElectionCreated").args.electionId);
    const e = await models.Election.findOne({ electionId: id });
    assert.equal(e.title, "Via smart account");

    // A wallet-contract transaction that never touches EtherVote is still rejected.
    const other = await send(fwd.forward(owner.address, "0x"));
    assert.equal((await api().post("/api/tx/confirm").send({ txHash: other })).status, 400);
  });

  test("logout revokes the admin session", async () => {
    await api().post("/api/auth/logout").set("Authorization", `Bearer ${token}`);
    assert.equal((await api().get("/api/admin/me").set("Authorization", `Bearer ${token}`)).status, 401);
  });
});
