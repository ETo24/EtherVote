# EtherVote 2.0 — Architecture and design decisions

This document covers Phase 1 (requirement analysis) and Phase 2 (system architecture).

## 1. Phase 1 findings

| Item | Finding |
|---|---|
| Existing material | The repository contained only a `README.md` heading. There was no earlier source code, contract, ABI, deployment, environment file or database to reuse or inspect. |
| Consequence | Everything is new: new contract, new ABIs, new collections, new configuration. No address, key, chain id or record from an earlier project exists anywhere in this code. |
| Owner constraints | No terminal after deployment; browser-based setup (Remix, MetaMask, MongoDB Atlas, Vercel); no private keys on any server; Sepolia for development and demonstration. |

### Confirmed decisions (from the project owner)

| # | Decision | Where it is enforced |
|---|---|---|
| D1 | **One vote per wallet per election**, across all sessions. A voter may vote only while a session is OPEN. Opening another session never resets eligibility. | `EtherVote.sol` `_hasVoted[electionId][wallet]` (not per session); unique index `votes(electionId, voter)`; voter UI text; tests `does not reset hasVoted when another session…` |
| D2 | **Admin-signed SHA-256 commitments through MetaMask.** Backend computes the canonical SHA-256; the admin reviews and signs `submitCommitment`. No signing key on the backend or Vercel. | `integrityService.prepareCommitment` (read-only), admin `Integrity` tab (browser recomputes SHA-256 before signing), backend uses a read-only `JsonRpcProvider` only |
| D3 | **Ethereum Sepolia** (chain 11155111) for development, testing and the FYP demonstration; network configurable. | `CHAIN_ID`, `RPC_URL`, `EXPLORER_URL` (backend) and `VITE_CHAIN_ID`, `VITE_RPC_URL`, … (apps). No chain id or address is hard-coded. |
| D4 | **One dedicated owner wallet**, with role-based extra administrators. Owner address supplied at deployment. | Constructor `initialOwner`, `addAdmin/removeAdmin` (owner only), two-step `transferOwnership/acceptOwnership`, Administrators page |

### Choices made during design (and why)

| Choice | Reason |
|---|---|
| **One multi-election contract instead of a factory** | A factory would deploy a new contract per election: more gas, more addresses to configure and verify, and the apps would have to discover them. A single contract with `electionId`-scoped storage gives the same isolation between elections with one address, one ABI and one Remix deployment. |
| **Sign-In With Ethereum (EIP-4361) + opaque server session for admin API calls** | The spec forbids passwords and JWTs and requires signed wallet requests with nonce, timestamp and expiry. The admin signs one EIP-4361 message; the backend verifies the signature, consumes the single-use nonce, checks `isAdmin()` on the contract and issues a random token (only its SHA-256 is stored). Every admin request re-checks `isAdmin()` on-chain, so removing an admin on-chain also revokes API access. Asking for a MetaMask signature on every API click would be unusable. |
| **Metadata hashes on-chain, text off-chain** | Titles, descriptions and images are stored in MongoDB; their SHA-256 (canonical form) is stored on-chain with each election, candidate and session. This keeps gas low while making a candidate's identity impossible to change silently after scheduling. |
| **Chain → database sync by reading events** | MongoDB is never updated from what a browser claims. Browsers only report a transaction hash; the backend fetches the receipt from its own RPC, checks the contract address, status and confirmations, and parses the events. A log scanner (`/api/sync`, throttled on reads, admin button, daily Vercel Cron) picks up anything nobody reported. |
| **Vercel serverless for the backend** | The owner wants no server maintenance. There is no long-running worker: sync is incremental and resumable (cursor in `syncstates`), bounded per request. |
| **Public ballots** | A plain public chain cannot provide ballot secrecy. EtherVote states this everywhere instead of claiming anonymity. See §8. |

## 2. Component overview

```mermaid
flowchart LR
  subgraph Browser
    V[Voter app<br/>React + Vite<br/>ethervote-voter]
    A[Admin app<br/>React + Vite<br/>ethervote-admin]
    MM[(MetaMask)]
  end
  subgraph Vercel
    API[Backend API<br/>Node.js + Express<br/>serverless function]
    CRON[[Vercel Cron<br/>daily sync]]
  end
  DB[(MongoDB Atlas)]
  RPC[Sepolia RPC]
  SC[[EtherVote.sol<br/>Sepolia]]

  V -- REST (public) --> API
  A -- REST (SIWE session) --> API
  V -- sign vote tx --> MM
  A -- sign admin tx / SIWE --> MM
  MM -- transactions --> SC
  V -- read-only calls --> RPC
  A -- read-only calls --> RPC
  API -- read-only: receipts, logs, eth_call --> RPC
  RPC --- SC
  API --> DB
  CRON --> API
```

* Two **independent** React apps, each with its own `package.json`, Vite config, `vercel.json` and environment variables, deployed as separate Vercel projects. They share no code at build time; the few shared files (ABI, canonical serialization) are copies kept identical by CI.
* One **shared backend** used by both apps, connected to one MongoDB Atlas database and one contract.
* The backend holds **no private key**. Every state-changing blockchain action is signed by a person in MetaMask.

## 3. Repository structure

```
contracts/            Solidity contract, Hardhat tests (run in CI), ABI export, local-only deploy script
  contracts/EtherVote.sol   <- the file you paste into Remix
  abi/EtherVote.abi.json
backend/              Express API (Vercel project root)
  api/index.js        Vercel entry
  src/config|controllers|middleware|models|routes|services|utils, server.js, app.js
  test/               canonical unit tests + end-to-end tests against a real EVM node and MongoDB
voter-app/            Voter React app (Vercel project root)
admin-app/            Admin React app (Vercel project root)
e2e/                  Browser end-to-end test (Playwright, both apps)
docs/                 All documentation and screenshots
.github/workflows/    CI
```

## 4. Smart contract design

See [SMART_CONTRACT.md](SMART_CONTRACT.md) for the full reference. Summary:

* `Election { metadataHash, startTime, endTime, mode, status, counts… }`, `Candidate { metadataHash, active, votes }`, `Session { electionId, metadataHash, startTime, endTime, status, votes }`, `Commitment { version, sessionId, sha256Hash, recordCount, upToBlock, timestamp, blockNumber, submittedBy }`.
* Election ids and session ids are global counters starting at 1; candidate ids start at 1 per election and are never reused.
* Votes are accepted only if **all** hold: election OPEN, session OPEN, the session belongs to the election, `block.timestamp` inside both windows, wallet eligible (registered mode), wallet has not voted in this election, candidate active.

### Election lifecycle

```mermaid
stateDiagram-v2
  [*] --> DRAFT: createElection
  DRAFT --> DRAFT: updateElection / add·update·remove candidate
  DRAFT --> SCHEDULED: scheduleElection (≥2 candidates)
  SCHEDULED --> DRAFT: unscheduleElection
  SCHEDULED --> OPEN: openElection (now ≥ start)
  OPEN --> PAUSED: pauseElection
  PAUSED --> OPEN: resumeElection (now < end)
  OPEN --> CLOSED: closeElection
  PAUSED --> CLOSED: closeElection
  CLOSED --> FINALIZED: finalizeElection
```

### Voting-session lifecycle

```mermaid
stateDiagram-v2
  [*] --> DRAFT: createSession (inside election window)
  DRAFT --> DRAFT: updateSession
  DRAFT --> SCHEDULED: scheduleSession
  SCHEDULED --> OPEN: openSession (election OPEN, now ≥ start)
  OPEN --> PAUSED: pauseSession
  PAUSED --> OPEN: resumeSession
  SCHEDULED --> CLOSED: closeSession
  OPEN --> CLOSED: closeSession
  PAUSED --> CLOSED: closeSession
  CLOSED --> FINALIZED: finalizeSession
```

"SCHEDULED" and "OPEN" are explicit admin actions rather than automatic, because a contract cannot act on its own. Time is still enforced: votes outside the windows are rejected even if a status says OPEN.

## 5. Voting data flow

```mermaid
sequenceDiagram
  participant Voter
  participant App as Voter app
  participant MM as MetaMask
  participant SC as EtherVote contract
  participant API as Backend
  participant DB as MongoDB
  Voter->>App: choose election, candidate
  App->>SC: canVote(election, session, wallet) (read-only)
  Voter->>App: confirm choice
  App->>MM: vote(electionId, sessionId, candidateId)
  MM->>SC: signed transaction
  SC-->>SC: checks status, window, eligibility, hasVoted
  SC-->>App: receipt (after N confirmations)
  App->>API: POST /api/tx/confirm {txHash}
  API->>SC: getTransaction, getTransactionReceipt (own RPC)
  API-->>API: check to = contract, status = 1, confirmations ≥ N, parse VoteCast
  API->>DB: insert vote record (unique txHash+logIndex, unique electionId+voter)
  API-->>App: CONFIRMED + stored record
  App-->>Voter: election, candidate, wallet, tx hash, block, time
```

## 6. Integrity commitment and verification flow

```mermaid
sequenceDiagram
  participant Admin
  participant AA as Admin app
  participant API as Backend
  participant DB as MongoDB
  participant SC as Contract
  Admin->>AA: Prepare commitment (election, scope)
  AA->>API: POST /admin/integrity/prepare
  API->>SC: sync logs to latest confirmed block B
  API->>DB: read vote records (block ≤ B)
  API->>SC: read VoteCast events (block ≤ B)
  API-->>API: records must equal chain events, else 409
  API-->>AA: canonical document + SHA-256
  AA-->>AA: recompute SHA-256 in browser, compare
  Admin->>SC: submitCommitment(id, scope, hash, count, B) via MetaMask
  Note over SC: append-only Commitment v1, v2, …
  Admin->>AA: Verify
  AA->>API: POST /admin/integrity/verify
  API->>SC: getCommitment(id, v)   (the reference value)
  API->>DB: read records (block ≤ upToBlock)
  API-->>API: canonicalize → SHA-256 → compare; on mismatch diff against chain events
  API->>SC: verifyCommitmentPreimage (EVM SHA-256 precompile, eth_call)
  API->>DB: save verification log
```

Details of the canonical format: [INTEGRITY.md](INTEGRITY.md).

## 7. Wallet authorization

| Actor | Mechanism | Enforced by |
|---|---|---|
| Voter | MetaMask signs `vote()` | Contract |
| Admin (on-chain actions) | MetaMask signs admin functions; `onlyAdmin` / `onlyOwner` modifiers | Contract |
| Admin (API) | EIP-4361 message: domain, address, URI, version, chain id, single-use nonce (5 min), issued-at, expiry → signature recovered server-side → `isAdmin()` checked on-chain → random session token (2 h, revocable, SHA-256 stored) → `isAdmin()` re-checked on every request (30 s cache) | Backend + contract |

## 8. Privacy model

EtherVote uses **public ballots**. The `VoteCast` event contains the voter's address and candidate id and is readable by anyone. The apps state this before a vote is signed, on the confirmation screen, in "My votes" and on "How it works". A secret ballot would require, for example, commit–reveal voting, blind signatures, or zero-knowledge membership proofs (e.g. Semaphore / MACI). None of these is implemented, and EtherVote does not claim ballot secrecy.

## 9. Deployment architecture

| Component | Platform | Notes |
|---|---|---|
| Contract | Sepolia via Remix + MetaMask | One deployment; address and block number go into env vars |
| Backend | Vercel project, root `backend/` | Serverless Express (`api/index.js`), daily Cron hitting `/api/cron/sync` |
| Voter app | Vercel project, root `voter-app/` | Static Vite build, SPA rewrite |
| Admin app | Vercel project, root `admin-app/` | Static Vite build, SPA rewrite, `noindex` |
| Database | MongoDB Atlas | One database `ethervote`; collections and indexes created automatically on first connection |
| CI | GitHub Actions | Contract tests, backend end-to-end tests (Hardhat node + MongoDB service), app builds, copy-consistency checks |
| CD | Vercel Git integration | Each project redeploys when `main` changes |

Step-by-step browser instructions: [DEPLOYMENT.md](DEPLOYMENT.md).
