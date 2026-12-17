# EtherVote 2.0

Blockchain voting with off-chain tampering detection. A voter app and a separate admin app (React), a shared Node.js/Express API, MongoDB Atlas, and a new Solidity contract on Ethereum Sepolia. Votes are cast with MetaMask and enforced by the contract. SHA-256 commitments of the off-chain records are anchored on-chain, so unauthorized edits to the database can be detected.

> **Status:** deployed on Ethereum Sepolia (testnet).
> * Voter app: https://ethervote-voter.vercel.app
> * Admin app: https://ethervote-admin.vercel.app
> * API: https://ethervote-api.vercel.app ([health](https://ethervote-api.vercel.app/api/health))
> * Contract: [`0x28cb7878Ba6B71221966B40328d542F561E945Ad`](https://sepolia.etherscan.io/address/0x28cb7878Ba6B71221966B40328d542F561E945Ad) (block 12356663, source-verified)
>
> The full voting and integrity flow has been tested locally (see [docs/TESTING.md](docs/TESTING.md)); the end-to-end run on Sepolia with real MetaMask is still to do. Deployment values: [docs/DEPLOYMENT_RECORD.md](docs/DEPLOYMENT_RECORD.md).

## Contents

1. [Project overview](#1-project-overview) · 2. [Research problem](#2-research-problem) · 3. [Objectives](#3-objectives) · 4. [System architecture](#4-system-architecture) · 5. [Architecture diagram](#5-architecture-diagram) · 6. [Technology stack](#6-technology-stack) · 7. [Frontend](#7-frontend-architecture) · 8. [Backend](#8-backend-architecture) · 9. [Database](#9-database-design) · 10. [Smart contract](#10-smart-contract-architecture) · 11. [Network](#11-blockchain-network) · 12. [Wallets](#12-wallet-integration) · 13. [Voting workflow](#13-voting-workflow) · 14. [Election lifecycle](#14-election-lifecycle) · 15. [Session lifecycle](#15-voting-session-lifecycle) · 16. [Eligibility](#16-voter-eligibility) · 17. [SHA-256](#17-sha-256-implementation) · 18. [Commitments](#18-integrity-commitment-mechanism) · 19. [Tampering detection](#19-tampering-detection) · 20. [Security](#20-security-considerations) · 21. [Deployment](#21-deployment-architecture) · 22. [Environment variables](#22-environment-variables) · 23. [Testing](#23-testing-procedures) · 24. [Limitations](#24-known-limitations) · 25. [Future work](#25-future-improvements)

Further documents: [Architecture & decisions](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Database](docs/DATABASE.md) · [Smart contract](docs/SMART_CONTRACT.md) · [SHA-256 integrity](docs/INTEGRITY.md) · [Deployment](docs/DEPLOYMENT.md) · [Admin guide](docs/ADMIN_GUIDE.md) · [Voter guide](docs/VOTER_GUIDE.md) · [Testing report](docs/TESTING.md) · [Security assessment](docs/SECURITY.md) · [FYP demo guide](docs/DEMO_GUIDE.md)

## 1. Project overview

EtherVote lets an organisation run several independent elections. Administrators create elections, candidates, voter lists and voting sessions from a web console; voters vote from a separate web app with MetaMask. The contract is the authority for who may vote, when, and how votes are counted. The backend keeps a searchable copy of everything in MongoDB, verifies every transaction itself, and runs SHA-256 integrity checks against commitments stored on-chain.

## 2. Research problem

Many "blockchain voting" systems still rely on an off-chain database for reporting, history and analytics. That database can be edited by anyone with access, and the edit is invisible. EtherVote studies how blockchain-anchored SHA-256 commitments, over a precisely defined canonical serialization, can make such edits **detectable** and **explainable** (which record, which field), while the voting rules themselves are enforced by a smart contract rather than by the application.

## 3. Objectives

* Enforce one vote per wallet per election, eligibility and voting periods **in the smart contract**.
* Separate voter and administrator applications with wallet-based authorization only (no passwords, no JWT).
* Store verified off-chain records only after independent on-chain verification.
* Anchor SHA-256 commitments with administrator-signed MetaMask transactions (no server signing key).
* Detect and explain tampering; demonstrate it safely with an isolated simulation.
* Operate entirely through browsers after deployment.

## 4. System architecture

Two React apps → one REST API → MongoDB Atlas; all apps read the contract through RPC; all writes to the contract are MetaMask transactions. The backend only **reads** the chain. Details and rationale: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## 5. Architecture diagram

```mermaid
flowchart LR
  V[Voter app] -- REST --> API[Express API on Vercel]
  A[Admin app] -- REST + SIWE session --> API
  V & A -- sign txs --> MM[(MetaMask)] --> SC[[EtherVote.sol on Sepolia]]
  V & A -- read-only --> RPC[Sepolia RPC]
  API -- receipts, logs, eth_call (read-only) --> RPC --- SC
  API --> DB[(MongoDB Atlas)]
  CRON[[Vercel Cron]] --> API
```

More diagrams (lifecycles, voting sequence, commitment sequence) are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## 6. Technology stack

| Layer | Technology | Used for |
|---|---|---|
| Smart contract | **Solidity 0.8.24** | `EtherVote.sol`: elections, candidates, sessions, eligibility, votes, SHA-256 commitments |
| Contract tooling | **Hardhat 2** (+ toolbox: ethers, chai, mocha), **solc-js** | Automated tests in CI only; the owner deploys with **Remix IDE** + **MetaMask** |
| Frontend | **React 19**, **JavaScript**, **Vite 8**, **Tailwind CSS 4**, **React Router 7**, **ethers.js 6** | Voter and admin apps |
| Wallet | **MetaMask** (EIP-1193) | Signing votes, admin transactions and the admin sign-in message |
| Backend | **Node.js 20+**, **Express 5**, **Mongoose 8**, **zod**, **helmet**, **cors**, **express-rate-limit**, **ethers.js 6** | REST API, validation, chain verification and sync, integrity services |
| Database | **MongoDB Atlas** | All off-chain data |
| Hashing | **SHA-256** (ethers `sha256`, EVM precompile `0x02`) | Metadata hashes and integrity commitments |
| Hosting | **Vercel** (static apps + serverless function + Cron), **GitHub Actions** | Deployment, CD, CI |
| Testing | Node test runner, **supertest**, **Playwright** (Chromium) | Backend and browser end-to-end tests |

No AI/ML model is part of the system.

## 7. Frontend architecture

* `voter-app/` and `admin-app/` are independent Vite projects, each with its own `package.json`, `vercel.json`, `.env.example` and navigation.
* Shared building blocks are copied into each app (`lib/config.js`, `api.js`, `contract.js`, `wallet.jsx`, `components/ui.jsx`) and the ABI is generated into both by `contracts/scripts/export-abi.js`; CI checks the copies are identical.
* Voter app pages: Home, Elections (filters), Election/Vote, My votes, How it works.
* Admin app pages: Sign-in, Dashboard, Elections, New election, Election (Overview, Candidates, Voter eligibility, Sessions, Results, Integrity), Voting sessions, Session monitor, Integrity monitor, Tampering simulation, Transactions, Activity log, Administrators, Network & system.
* Screenshots: [docs/screenshots](docs/screenshots).

## 8. Backend architecture

```
backend/src/
  config/      env.js (validated config), db.js (cached Mongo connection), chain.js (read-only provider + contract)
  models/      Mongoose schemas for all collections
  services/    eventProcessor, syncService, txService, integrityService, tamperService, authService, activityLog
  controllers/ publicController, adminController, authController
  middleware/  auth (requireAdmin), security (CORS, sanitize, rate limits), errors
  routes/      index.js
  utils/       canonical.js (SHA-256 serialization), errors, format
  app.js, server.js   (api/index.js is the Vercel entry)
```

## 9. Database design

Fifteen collections, the nine from the specification (`elections`, `candidates`, `votingsessions`, `voters`, `votes`, `integritycommitments`, `verificationlogs`, `adminactivitylogs`, `blockchaintransactions`) plus supporting ones (`chainevents`, `metadatadrafts`, `authnonces`, `adminsessions`, `syncstates`, `tampersimulations`). Unique indexes prevent duplicate vote records. See [docs/DATABASE.md](docs/DATABASE.md).

## 10. Smart-contract architecture

A single contract manages many elections (a factory would add gas and configuration without benefit here). Owner + admin roles, two-step ownership transfer, explicit state machines, time windows, eligibility modes, append-only SHA-256 commitments, on-chain SHA-256 via the precompile. See [docs/SMART_CONTRACT.md](docs/SMART_CONTRACT.md).

## 11. Blockchain network

Ethereum **Sepolia** (chain id 11155111) for development, testing and the FYP demo: supported by MetaMask, free faucet ETH, public RPCs and Etherscan. It is a test network and must not be presented as a production election. Everything is configured by environment variables, so moving to another EVM chain (for real use, a low-fee L2) needs a new Remix deployment and new env values only.

## 12. Wallet integration

MetaMask through EIP-1193 (`window.ethereum`). The apps detect the wallet, show the connected address and network, warn on network mismatch and offer `wallet_switchEthereumChain`/`wallet_addEthereumChain`, and translate MetaMask and contract errors into plain sentences. There is no built-in or custodial wallet and no seed phrase or private key is ever requested.

## 13. Voting workflow

Connect → election list → eligibility check (`canVote` on-chain) → choose one candidate → confirmation dialog → MetaMask → wait for `MIN_CONFIRMATIONS` → backend verifies the receipt and `VoteCast` event → off-chain record stored → result shown (election, candidate, wallet, tx hash, block, status, time). See the sequence diagram in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#5-voting-data-flow).

## 14. Election lifecycle

`DRAFT → SCHEDULED → OPEN ⇄ PAUSED → CLOSED → FINALIZED` (and `SCHEDULED → DRAFT`). Configuration and candidates change only in DRAFT; scheduling needs ≥2 candidates; opening needs the start time.

## 15. Voting-session lifecycle

`DRAFT → SCHEDULED → OPEN ⇄ PAUSED → CLOSED → FINALIZED`. Sessions sit inside the election window; a session can open only while the election is OPEN. **One vote per wallet per election regardless of the number of sessions**: opening another session never resets anyone's vote.

## 16. Voter eligibility

* `OPEN_WALLET`: any wallet, once per election.
* `REGISTERED_WALLET`: only wallets registered on-chain by an admin (`registerVoters`, batches of 200; revocable before opening). The admin app validates, de-duplicates and imports lists from text/CSV.

Both modes are enforced in `vote()`.

## 17. SHA-256 implementation

Canonical serialization (sorted keys, all values as strings, null/missing → `""`, NFC, lower-case hex, records ordered by block and log index, no whitespace, UTF-8) then SHA-256 → `bytes32`. Same code in the backend and admin browser; the contract recomputes with the EVM precompile during verification. Exact format: [docs/INTEGRITY.md](docs/INTEGRITY.md).

## 18. Integrity commitment mechanism

Admin-triggered snapshots (after each session, after the election, or any time). The backend syncs the chain, refuses if any stored record differs from the chain events, and returns the canonical document and digest; the admin's browser recomputes the digest; the admin signs `submitCommitment(electionId, sessionId, hash, recordCount, upToBlock)` in MetaMask. Commitments are append-only and scoped by `upToBlock`.

## 19. Tampering detection

Verification reads the commitment **from the contract**, recomputes SHA-256 over the stored records, and reports `INTEGRITY_VERIFIED`, `TAMPERING_DETECTED` (with field-level discrepancies against the chain's events), `NO_COMMITMENT_FOUND`, `VERIFICATION_PENDING` or `VERIFICATION_ERROR`. Every run is logged and downloadable. The admin-only simulation edits an isolated copy, so the demo never touches real records.

## 20. Security considerations

Contract-level enforcement, no server keys, SIWE with single-use nonces and expiry, on-chain admin checks per request, independent transaction verification, input validation, operator stripping, CORS and SIWE domain allow-lists, rate limits, no secrets in the apps. Full table of the 20 required areas: [docs/SECURITY.md](docs/SECURITY.md).

## 21. Deployment architecture

Remix + MetaMask (contract) · MongoDB Atlas (database) · three Vercel projects from this repo with root directories `backend`, `voter-app`, `admin-app` · Vercel Git integration for continuous deployment · GitHub Actions CI. Browser-only steps: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## 22. Environment variables

| App | Variables (templates in each folder's `.env.example`) |
|---|---|
| Backend (secret, server-side) | `MONGODB_URI`, `MONGODB_DB`, `RPC_URL`, `CHAIN_ID`, `CHAIN_NAME`, `EXPLORER_URL`, `CONTRACT_ADDRESS`, `CONTRACT_DEPLOY_BLOCK`, `MIN_CONFIRMATIONS`, `SYNC_BLOCK_CHUNK`, `SYNC_MAX_CHUNKS`, `CORS_ORIGINS`, `SIWE_DOMAINS`, `ADMIN_SESSION_TTL_MINUTES`, `CRON_SECRET`, `RATE_LIMIT_PER_MINUTE`, `WRITE_RATE_LIMIT_PER_MINUTE` |
| Voter app / Admin app (public) | `VITE_API_URL`, `VITE_CHAIN_ID`, `VITE_CHAIN_NAME`, `VITE_RPC_URL`, `VITE_EXPLORER_URL`, `VITE_NATIVE_SYMBOL`, `VITE_CONTRACT_ADDRESS`, `VITE_MIN_CONFIRMATIONS` |

The ABI ships with the code (`*/abi/EtherVote.abi.json`). There is no signing-service configuration because there is no signing service.

## 23. Testing procedures

CI (`.github/workflows/ci.yml`) runs on every push and pull request: contract tests, ABI and shared-file consistency checks, backend tests against a Hardhat node and a MongoDB service, and production builds of both apps. Results and the manual Sepolia checklist: [docs/TESTING.md](docs/TESTING.md).

## 24. Known limitations

* **No secret ballot**: votes and wallet addresses are public on-chain.
* Sepolia is a testnet; it is not a production election platform.
* One wallet = one vote: a person with several wallets can vote several times in open-wallet elections. Use registered-wallet mode when identity matters (identity verification happens outside the system).
* Commitments are snapshots: records added after the latest commitment are not yet protected.
* Rate limits are per serverless instance. The daily Cron on Vercel's free plan means background sync relies mostly on reads, reported transactions and the admin button.
* Lifecycle transitions are admin actions, not automatic at the scheduled times (time windows are still enforced on every vote).
* Images are referenced by https URL, not uploaded.
* Admin console needs a desktop browser with MetaMask; the voter app also works in the MetaMask mobile browser.

## 25. Future improvements

* Ballot secrecy with commit–reveal or zero-knowledge membership proofs (e.g. Semaphore/MACI), only once implemented and tested.
* Merkle-tree commitments so a single record can be proven individually.
* Deployment on a low-fee L2 for real use, with fee estimates.
* Multisig (e.g. Safe) as the contract owner.
* Scheduled commitments through an automation service with an explicitly limited signing role.
* Image uploads to object storage or IPFS; email/notification of election events; accessibility audit (WCAG 2.2).

## Repository layout

```
contracts/   Solidity, Hardhat tests, ABI, export/deploy-local scripts
backend/     Express API (Vercel root)
voter-app/   Voter React app (Vercel root)
admin-app/   Admin React app (Vercel root)
e2e/         Browser end-to-end test
docs/        Documentation and screenshots
```

Licence: MIT.
