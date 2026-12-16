# Administrator guide

## Signing in

1. Open the admin app in a desktop browser with MetaMask.
2. **Connect MetaMask**, switch to Sepolia if asked, then **Sign in with wallet**. MetaMask shows a text message; signing it is free and is not a transaction.
3. Only the contract owner and administrators the owner added can sign in. Sessions last 2 hours or until you close the tab or switch MetaMask account.

Every change to an election is a blockchain transaction you approve in MetaMask. A progress dialog shows each one: *approve → waiting for confirmations → verified by the backend*. Keep the tab open until it finishes.

## Creating an election

*Elections → New election*

* Title, description, category, optional https image URL.
* **Time zone** and **start/end**: the times you type are in the selected zone and stored on-chain in UTC. The start may be in the past (e.g. "open now").
* **Eligibility**: *Open wallet voting* (any wallet, once) or *Registered wallets only*.
* At least two **candidates** (name, optional description and https image).
* Optional **first voting session** (use "Use election window" to cover the whole period).

Submitting sends one transaction for the election, one per candidate and one for the session. The election starts as **DRAFT**.

## Election page tabs

* **Overview & lifecycle**: configuration, on-chain counts, and the lifecycle buttons. *Edit* (DRAFT only). *Schedule* locks the configuration (needs ≥2 candidates); *Unschedule* returns to DRAFT; *Open* works from the start time; *Pause/Resume*; *Close* is permanent; *Finalize* makes results final.
* **Candidates**: add, edit, remove (DRAFT only). Removed candidates keep their id, which is never reused.
* **Voter eligibility** (registered-wallet elections): paste addresses or import a `.csv`/`.txt` file → *Validate* (invalid entries, duplicates and already-registered wallets are shown) → *Register on-chain* in batches of 200. Search the list. *Revoke* only before the election opens.
* **Voting sessions**: create/edit (DRAFT), schedule, open, pause, resume, close, finalize; countdowns; *Monitor* opens live statistics. Voting needs both the election **and** a session to be OPEN. A wallet votes once per election, whatever the number of sessions.
* **Results**: counted by the contract; preliminary until finalized; download a JSON summary. Totals cannot be edited.
* **Integrity**: create and verify SHA-256 commitments (below).

## Integrity commitments

1. Choose the scope (whole election or one session) → **Prepare commitment**. The backend checks every stored vote against the blockchain first; if anything differs it refuses.
2. Review: the browser recomputes the SHA-256 digest and must show "matches". You can expand the exact canonical document.
3. **Sign in MetaMask and anchor**. The digest is now stored on-chain as version v1, v2, ….
4. **Verify** any version. Result: `INTEGRITY_VERIFIED`, or `TAMPERING_DETECTED` with a discrepancy report.

Recommended: anchor after each session closes and after the election closes.

## Integrity monitor

*Integrity monitor* lists every verification run with filters (election, session, status, production/simulation), details including the discrepancy table, and **Download CSV / JSON** reports.

## Tampering simulation (demonstration)

*Tampering simulation* → choose an election and commitment → **Create isolated copy**. Modify a field, delete a record or insert a fabricated one, then **Verify now**. Use *Reset* to show the unchanged case again. Only the isolated copy changes; real records are never modified.

## Monitoring

* **Dashboard**: counts by status, confirmed votes (on-chain and stored), transaction activity, latest integrity status, recent activity, *Sync from blockchain*.
* **Voting sessions**, **Transactions** (confirmed / pending / failed), **Activity log** (on-chain events and API actions).
* **Administrators** (owner): add/remove administrators, two-step ownership transfer.
* **Network & system**: configuration and backend health; warns if the app and backend point at different contracts.
