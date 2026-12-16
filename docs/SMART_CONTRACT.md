# Smart contract reference: `EtherVote.sol`

* Solidity `0.8.24`, single file, no imports (paste directly into Remix). Licence MIT.
* Compile with the optimizer **on** (200 runs) and EVM `cancun`. Optimized runtime size ≈ 18.1 KB. Without the optimizer it is 30.3 KB, above the 24 KB limit.
* Holds no Ether (no `receive`/`fallback`, transfers revert), makes no external calls.

## Roles

| Role | Who | Can |
|---|---|---|
| Owner | `initialOwner` constructor argument (deployer if `address(0)`) | everything an admin can, plus `addAdmin`, `removeAdmin`, `transferOwnership` |
| Admin | wallets added by the owner | manage elections, candidates, voters, sessions; `submitCommitment` |
| Voter | any wallet | `vote` (subject to the rules) and all view functions |

Ownership transfer is two-step: `transferOwnership(newOwner)` then `acceptOwnership()` from `newOwner`.

## Enumerations

`Status`: `0 DRAFT, 1 SCHEDULED, 2 OPEN, 3 PAUSED, 4 CLOSED, 5 FINALIZED` (elections and sessions).
`EligibilityMode`: `0 OPEN_WALLET, 1 REGISTERED_WALLET`.

## Write functions

| Function | Access | Allowed when |
|---|---|---|
| `createElection(bytes32 metadataHash, uint64 start, uint64 end, uint8 mode) → id` | admin | `end > start`, `end > now` |
| `updateElection(id, metadataHash, start, end, mode)` | admin | DRAFT; existing sessions must fit the new window |
| `scheduleElection(id)` / `unscheduleElection(id)` | admin | DRAFT (≥2 active candidates) / SCHEDULED |
| `openElection(id)` | admin | SCHEDULED, `start ≤ now < end` |
| `pauseElection` / `resumeElection` | admin | OPEN / PAUSED (`now < end`) |
| `closeElection(id)` | admin | OPEN or PAUSED |
| `finalizeElection(id)` | admin | CLOSED |
| `addCandidate(id, metadataHash) → candidateId` | admin | DRAFT, max 100 |
| `updateCandidate(id, candidateId, metadataHash)` / `removeCandidate(id, candidateId)` | admin | DRAFT; ids never reused |
| `registerVoters(id, address[])` | admin | not CLOSED/FINALIZED, ≤200 per call |
| `revokeVoters(id, address[])` | admin | DRAFT or SCHEDULED |
| `createSession(id, metadataHash, start, end) → sessionId` | admin | election not CLOSED/FINALIZED; window inside the election window |
| `updateSession(sessionId, metadataHash, start, end)` | admin | session DRAFT |
| `scheduleSession` / `openSession` / `pauseSession` / `resumeSession` / `closeSession` / `finalizeSession` | admin | see lifecycle in ARCHITECTURE.md; `openSession` and `resumeSession` need the election OPEN |
| `vote(id, sessionId, candidateId)` | anyone | election OPEN, session OPEN and belongs to election, inside both windows, eligible, not yet voted in **this election**, candidate active |
| `submitCommitment(id, sessionId, sha256Hash, recordCount, upToBlock) → version` | admin | `sha256Hash ≠ 0`, `upToBlock ≤ block.number`, session 0 or of this election; append-only |
| `addAdmin` / `removeAdmin` / `transferOwnership` | owner | |
| `acceptOwnership` | pending owner | |

## View functions

`owner`, `pendingOwner`, `isAdmin(addr)`, `getAdmins()`, `electionCount`, `sessionCount`, `getElection(id)`, `getCandidate(id, cid)`, `getCandidates(id)`, `getSession(sid)`, `getElectionSessionIds(id)`, `getCommitment(id, version)`, `isEligible(id, addr)`, `isRegistered(id, addr)`, `hasVoted(id, addr)`, `canVote(id, sid, addr) → (bool, reason)`, `computeSha256(bytes)` (pure, EVM precompile), `verifyCommitmentPreimage(id, version, bytes) → (matches, computed, stored)`.

## Events

`ElectionCreated`, `ElectionUpdated`, `ElectionStatusChanged(id, from, to, by)`, `CandidateAdded`, `CandidateUpdated`, `CandidateRemoved`, `VoterRegistered`, `VoterRevoked`, `SessionCreated`, `SessionUpdated`, `SessionStatusChanged`, `VoteCast(electionId, sessionId, voter, candidateId)`, `CommitmentSubmitted(electionId, version, sessionId, sha256Hash, recordCount, upToBlock, submittedBy)`, `AdminAdded`, `AdminRemoved`, `OwnershipTransferStarted`, `OwnershipTransferred`.

## Custom errors

`NotOwner, NotPendingOwner, NotAdmin, ZeroAddress, AlreadyAdmin, NotAnAdmin, ElectionNotFound, SessionNotFound, CandidateNotFound, InvalidStatus(current), InvalidTimeWindow, InvalidHash, TooManyCandidates, NotEnoughCandidates, BatchTooLarge, VotingNotOpen, SessionNotOpen, OutsideVotingWindow, NotEligible, AlreadyVoted, SessionElectionMismatch, InvalidCommitmentScope`. Both apps translate these into plain sentences.

## Participating in several elections

`hasVoted` is keyed by `(electionId, wallet)`. A wallet can therefore vote once in election 1 and once in election 2, but never twice in one election, whichever session it uses. A session id from one election cannot be used to vote in another (`SessionElectionMismatch`).

## Gas notes

Measured on the local Hardhat network (optimizer on): deployment ≈ 4.0M gas, `createElection` ≈ 139k, `addCandidate` ≈ 123k, `createSession` ≈ 218k, `registerVoters` with 10 new wallets ≈ 304k (≈ 25k per extra wallet), `vote` ≈ 134k (first vote in an election), `submitCommitment` ≈ 171k. Creating an election with three candidates and a session is five transactions. On Sepolia these cost only free test ETH; on Ethereum mainnet the same actions would cost real money, so a production deployment should evaluate a low-fee EVM network (e.g. an L2 such as Base, Optimism or Arbitrum).
