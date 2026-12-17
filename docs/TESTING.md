# Testing report

All results below come from actual runs on 16–17 December 2026 in the development environment (Node.js 22, Hardhat 2.30 in-process EVM, MongoDB 7 in Docker, headless Chromium via Playwright). The same suites run in GitHub Actions on every push.

**Not yet done** (needs the owner's accounts): tests against the Sepolia deployment, tests with the real MetaMask extension, and checks of the public production URLs. See "Acceptance status" at the end.

## 1. Smart-contract tests: 44 passing

`contracts/test/EtherVote.test.js` (Hardhat + chai):

* Ownership and roles (7): constructor owner, default owner, add/remove admins, non-owner rejection, duplicates, two-step transfer, added admin can manage.
* Election lifecycle (10): creation and ids, invalid windows/hashes, non-admin rejection, DRAFT-only updates, session-window guard, ≥2 candidates rule, full DRAFT→…→FINALIZED path, unschedule, invalid transitions, no resume after end.
* Candidates (2), sessions (5), open-wallet voting (5), voting outside an active session (5), registered-wallet voting (4), integrity commitments (5, including SHA-256 precompile = Node `crypto` SHA-256 and preimage verification detecting a modified document), misc (1).

Key cases from the specification: duplicate vote rejected; vote rejected in DRAFT/SCHEDULED/PAUSED/CLOSED, outside windows and in a non-open session; **a second session does not reset `hasVoted`**; the same wallet votes once in each of two elections; unregistered wallet rejected; commitment by a voter rejected; commitments append-only.

## 2. Backend tests: 39 passing

* `backend/test/canonical.test.js` (7): key ordering, null/missing handling, integer/boolean normalization, NFC, record ordering and lower-casing, SHA-256 equality with Node `crypto`, order independence.
* `backend/test/integration.test.js` (32), against a **real JSON-RPC node** and **real MongoDB**, with the contract deployed fresh each run:
  * health, unauthenticated admin access (401)
  * SIWE: non-admin 403, wrong domain/chain 401, valid sign-in, **replay rejected**, forged message rejected
  * election + 3 candidates + 2 sessions created via drafts and on-chain txs; metadata linked by hash; drafts hidden publicly
  * lifecycle only through the contract; vote confirmed from the receipt and stored; idempotent re-confirmation; **pending tx not stored**; **duplicate vote rejected on-chain**; **reverted tx stored as FAILED, never as a vote**; foreign-contract tx, malformed hash and `{ $gt: "" }` rejected
  * unreported vote picked up by chain sync
  * results from the contract match off-chain records; session stats; voter history scoped to the wallet
  * `NO_COMMITMENT_FOUND` before any commitment; prepare → browser-style SHA-256 recomputation → `submitCommitment` → **`INTEGRITY_VERIFIED`**, with the contract's SHA-256 precompile agreeing
  * later votes do not break an earlier commitment (scoped by `upToBlock`)
  * **simulation**: unchanged copy verified; `candidateId` changed → **`TAMPERING_DETECTED`** with field, expected 1, found 2; reset → verified; deleted record → `RECORD_MISSING`; production untouched
  * **real tampering**: direct edit of a production record in MongoDB → `TAMPERING_DETECTED` (fields `candidateId`, `timestamp`); new commitment refused (409); restored → verified
  * logs stored, filterable, CSV report
  * second session cannot be used for a second vote; registered-wallet election with address validation (dedupe, invalid), eligibility enforced, same wallet voted in two elections
  * added admin signs in; removed admin loses API access; dashboard figures; close/finalize gives FINAL results; CORS allow-list; logout revokes session

## 3. Browser end-to-end test: passed

`e2e/browser-e2e.mjs` drives both built apps in Chromium. MetaMask cannot run headless, so a small EIP-1193 provider forwards requests to the local node's development accounts; the apps' wallet code is otherwise unchanged. Steps that passed:

1. Admin wallet signs in (SIWE).
2. Admin creates an election with 3 candidates and a session from the form (5 transactions, progress dialog).
3. Admin schedules and opens the election, then schedules and opens the session.
4. Voter 1 sees "eligible", selects a candidate, confirms, sees "confirmed on-chain and verified by EtherVote" with tx hash and block; on reload sees "already voted"; history page lists the vote.
5. Voter 2 votes.
6. Mobile viewport (390 × 844) renders the election page.
7. Admin prepares a commitment; the browser's SHA-256 matches; signs and anchors it; verification shows `INTEGRITY_VERIFIED`.
8. Admin creates a simulation, verifies (`INTEGRITY_VERIFIED`), changes `candidateId`, verifies again: `TAMPERING_DETECTED` with the discrepancy table.
9. Integrity monitor, dashboard and results pages render real data.
10. A non-admin wallet is refused by the admin app.

Screenshots from this run are in [`docs/screenshots/`](screenshots/).

## How to re-run (developer machine or CI)

```
# contracts
cd contracts && npm ci && npx hardhat test
# backend (needs a node and MongoDB)
npx hardhat node                                   # in contracts/
TEST_RPC_URL=http://127.0.0.1:8545 TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test   # in backend/
# browser e2e: start a node with HH_INTERVAL_MINING=1, deploy with scripts/deploy-local.js,
# run the backend and both apps (vite preview) pointed at it, then: node e2e/browser-e2e.mjs
```

The owner does not need to run any of this: GitHub Actions runs the contract and backend suites and builds both apps automatically.

## Manual test checklist on Sepolia (to do after deployment)

- [x] `/api/health` ok, chain 11155111, db connected (2026-12-17)
- [ ] Admin signs in with the real MetaMask (owner wallet signed in to the dashboard, 2026-12-17, reported by the owner); non-admin wallet refused (not yet checked)
- [ ] Network-mismatch banner appears on another network and the switch button works
- [ ] Create election, candidates, session; schedule; open; open session
- [ ] Vote from two different wallets; reject one MetaMask prompt and confirm the app reports the rejection
- [ ] Duplicate vote blocked; registered-wallet election blocks an unregistered wallet
- [ ] Anchor commitment → `INTEGRITY_VERIFIED`; simulation tamper → `TAMPERING_DETECTED`
- [ ] Close and finalize → FINAL results; download verification report
- [ ] Check on phone and tablet browsers

## Acceptance status

| Criterion | Status |
|---|---|
| Two independent React apps, backend, MongoDB schema, new Solidity contract | Done (code) |
| Contract rules, duplicate-vote rejection, tx validation, SHA-256 commitments, verification, tampering detection, logs, results from confirmed votes | Done and tested locally |
| Contract deployed to Sepolia with real address and tx | Done: `0x28cb…45Ad`, block 12356663, verified (see DEPLOYMENT_RECORD.md) |
| MongoDB Atlas connected | Done (API health check) |
| Public URLs for voter app, admin app, API | Done: all three load (see DEPLOYMENT_RECORD.md) |
| End-to-end on Sepolia with real MetaMask | **In progress**: owner admin sign-in works; test election not yet recorded |
