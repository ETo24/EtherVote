# Backend REST API

Base URL: `<backend>/api`. JSON in and out. Errors: `{ "error": "message", "details"?: … }` with the HTTP status.
Rate limits per IP: 300 req/min general, 30 req/min for `POST /tx/confirm` and `POST /sync`, 20 req/min for `/auth/*` (in-memory per serverless instance).

## Public

| Method & path | Description |
|---|---|
| `GET /health` | DB state, RPC chain id, latest block, configured contract, sync cursor. 503 if unhealthy. |
| `GET /config` | Public chain configuration (chain id, contract, explorer, confirmations). |
| `GET /elections?status=&includeDrafts=` | Elections with their sessions. DRAFT elections hidden unless `includeDrafts=true`. |
| `GET /elections/:id` | Election, candidates (incl. removed), sessions. |
| `GET /elections/:id/results` | Read **from the contract**: per-candidate votes and %, total, `resultType` PRELIMINARY/FINAL, off-chain record counts for comparison. |
| `GET /elections/:id/commitments` | All on-chain commitments (read from the contract) with their tx hash. |
| `GET /sessions/:id` | Session, stats (confirmed votes, off-chain records, unique wallets, failed txs), recent votes, failed txs, latest integrity status. |
| `GET /voters/:address/history` | That wallet's confirmed vote records plus pending/failed txs it sent. |
| `POST /tx/confirm` `{ txHash }` | Backend verifies the tx itself: sent to the contract, on the configured chain, receipt status, ≥ `MIN_CONFIRMATIONS`. Returns `200 CONFIRMED` (with decoded events and stored votes), `202 PENDING`, or `FAILED`. Idempotent. |
| `POST /sync` | Incremental log sync (bounded). |
| `GET /cron/sync` | Vercel Cron only (`Authorization: Bearer CRON_SECRET`). |

## Admin authentication (Sign-In With Ethereum)

| Method & path | Description |
|---|---|
| `GET /auth/nonce` | `{ nonce, expiresAt, chainId, domains }`. Single-use, 5 minutes. |
| `POST /auth/login` `{ message, signature }` | EIP-4361 message signed with `personal_sign`. Checks domain ∈ `SIWE_DOMAINS`, `Version: 1`, chain id, issued-at ≤ 5 min old, expiry in the future, recovered signer = address, nonce unused (atomically consumed), `isAdmin()` on-chain. Returns `{ token, address, expiresAt }`. |
| `POST /auth/logout` | Revokes the session token. |

Admin requests send `Authorization: Bearer <token>`. Every request re-checks `isAdmin()` on the contract (30 s cache).

## Admin (requires a session)

| Method & path | Description |
|---|---|
| `GET /admin/me` | Signed-in address, owner flag, admin list (from the contract). |
| `GET /admin/dashboard` | Status counts, vote totals (on-chain and off-chain), tx activity by day, latest verification per election, recent activity, sync status. |
| `POST /admin/drafts` `{ kind: election\|candidate\|session, data }` | Validates and stores metadata; returns its canonical text and SHA-256 `hash` to pass to the contract. |
| `GET /admin/voters?electionId=&search=&includeRevoked=` | Registered wallets for an election, with `hasVoted`. |
| `POST /admin/voters/validate` `{ text, electionId? }` | Parses pasted/imported addresses: valid (checksummed), invalid, duplicates, already registered, and batches of ≤200 to register. |
| `GET /admin/sessions?electionId=` | All sessions. |
| `POST /admin/integrity/prepare` `{ electionId, sessionId }` | Syncs, cross-checks off-chain records with chain events (409 on mismatch), returns canonical document, SHA-256, `upToBlock`, and the `submitCommitment` arguments. |
| `POST /admin/integrity/verify` `{ electionId, version? }` | Verifies production records against the on-chain commitment (latest if no version). Saves and returns the verification log. |
| `GET /admin/integrity/commitments?electionId=` | Prepared / anchored commitment records. |
| `GET /admin/integrity/logs?electionId=&sessionId=&status=&target=&limit=` | Verification logs. |
| `GET /admin/integrity/report?format=csv\|json&…` | Downloadable verification report. |
| `GET /admin/simulations` · `POST /admin/simulations` `{ electionId, version? }` | List / create an isolated tampering simulation. |
| `GET /admin/simulations/:id` | Original and working records, modification log. |
| `POST /admin/simulations/:id/tamper` `{ action: MODIFY_FIELD\|DELETE_RECORD\|INSERT_RECORD, recordIndex?, field?, value? }` | Modify the isolated copy. |
| `POST /admin/simulations/:id/verify` | Verify the copy against the real on-chain commitment. |
| `POST /admin/simulations/:id/reset` | Restore the copy to the committed records. |
| `GET /admin/activity?source=&electionId=&limit=` | Admin activity log (API and on-chain events). |
| `GET /admin/transactions?status=&electionId=&limit=` | Verified blockchain transactions. |
| `POST /admin/sync` | Larger incremental sync. |

There is intentionally **no** endpoint that creates, edits or deletes elections, candidates, sessions, voters, votes or results directly. Those change only through contract events.
