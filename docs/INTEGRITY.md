# SHA-256 integrity commitments and tampering detection

## Purpose

Votes live in two places: the authoritative `VoteCast` events on the blockchain and convenient off-chain copies in MongoDB (`votes`). Someone with database access could alter the copies. EtherVote periodically anchors a **SHA-256 digest** of the off-chain records on-chain; any later change to those records makes the recomputed digest differ from the anchored one.

> A blockchain **transaction** (e.g. a vote) is not the same thing as an **integrity commitment**. A commitment is a separate admin transaction (`submitCommitment`) that stores a digest of many records.

## Hash algorithm

* SHA-256 (FIPS 180-4) only. Not Keccak-256, not SHA-3.
* Off-chain: `ethers.sha256` (backend and admin browser), identical to Node's `crypto.createHash("sha256")` (asserted in tests).
* On-chain: the EVM SHA-256 precompile at address `0x02`, via Solidity `sha256()`, in `computeSha256(bytes)` and `verifyCommitmentPreimage(electionId, version, bytes)`. The backend calls the latter (free `eth_call`) during every verification and records the contract's own digest in the log as `onChainRecomputedHash`.
* The 32-byte digest is stored as `bytes32` and written as `0x` + 64 lower-case hex characters.

## Canonical serialization (schema `ethervote.commitment.v1`)

Implemented once in `backend/src/utils/canonical.js` and copied byte-for-byte to `admin-app/src/lib/canonical.js` (CI fails if they differ).

1. Every leaf value is a JSON **string**. Integers are base-10 with no sign, leading zeros or exponent. Booleans are `"true"` / `"false"`.
2. `null`, `undefined` and missing fields are serialized as the empty string `""`.
3. Strings are trimmed and Unicode-normalized to **NFC**.
4. Wallet addresses, the contract address and transaction hashes are **lower-case** `0x` hex.
5. Object keys are sorted in ascending UTF-16 code-unit order (JavaScript default sort).
6. Vote records are ordered by `blockNumber`, then `logIndex` (numeric, ascending).
7. No whitespace. The text is encoded as **UTF-8** and hashed.

### Commitment document

```json
{"chainId":"11155111","contract":"0x…","electionId":"1","recordCount":"2","records":[
  {"blockNumber":"7300011","candidateId":"1","electionId":"1","logIndex":"0","sessionId":"1","timestamp":"1797448794","txHash":"0x…","voter":"0x…"},
  {"blockNumber":"7300015","candidateId":"2","electionId":"1","logIndex":"3","sessionId":"1","timestamp":"1797448801","txHash":"0x…","voter":"0x…"}
],"schema":"ethervote.commitment.v1","sessionId":"0","upToBlock":"7300020"}
```

(Shown wrapped for reading; the real text has no line breaks or spaces.)

| Field | Meaning |
|---|---|
| `chainId`, `contract` | Bind the digest to one network and one deployment |
| `electionId` | The election |
| `sessionId` | `0` = all sessions of the election, otherwise one session |
| `upToBlock` | Only votes mined in blocks ≤ this number are covered |
| `recordCount` | Number of records |
| `records[].timestamp` | Unix seconds of the block that included the vote (UTC) |

Every record field comes from the chain (event arguments, block number, log index, block time), so the expected document can always be rebuilt from the blockchain alone.

Election, candidate and session **metadata** use the same rules with schemas `ethervote.election.v1` (`title, description, category, timezone, imageUrl`), `ethervote.candidate.v1` (`electionId, name, description, imageUrl`) and `ethervote.session.v1` (`electionId, title, description`). Those digests are passed to `createElection`, `addCandidate`, `createSession` etc.

## Commitment schedule

Commitments are **administrator-triggered snapshots** (decision D2: a human signs every commitment, no server key). The recommended schedule, shown in the admin app:

1. after each session closes (scope: that session),
2. after the election closes (scope: whole election),
3. optionally at any time during voting (e.g. hourly during a demonstration).

Trade-offs: a commitment protects only records up to its `upToBlock`. Records added later are not protected until the next commitment, and a modification made *before* a commitment would be anchored. To prevent the latter, `prepare` refuses (HTTP 409) to build a commitment unless every off-chain record matches the on-chain `VoteCast` events exactly. Commitments are append-only (`v1`, `v2`, …); an older one stays verifiable forever because it is scoped by `upToBlock`.

## Verification statuses

| Status | When |
|---|---|
| `INTEGRITY_VERIFIED` | Recomputed SHA-256 equals the digest read **from the contract** |
| `TAMPERING_DETECTED` | Digests differ. A discrepancy report lists `FIELD_MODIFIED` (record, field, expected, found), `RECORD_MISSING`, `RECORD_ADDED`, `RECORD_COUNT` |
| `NO_COMMITMENT_FOUND` | The contract has no commitment for the election |
| `VERIFICATION_PENDING` | A commitment was prepared but none is confirmed on-chain |
| `VERIFICATION_ERROR` | RPC/database failure; nothing is concluded |

The reference value always comes from `getCommitment()` on the contract. A status stored in MongoDB is never used to decide the result. Every run is saved in `verificationlogs` and can be filtered and downloaded (CSV/JSON).

For production records, the "expected" values in a discrepancy report come from the chain's `VoteCast` events. For simulations, they come from the untouched original copy.

## Controlled tampering simulation

* Admin chooses an election and an anchored commitment. The backend copies the covered records into an **isolated** document in `tampersimulations` (flag `isSimulation: true`).
* The admin can modify any field of a record, delete a record, insert a fabricated record, or reset to the original.
* "Verify" runs the same verification against the **real on-chain commitment**. Unchanged copy → `INTEGRITY_VERIFIED`; any change → `TAMPERING_DETECTED` with the changed field, original and new value, the on-chain digest and the new digest.
* Production `votes` are never touched; the UI labels the copy "SIMULATED TAMPERING · ISOLATED COPY".
* Real tampering is detected the same way: the backend end-to-end test edits a production record directly in MongoDB and verification reports `TAMPERING_DETECTED` with `candidateId` and `timestamp` flagged.

## Reproducing a digest by hand

1. In the admin app, *Prepare commitment* shows the exact canonical document. Copy it.
2. Any SHA-256 tool over the UTF-8 text gives the same digest, e.g. `printf '%s' '<document>' | sha256sum`.
3. In Remix or Etherscan "Read Contract", call `computeSha256(bytes)` with the document's UTF-8 bytes, or `getCommitment(electionId, version)` to see the anchored value.
