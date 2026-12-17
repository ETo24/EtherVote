# FYP demonstration guide

Duration: about 20 minutes. Everything happens in the browser on Sepolia.

## Before the demo

* Contract deployed and apps live ([DEPLOYMENT.md](DEPLOYMENT.md)); `/api/health` is ok.
* MetaMask with three accounts: **Admin** (owner), **Voter A**, **Voter B**, each with ≥0.02 SepoliaETH. Use a second browser profile for voters so you can show both apps side by side.
* Optional backup: a second election prepared in advance with votes already cast and a commitment anchored, in case Sepolia is slow.

## Script

| # | Action | What to point out |
|---|---|---|
| 1 | Admin app → Connect → **Sign in with wallet** | No password, no JWT: a signed one-time message checked against the contract's admin list |
| 2 | **New election**: title, dates (start = now), *Registered wallets only* or *Open wallet*, 3 candidates, first session | Each item is a transaction; metadata SHA-256 stored on-chain |
| 3 | Overview → **Schedule** → **Open**; Sessions → **Schedule** → **Open** | Status changes come from contract events; open Etherscan for one tx |
| 4 | (Registered mode) Voter eligibility → paste Voter A's address → Validate → Register | Contract enforces the list |
| 5 | Voter app as **Voter A** → election → eligible → choose → **Review** → **Confirm** | Explicit confirmation; progress; success only after confirmation; tx hash and block |
| 6 | Voter A reloads | "Already voted in this election", enforced by the contract |
| 7 | (Registered mode) Voter B tries | "Not registered", enforced by the contract |
| 8 | Admin → Sessions → Monitor | Confirmed votes, unique wallets, failed txs, countdown |
| 9 | Admin → Integrity → **Prepare commitment** | Backend checked records against chain; browser recomputed SHA-256 = backend's; show the canonical document |
| 10 | **Sign and anchor** → open the tx on Etherscan | Commitment v1 on-chain |
| 11 | **Verify** | `INTEGRITY_VERIFIED`; on-chain hash = recalculated hash = contract precompile hash |
| 12 | Tampering simulation → create copy → **Verify now** | Unchanged copy passes |
| 13 | Change record 0 `candidateId` (or `voter`, `timestamp`) → **Verify now** | `TAMPERING_DETECTED`, changed field, original vs new value, on-chain vs new digest |
| 14 | Reset → Verify | Back to verified |
| 15 | Integrity monitor → filter → **Download CSV** | Logs saved for every run |
| 16 | Overview → **Close** → **Finalize**; Results | FINAL results counted by the contract |
| 17 | Explain limitations | Public ballots; testnet only; commitment covers records up to its block |

Make clear that step 13 is a **simulation on an isolated copy**, not an attack on real records. For a "real" example, the automated test suite also edits a production record directly in the database and shows that verification catches it (see [TESTING.md](TESTING.md)).
