const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture, mine } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const S = { DRAFT: 0, SCHEDULED: 1, OPEN: 2, PAUSED: 3, CLOSED: 4, FINALIZED: 5 };
const MODE = { OPEN_WALLET: 0, REGISTERED_WALLET: 1 };
const h = (s) => ethers.sha256(ethers.toUtf8Bytes(s));

describe("EtherVote", function () {
  async function deploy() {
    const [owner, admin2, voter1, voter2, voter3, outsider] = await ethers.getSigners();
    const F = await ethers.getContractFactory("EtherVote");
    const c = await F.deploy(owner.address);
    return { c, owner, admin2, voter1, voter2, voter3, outsider };
  }

  // Election with 2 candidates and one session, all in DRAFT.
  async function draftElection(mode = MODE.OPEN_WALLET) {
    const ctx = await loadFixture(deploy);
    const now = await time.latest();
    const start = now + 100;
    const end = now + 10_000;
    await ctx.c.createElection(h("election-1"), start, end, mode);
    await ctx.c.addCandidate(1, h("alice"));
    await ctx.c.addCandidate(1, h("bob"));
    await ctx.c.createSession(1, h("session-1"), start, start + 3000);
    return { ...ctx, start, end };
  }

  // Election and session both OPEN.
  async function openElection(mode = MODE.OPEN_WALLET) {
    const ctx = await draftElection(mode);
    await ctx.c.scheduleElection(1);
    await ctx.c.scheduleSession(1);
    await time.increaseTo(ctx.start);
    await ctx.c.openElection(1);
    await ctx.c.openSession(1);
    return ctx;
  }
  const openRegistered = () => openElection(MODE.REGISTERED_WALLET);

  describe("ownership and admin roles", function () {
    it("sets the initial owner passed to the constructor", async function () {
      const [, other] = await ethers.getSigners();
      const c = await (await ethers.getContractFactory("EtherVote")).deploy(other.address);
      expect(await c.owner()).to.equal(other.address);
      expect(await c.isAdmin(other.address)).to.equal(true);
    });

    it("defaults the owner to the deployer when address(0) is passed", async function () {
      const [deployer] = await ethers.getSigners();
      const c = await (await ethers.getContractFactory("EtherVote")).deploy(ethers.ZeroAddress);
      expect(await c.owner()).to.equal(deployer.address);
    });

    it("lets the owner add and remove admins", async function () {
      const { c, admin2 } = await loadFixture(deploy);
      await expect(c.addAdmin(admin2.address)).to.emit(c, "AdminAdded");
      expect(await c.isAdmin(admin2.address)).to.equal(true);
      expect(await c.getAdmins()).to.deep.equal([admin2.address]);
      await expect(c.removeAdmin(admin2.address)).to.emit(c, "AdminRemoved");
      expect(await c.isAdmin(admin2.address)).to.equal(false);
      expect(await c.getAdmins()).to.deep.equal([]);
    });

    it("rejects admin management by non-owners, including other admins", async function () {
      const { c, admin2, outsider } = await loadFixture(deploy);
      await c.addAdmin(admin2.address);
      await expect(c.connect(admin2).addAdmin(outsider.address)).to.be.revertedWithCustomError(c, "NotOwner");
      await expect(c.connect(outsider).removeAdmin(admin2.address)).to.be.revertedWithCustomError(c, "NotOwner");
    });

    it("rejects duplicate or zero-address admins", async function () {
      const { c, owner, admin2 } = await loadFixture(deploy);
      await c.addAdmin(admin2.address);
      await expect(c.addAdmin(admin2.address)).to.be.revertedWithCustomError(c, "AlreadyAdmin");
      await expect(c.addAdmin(owner.address)).to.be.revertedWithCustomError(c, "AlreadyAdmin");
      await expect(c.addAdmin(ethers.ZeroAddress)).to.be.revertedWithCustomError(c, "ZeroAddress");
    });

    it("transfers ownership in two steps", async function () {
      const { c, owner, admin2, outsider } = await loadFixture(deploy);
      await c.transferOwnership(admin2.address);
      expect(await c.owner()).to.equal(owner.address);
      await expect(c.connect(outsider).acceptOwnership()).to.be.revertedWithCustomError(c, "NotPendingOwner");
      await expect(c.connect(admin2).acceptOwnership()).to.emit(c, "OwnershipTransferred");
      expect(await c.owner()).to.equal(admin2.address);
      expect(await c.isAdmin(owner.address)).to.equal(false);
    });

    it("an added admin can manage elections", async function () {
      const { c, admin2 } = await loadFixture(deploy);
      await c.addAdmin(admin2.address);
      const now = await time.latest();
      await expect(c.connect(admin2).createElection(h("x"), now + 10, now + 1000, MODE.OPEN_WALLET)).to.emit(
        c,
        "ElectionCreated"
      );
    });
  });

  describe("election lifecycle", function () {
    it("creates elections with incrementing ids in DRAFT", async function () {
      const { c, owner } = await loadFixture(deploy);
      const now = await time.latest();
      await expect(c.createElection(h("a"), now + 10, now + 1000, MODE.OPEN_WALLET))
        .to.emit(c, "ElectionCreated")
        .withArgs(1, h("a"), MODE.OPEN_WALLET, now + 10, now + 1000, owner.address);
      await c.createElection(h("b"), now + 10, now + 1000, MODE.REGISTERED_WALLET);
      expect(await c.electionCount()).to.equal(2);
      const e = await c.getElection(2);
      expect(e.status).to.equal(S.DRAFT);
      expect(e.mode).to.equal(MODE.REGISTERED_WALLET);
    });

    it("rejects invalid time windows and empty metadata hashes", async function () {
      const { c } = await loadFixture(deploy);
      const now = await time.latest();
      await expect(c.createElection(h("a"), now + 100, now + 50, 0)).to.be.revertedWithCustomError(c, "InvalidTimeWindow");
      await expect(c.createElection(h("a"), now - 100, now - 50, 0)).to.be.revertedWithCustomError(c, "InvalidTimeWindow");
      await expect(c.createElection(ethers.ZeroHash, now + 10, now + 50, 0)).to.be.revertedWithCustomError(c, "InvalidHash");
    });

    it("rejects election management by non-admins", async function () {
      const { c, outsider } = await draftElection();
      const now = await time.latest();
      await expect(c.connect(outsider).createElection(h("x"), now + 10, now + 99, 0)).to.be.revertedWithCustomError(c, "NotAdmin");
      await expect(c.connect(outsider).scheduleElection(1)).to.be.revertedWithCustomError(c, "NotAdmin");
      await expect(c.connect(outsider).updateElection(1, h("y"), now + 10, now + 99, 0)).to.be.revertedWithCustomError(c, "NotAdmin");
      await expect(c.connect(outsider).addCandidate(1, h("z"))).to.be.revertedWithCustomError(c, "NotAdmin");
      await expect(c.connect(outsider).closeElection(1)).to.be.revertedWithCustomError(c, "NotAdmin");
    });

    it("allows updates only in DRAFT", async function () {
      const { c, start, end } = await draftElection();
      await expect(c.updateElection(1, h("new"), start, end, MODE.REGISTERED_WALLET)).to.emit(c, "ElectionUpdated");
      expect((await c.getElection(1)).mode).to.equal(MODE.REGISTERED_WALLET);
      await c.scheduleElection(1);
      await expect(c.updateElection(1, h("again"), start, end, 0)).to.be.revertedWithCustomError(c, "InvalidStatus");
    });

    it("rejects an update that would leave a session outside the election window", async function () {
      const { c, start, end } = await draftElection();
      await expect(c.updateElection(1, h("new"), start + 500, end, 0)).to.be.revertedWithCustomError(c, "InvalidTimeWindow");
    });

    it("requires two active candidates before scheduling", async function () {
      const { c } = await loadFixture(deploy);
      const now = await time.latest();
      await c.createElection(h("a"), now + 10, now + 1000, 0);
      await c.addCandidate(1, h("only"));
      await expect(c.scheduleElection(1)).to.be.revertedWithCustomError(c, "NotEnoughCandidates");
    });

    it("runs DRAFT -> SCHEDULED -> OPEN -> PAUSED -> OPEN -> CLOSED -> FINALIZED", async function () {
      const { c, start } = await draftElection();
      await expect(c.scheduleElection(1)).to.emit(c, "ElectionStatusChanged").withArgs(1, S.DRAFT, S.SCHEDULED, anyAddr());
      await expect(c.openElection(1)).to.be.revertedWithCustomError(c, "OutsideVotingWindow");
      await time.increaseTo(start);
      await c.openElection(1);
      await c.pauseElection(1);
      expect((await c.getElection(1)).status).to.equal(S.PAUSED);
      await c.resumeElection(1);
      await c.closeElection(1);
      await expect(c.openElection(1)).to.be.revertedWithCustomError(c, "InvalidStatus");
      await c.finalizeElection(1);
      const e = await c.getElection(1);
      expect(e.status).to.equal(S.FINALIZED);
      expect(e.finalizedAt).to.be.greaterThan(0);
    });

    it("can unschedule back to DRAFT before opening", async function () {
      const { c } = await draftElection();
      await c.scheduleElection(1);
      await c.unscheduleElection(1);
      expect((await c.getElection(1)).status).to.equal(S.DRAFT);
    });

    it("rejects invalid transitions", async function () {
      const { c } = await draftElection();
      await expect(c.pauseElection(1)).to.be.revertedWithCustomError(c, "InvalidStatus");
      await expect(c.resumeElection(1)).to.be.revertedWithCustomError(c, "InvalidStatus");
      await expect(c.closeElection(1)).to.be.revertedWithCustomError(c, "InvalidStatus");
      await expect(c.finalizeElection(1)).to.be.revertedWithCustomError(c, "InvalidStatus");
      await expect(c.getElection(99)).to.be.revertedWithCustomError(c, "ElectionNotFound");
    });

    it("cannot resume after the end time", async function () {
      const { c, end } = await openElection();
      await c.pauseElection(1);
      await time.increaseTo(end + 1);
      await expect(c.resumeElection(1)).to.be.revertedWithCustomError(c, "OutsideVotingWindow");
    });
  });

  describe("candidates", function () {
    it("adds, updates and removes candidates in DRAFT only, never reusing ids", async function () {
      const { c } = await draftElection();
      await c.updateCandidate(1, 1, h("alice-v2"));
      expect((await c.getCandidate(1, 1)).metadataHash).to.equal(h("alice-v2"));
      await c.removeCandidate(1, 2);
      await c.addCandidate(1, h("carol"));
      const list = await c.getCandidates(1);
      expect(list.length).to.equal(3);
      expect(list[1].active).to.equal(false);
      expect(list[2].id).to.equal(3);
      expect((await c.getElection(1)).activeCandidateCount).to.equal(2);
      await c.scheduleElection(1);
      await expect(c.addCandidate(1, h("dave"))).to.be.revertedWithCustomError(c, "InvalidStatus");
      await expect(c.updateCandidate(1, 1, h("evil"))).to.be.revertedWithCustomError(c, "InvalidStatus");
      await expect(c.removeCandidate(1, 1)).to.be.revertedWithCustomError(c, "InvalidStatus");
    });

    it("rejects operations on unknown or removed candidates", async function () {
      const { c } = await draftElection();
      await expect(c.updateCandidate(1, 9, h("x"))).to.be.revertedWithCustomError(c, "CandidateNotFound");
      await c.removeCandidate(1, 1);
      await expect(c.removeCandidate(1, 1)).to.be.revertedWithCustomError(c, "CandidateNotFound");
    });
  });

  describe("sessions", function () {
    it("creates sessions inside the election window only", async function () {
      const { c, start, end } = await draftElection();
      await expect(c.createSession(1, h("s"), start - 1, start + 10)).to.be.revertedWithCustomError(c, "InvalidTimeWindow");
      await expect(c.createSession(1, h("s"), start, end + 1)).to.be.revertedWithCustomError(c, "InvalidTimeWindow");
      await c.createSession(1, h("s2"), start + 3000, end);
      expect(await c.getElectionSessionIds(1)).to.deep.equal([1n, 2n]);
      expect((await c.getElection(1)).sessionCount).to.equal(2);
    });

    it("requires the election to be OPEN before a session can open", async function () {
      const { c, start } = await draftElection();
      await c.scheduleElection(1);
      await c.scheduleSession(1);
      await time.increaseTo(start);
      await expect(c.openSession(1)).to.be.revertedWithCustomError(c, "VotingNotOpen");
    });

    it("runs the session lifecycle and enforces transitions", async function () {
      const { c } = await openElection();
      await c.pauseSession(1);
      expect((await c.getSession(1)).status).to.equal(S.PAUSED);
      await expect(c.pauseSession(1)).to.be.revertedWithCustomError(c, "InvalidStatus");
      await c.resumeSession(1);
      await c.closeSession(1);
      await expect(c.resumeSession(1)).to.be.revertedWithCustomError(c, "InvalidStatus");
      await c.finalizeSession(1);
      expect((await c.getSession(1)).status).to.equal(S.FINALIZED);
    });

    it("allows session updates only in DRAFT", async function () {
      const { c, start } = await draftElection();
      await c.updateSession(1, h("s-v2"), start, start + 100);
      expect((await c.getSession(1)).endTime).to.equal(start + 100);
      await c.scheduleSession(1);
      await expect(c.updateSession(1, h("s-v3"), start, start + 200)).to.be.revertedWithCustomError(c, "InvalidStatus");
    });

    it("rejects session management by non-admins", async function () {
      const { c, outsider, start } = await draftElection();
      await expect(c.connect(outsider).createSession(1, h("s"), start, start + 10)).to.be.revertedWithCustomError(c, "NotAdmin");
      await expect(c.connect(outsider).scheduleSession(1)).to.be.revertedWithCustomError(c, "NotAdmin");
    });
  });

  describe("voting: open-wallet elections", function () {
    it("accepts one vote per wallet and counts it", async function () {
      const { c, voter1, voter2 } = await openElection();
      await expect(c.connect(voter1).vote(1, 1, 1)).to.emit(c, "VoteCast").withArgs(1, 1, voter1.address, 1);
      await c.connect(voter2).vote(1, 1, 2);
      expect(await c.hasVoted(1, voter1.address)).to.equal(true);
      const list = await c.getCandidates(1);
      expect(list[0].votes).to.equal(1);
      expect(list[1].votes).to.equal(1);
      expect((await c.getElection(1)).totalVotes).to.equal(2);
      expect((await c.getSession(1)).votes).to.equal(2);
    });

    it("rejects a duplicate vote from the same wallet", async function () {
      const { c, voter1 } = await openElection();
      await c.connect(voter1).vote(1, 1, 1);
      await expect(c.connect(voter1).vote(1, 1, 2)).to.be.revertedWithCustomError(c, "AlreadyVoted");
    });

    it("does not reset hasVoted when another session of the same election opens", async function () {
      const { c, voter1, start, end } = await openElection();
      await c.createSession(1, h("session-2"), start + 3000, end);
      await c.connect(voter1).vote(1, 1, 1);
      await c.closeSession(1);
      await c.scheduleSession(2);
      await time.increaseTo(start + 3000);
      await c.openSession(2);
      await expect(c.connect(voter1).vote(1, 2, 2)).to.be.revertedWithCustomError(c, "AlreadyVoted");
      const [ok, reason] = await c.canVote(1, 2, voter1.address);
      expect(ok).to.equal(false);
      expect(reason).to.match(/already voted/);
    });

    it("lets the same wallet vote once in each of several independent elections", async function () {
      const { c, voter1, start } = await openElection();
      await c.createElection(h("election-2"), start, start + 5000, 0);
      await c.addCandidate(2, h("x"));
      await c.addCandidate(2, h("y"));
      await c.createSession(2, h("e2-s1"), start, start + 4000);
      await c.scheduleElection(2);
      await c.scheduleSession(2);
      await c.openElection(2);
      await c.openSession(2);
      await c.connect(voter1).vote(1, 1, 1);
      await c.connect(voter1).vote(2, 2, 2);
      expect(await c.hasVoted(1, voter1.address)).to.equal(true);
      expect(await c.hasVoted(2, voter1.address)).to.equal(true);
      // A session of election 2 cannot be used to vote in election 1.
      await expect(c.connect(voter1).vote(1, 2, 1)).to.be.revertedWithCustomError(c, "SessionElectionMismatch");
    });

    it("rejects votes for unknown or removed candidates", async function () {
      const { c, voter1 } = await openElection();
      await expect(c.connect(voter1).vote(1, 1, 7)).to.be.revertedWithCustomError(c, "CandidateNotFound");
      await expect(c.connect(voter1).vote(1, 1, 0)).to.be.revertedWithCustomError(c, "CandidateNotFound");
    });
  });

  describe("voting: outside an active session", function () {
    it("rejects votes while the election is DRAFT or SCHEDULED", async function () {
      const { c, voter1, start } = await draftElection();
      await expect(c.connect(voter1).vote(1, 1, 1)).to.be.revertedWithCustomError(c, "VotingNotOpen");
      await c.scheduleElection(1);
      await time.increaseTo(start);
      await expect(c.connect(voter1).vote(1, 1, 1)).to.be.revertedWithCustomError(c, "VotingNotOpen");
    });

    it("rejects votes while the session is not OPEN", async function () {
      const { c, voter1, start } = await draftElection();
      await c.scheduleElection(1);
      await c.scheduleSession(1);
      await time.increaseTo(start);
      await c.openElection(1);
      await expect(c.connect(voter1).vote(1, 1, 1)).to.be.revertedWithCustomError(c, "SessionNotOpen");
    });

    it("rejects votes while the election or session is PAUSED", async function () {
      const { c, voter1, voter2 } = await openElection();
      await c.pauseSession(1);
      await expect(c.connect(voter1).vote(1, 1, 1)).to.be.revertedWithCustomError(c, "SessionNotOpen");
      await c.resumeSession(1);
      await c.pauseElection(1);
      await expect(c.connect(voter2).vote(1, 1, 1)).to.be.revertedWithCustomError(c, "VotingNotOpen");
    });

    it("rejects votes after the session window ends even if still marked OPEN", async function () {
      const { c, voter1, start } = await openElection();
      await time.increaseTo(start + 3000);
      await expect(c.connect(voter1).vote(1, 1, 1)).to.be.revertedWithCustomError(c, "OutsideVotingWindow");
    });

    it("rejects votes after the election is CLOSED", async function () {
      const { c, voter1 } = await openElection();
      await c.closeElection(1);
      await expect(c.connect(voter1).vote(1, 1, 1)).to.be.revertedWithCustomError(c, "VotingNotOpen");
    });
  });

  describe("voting: registered-wallet elections", function () {
    it("only accepts registered wallets", async function () {
      const { c, voter1, voter2 } = await openRegistered();
      await c.registerVoters(1, [voter1.address]);
      await c.connect(voter1).vote(1, 1, 1);
      await expect(c.connect(voter2).vote(1, 1, 1)).to.be.revertedWithCustomError(c, "NotEligible");
      expect(await c.isEligible(1, voter2.address)).to.equal(false);
      const [ok, reason] = await c.canVote(1, 1, voter2.address);
      expect(ok).to.equal(false);
      expect(reason).to.match(/not registered/);
    });

    it("counts registrations, ignores duplicates and allows revocation only before opening", async function () {
      const { c, voter1, voter2 } = await draftElection(MODE.REGISTERED_WALLET);
      await c.registerVoters(1, [voter1.address, voter2.address, voter1.address]);
      expect((await c.getElection(1)).registeredVoterCount).to.equal(2);
      await expect(c.revokeVoters(1, [voter2.address])).to.emit(c, "VoterRevoked");
      expect((await c.getElection(1)).registeredVoterCount).to.equal(1);
      await c.scheduleElection(1);
      await time.increase(200);
      await c.openElection(1);
      await expect(c.revokeVoters(1, [voter1.address])).to.be.revertedWithCustomError(c, "InvalidStatus");
    });

    it("rejects registration by non-admins and batches above the limit", async function () {
      const { c, outsider, voter1 } = await draftElection(MODE.REGISTERED_WALLET);
      await expect(c.connect(outsider).registerVoters(1, [voter1.address])).to.be.revertedWithCustomError(c, "NotAdmin");
      const many = Array.from({ length: 201 }, () => ethers.Wallet.createRandom().address);
      await expect(c.registerVoters(1, many)).to.be.revertedWithCustomError(c, "BatchTooLarge");
      await expect(c.registerVoters(1, [ethers.ZeroAddress])).to.be.revertedWithCustomError(c, "ZeroAddress");
    });

    it("open-wallet elections treat every wallet as eligible", async function () {
      const { c, outsider } = await openElection();
      expect(await c.isEligible(1, outsider.address)).to.equal(true);
      const [ok] = await c.canVote(1, 1, outsider.address);
      expect(ok).to.equal(true);
    });
  });

  describe("integrity commitments", function () {
    it("lets an admin append commitments and reads them back", async function () {
      const { c, owner, voter1 } = await openElection();
      await c.connect(voter1).vote(1, 1, 1);
      const block = await ethers.provider.getBlockNumber();
      const digest = h("canonical-document-v1");
      await expect(c.submitCommitment(1, 0, digest, 1, block))
        .to.emit(c, "CommitmentSubmitted")
        .withArgs(1, 1, 0, digest, 1, block, owner.address);
      await c.submitCommitment(1, 1, h("doc-v2"), 1, block);
      const c1 = await c.getCommitment(1, 1);
      expect(c1.sha256Hash).to.equal(digest);
      expect(c1.recordCount).to.equal(1);
      expect(c1.upToBlock).to.equal(block);
      expect((await c.getCommitment(1, 2)).sessionId).to.equal(1);
      expect((await c.getElection(1)).commitmentCount).to.equal(2);
      // version 1 is still unchanged (append-only)
      expect((await c.getCommitment(1, 1)).sha256Hash).to.equal(digest);
    });

    it("rejects commitments from voters and other non-admins", async function () {
      const { c, voter1 } = await openElection();
      await expect(c.connect(voter1).submitCommitment(1, 0, h("x"), 0, 1)).to.be.revertedWithCustomError(c, "NotAdmin");
    });

    it("rejects invalid commitment scopes", async function () {
      const { c, start } = await openElection();
      await c.createElection(h("e2"), start + 10, start + 5000, 0);
      await c.createSession(2, h("e2s"), start + 10, start + 100);
      await expect(c.submitCommitment(1, 2, h("x"), 0, 1)).to.be.revertedWithCustomError(c, "InvalidCommitmentScope");
      await expect(c.submitCommitment(1, 99, h("x"), 0, 1)).to.be.revertedWithCustomError(c, "InvalidCommitmentScope");
      await expect(c.submitCommitment(1, 0, h("x"), 0, 10_000_000)).to.be.revertedWithCustomError(c, "InvalidCommitmentScope");
      await expect(c.submitCommitment(1, 0, ethers.ZeroHash, 0, 1)).to.be.revertedWithCustomError(c, "InvalidHash");
    });

    it("computes SHA-256 with the EVM precompile, matching off-chain SHA-256", async function () {
      const { c } = await loadFixture(deploy);
      const doc = ethers.toUtf8Bytes('{"schema":"ethervote.commitment.v1"}');
      const nodeDigest = "0x" + require("crypto").createHash("sha256").update(Buffer.from(doc)).digest("hex");
      expect(await c.computeSha256(doc)).to.equal(nodeDigest);
    });

    it("verifies a preimage against a stored commitment and detects a modified one", async function () {
      const { c } = await openElection();
      await mine(1);
      const doc = ethers.toUtf8Bytes('{"records":[{"candidateId":"1"}]}');
      await c.submitCommitment(1, 0, ethers.sha256(doc), 1, await ethers.provider.getBlockNumber());
      const ok = await c.verifyCommitmentPreimage(1, 1, doc);
      expect(ok.matches).to.equal(true);
      const tampered = ethers.toUtf8Bytes('{"records":[{"candidateId":"2"}]}');
      const bad = await c.verifyCommitmentPreimage(1, 1, tampered);
      expect(bad.matches).to.equal(false);
      expect(bad.computed).to.not.equal(bad.stored);
      const none = await c.verifyCommitmentPreimage(1, 5, doc);
      expect(none.matches).to.equal(false);
    });
  });

  describe("misc", function () {
    it("rejects plain Ether transfers", async function () {
      const { c, voter1 } = await loadFixture(deploy);
      await expect(voter1.sendTransaction({ to: await c.getAddress(), value: 1 })).to.be.reverted;
    });
  });
});

function anyAddr() {
  return require("@nomicfoundation/hardhat-chai-matchers/withArgs").anyValue;
}
