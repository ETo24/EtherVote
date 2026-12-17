# MongoDB Atlas schema

Database: `ethervote` (configurable with `MONGODB_DB`). Mongoose models: `backend/src/models/index.js`. All dates are BSON dates (UTC); block times are unix seconds. Indexes are created automatically on first connection.

Collections marked **chain-derived** are written only by the event processor after reading the blockchain.

| Collection | Purpose | Key fields | Indexes |
|---|---|---|---|
| `elections` (chain-derived) | Election state mirrored from the contract plus off-chain metadata | `electionId`, `metadataHash`, `hasMetadata`, `title`, `description`, `category`, `timezone`, `imageUrl`, `startTime`, `endTime`, `eligibilityMode`, `status`, counts, `createdBy`, `createdTxHash`, `createdBlock`, `finalizedAt` | `electionId` unique, `status` |
| `candidates` (chain-derived) | Candidates | `electionId`, `candidateId`, `metadataHash`, `name`, `description`, `imageUrl`, `active`, `votes` (mirrored) | `(electionId, candidateId)` unique |
| `votingsessions` (chain-derived) | Sessions | `sessionId`, `electionId`, `metadataHash`, `title`, `description`, `startTime`, `endTime`, `status`, `votes`, `createdBy` | `sessionId` unique, `electionId` |
| `voters` (chain-derived) | Registered-wallet eligibility | `electionId`, `address`, `registered`, `registeredTxHash`, `revokedTxHash` | `(electionId, address)` unique |
| `votes` (chain-derived) | Off-chain vote records | `electionId`, `sessionId`, `voter`, `candidateId`, `txHash`, `logIndex`, `blockNumber`, `blockTimestamp`, `status: CONFIRMED`, `verifiedAt` | `(txHash, logIndex)` unique, `(electionId, voter)` unique, `(electionId, blockNumber, logIndex)`, `voter` |
| `integritycommitments` | Prepared and anchored commitments | `electionId`, `sessionId`, `version`, `sha256Hash`, `recordCount`, `upToBlock`, `status: PREPARED/ANCHORED`, `txHash`, `submittedBy` | `(electionId, version)` unique when version set |
| `verificationlogs` | Every verification run | `electionId`, `sessionId`, `commitmentVersion`, `target: PRODUCTION/SIMULATION`, `status`, `recordsChecked`, `onChainHash`, `calculatedHash`, `onChainRecomputedHash`, `discrepancies[]`, `verifiedBy`, `verifiedAt` | `electionId`, `status` |
| `adminactivitylogs` | Admin actions (API) and admin events (CHAIN) | `actor`, `action`, `source`, `electionId`, `sessionId`, `txHash`, `details` | `createdAt` |
| `blockchaintransactions` | Every EtherVote tx the backend saw | `txHash`, `from`, `to`, `status: PENDING/CONFIRMED/FAILED`, `kind`, `events[]`, `electionId`, `sessionId`, `blockNumber`, `blockTimestamp`, `gasUsed` | `txHash` unique, `createdAt`, `(electionId, status)` |
| `chainevents` | Processed logs (idempotency) | `txHash`, `logIndex`, `name`, `args`, `blockNumber` | `(txHash, logIndex)` unique |
| `metadatadrafts` | Admin-prepared metadata keyed by its SHA-256, linked when the matching on-chain event arrives | `kind`, `hash`, `data`, `createdBy` | `(kind, hash)` unique |
| `authnonces` | SIWE nonces | `nonce`, `used`, `expiresAt` | `nonce` unique, TTL |
| `adminsessions` | Admin sessions (SHA-256 of token only) | `tokenHash`, `address`, `expiresAt`, `revoked` | `tokenHash` unique, TTL |
| `syncstates` | Log-sync cursor and lock | `key`, `lastBlock`, `lastSyncAt`, `lastError`, `lockedUntil` | `key` unique |
| `tampersimulations` | Isolated demonstration copies | `electionId`, `commitmentVersion`, `commitmentHash`, `originalRecords[]`, `workingRecords[]`, `modifications[]`, `isSimulation: true` | — |

Duplicate prevention: the unique indexes reject a second record for the same log or the same `(election, wallet)`, mirroring the contract's rule; inserts use idempotent upserts so retries and concurrent confirmations are safe.

No private keys, seed phrases or passwords are stored anywhere. Wallet addresses are public data.
