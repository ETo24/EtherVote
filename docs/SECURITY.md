# Security assessment

Scope: `EtherVote.sol`, the Express backend, both React apps, MongoDB and the deployment setup. This is a self-review done during development, not an independent professional audit. A real election should have an external audit.

| # | Area | Risk | Mitigation in EtherVote | Evidence |
|---|---|---|---|---|
| 1 | Contract access control | Non-admins managing elections or commitments | `onlyAdmin` / `onlyOwner` on every state-changing admin function; owner-managed admin list; two-step ownership transfer | Contract tests "rejects … by non-admins", "two steps" |
| 2 | Reentrancy | Re-entering during state changes | No external calls, no Ether handling, checks-effects only; plain transfers revert | Code review; test "rejects plain Ether transfers" |
| 3 | Duplicate voting | Same wallet voting twice | `_hasVoted[electionId][wallet]` in the contract (per election, not per session); DB unique index `(electionId, voter)` as a second line | Tests "rejects a duplicate vote", "does not reset hasVoted when another session…", backend "duplicate votes are rejected by the smart contract" |
| 4 | Unauthorized election modification | Changing candidates/config after votes | Config, candidates and mode editable only in DRAFT; candidate identity bound by SHA-256 metadata hash on-chain; ids never reused | Test "adds, updates and removes candidates in DRAFT only" |
| 5 | Unauthorized session modification | Opening sessions to allow voting | Admin-only, explicit state machine; `openSession` requires election OPEN; time windows enforced on every vote | Session tests, "rejects votes after the session window ends" |
| 6 | Wallet signature verification | Forged admin identity | EIP-4361 message; `ethers.verifyMessage` recovers the signer; must equal the address in the message and be `isAdmin()` on-chain | Backend tests "non-admin wallets cannot sign in", "a tampered message fails" |
| 7 | Signature replay | Re-using a captured login | Single-use nonce consumed atomically (`findOneAndUpdate used:false→true`), 5-min nonce TTL, issued-at and expiry checked, domain and chain id bound | Test "replaying the same signature fails" |
| 8 | Nonce management | Predictable/unbounded nonces | 128-bit random nonces, TTL index cleans them up | Code |
| 9 | Input validation | Malformed input | `zod` schemas on every endpoint (types, lengths, ranges, address/hash regexes, https-only image URLs, IANA time zone check) | Test "malformed hashes are rejected" |
| 10 | MongoDB injection | `{"$gt": ""}` style operators | Middleware strips `$`-prefixed and dotted keys from bodies and queries; zod rejects non-string values; queries never embed raw user objects | Test posting `{ txHash: { $gt: "" } }` → 400 |
| 11 | CORS | Other sites calling the admin API | Allow-list from `CORS_ORIGINS`; SIWE domain allow-list as well (CORS alone does not stop non-browser clients, the signature does) | Test "CORS only allows configured origins" |
| 12 | Rate limiting | Abuse / RPC exhaustion | `express-rate-limit` general, write and auth limiters. Limitation: in-memory per serverless instance, so limits are approximate on Vercel | Code |
| 13 | API authorization | Admin endpoints without rights | `requireAdmin` on all `/admin/*`; on-chain `isAdmin()` re-checked per request; removed admins lose access | Test "a removed admin loses API access" |
| 14 | Transaction verification | Browser lying about a vote | Backend fetches tx and receipt from its own RPC; checks `to` = contract, chain id, status, confirmations ≥ `MIN_CONFIRMATIONS`; parses only logs emitted by the contract; never trusts request bodies | Tests for pending, failed, foreign-contract and duplicate confirmations |
| 15 | Database consistency | Missed or duplicated events | Idempotent `chainevents`; state refreshed from contract views after each batch; resumable log sync with a lock; commitments refused if DB ≠ chain | Test "votes never reported by a browser are picked up by chain sync"; prepare → 409 |
| 16 | Environment variables | Secrets in Git | `.env*` git-ignored, only `.env.example` templates committed; secrets live in Vercel project settings | `.gitignore` |
| 17 | Private-key exposure | Server signing key theft | No private key exists in the system. All transactions are signed in MetaMask. The backend uses a read-only RPC provider | Code (`config/chain.js`) |
| 18 | Frontend dependencies | Vulnerable packages | Few dependencies (React, React Router, ethers, Vite, Tailwind); no wallet SDKs; `npm audit` should be checked before each release | `package.json` files |
| 19 | Network mismatch | Signing on the wrong chain | Apps compare MetaMask chain id with the configured one, show a banner and offer `wallet_switchEthereumChain`; signer refuses to build on another chain; backend rejects txs from other chains; SIWE binds the chain id | UI, `getSigner()` |
| 20 | Malicious tx data | Crafted logs/inputs | Logs parsed with the contract ABI only from the configured address; unknown events ignored; strict types on all decoded values | `eventProcessor.js` |

Additional points:

* **XSS**: React escapes all text; images only from `https://` URLs with `referrerPolicy=no-referrer`; no `dangerouslySetInnerHTML`. Helmet sets security headers on the API; the apps' `vercel.json` adds `nosniff`, `X-Frame-Options: DENY` and a referrer policy.
* **Admin session token** is kept in `sessionStorage` (cleared when the tab closes), stored server-side only as SHA-256, expires after 2 h, and ends when the MetaMask account changes.
* **Simulation isolation**: the tampering feature only writes to `tampersimulations`. No API exists that edits production `votes`.
* **Privacy**: ballots are public. This is a documented limitation, not a security guarantee EtherVote claims to provide.
* **MongoDB network access** is open to `0.0.0.0/0` on the free tier because Vercel has no fixed IPs; protection relies on a strong generated password and TLS.
* **Testnet**: Sepolia is for development and demonstration only and must not be presented as a production election platform.
