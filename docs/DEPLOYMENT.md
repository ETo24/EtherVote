# Deployment guide (browser only, no terminal)

Everything below is done in a web browser. Order matters: **contract → database → backend → apps → connect them**.

You will need:

* A desktop browser with the **MetaMask** extension and your dedicated **administrator wallet**.
* A **GitHub** account with access to this repository.
* Free accounts at **MongoDB Atlas** (cloud.mongodb.com) and **Vercel** (vercel.com, sign in with GitHub).

> Never type your seed phrase or private key into any website, Remix, Vercel, Atlas or a chat. Nothing in EtherVote ever needs them. MetaMask signs everything itself.

Write each value you obtain into [DEPLOYMENT_RECORD.md](DEPLOYMENT_RECORD.md) as you go.

---

## Step 1: Prepare MetaMask for Sepolia

1. Open MetaMask → network selector → enable **Show test networks** → choose **Sepolia** (chain id 11155111).
2. Copy your administrator wallet's public address (starts with `0x`). This becomes the contract owner.
3. Get free test ETH from a Sepolia faucet, for example the [Google Cloud Web3 faucet](https://cloud.google.com/application/web3/faucet/ethereum/sepolia), the [Alchemy faucet](https://www.alchemy.com/faucets/ethereum-sepolia) or the [Chainstack faucet](https://faucet.chainstack.com/sepolia-testnet-faucet). About 0.1 SepoliaETH is plenty for deployment and a demonstration. Test-voter wallets each need a little SepoliaETH too.

## Step 2: Deploy the smart contract with Remix

1. Open the contract source on GitHub: `contracts/contracts/EtherVote.sol` → click **Raw** → select all and copy.
2. Open **https://remix.ethereum.org**. In *File explorer*, create a new file named `EtherVote.sol` and paste the code.
3. Open the **Solidity compiler** tab:
   * Compiler: **0.8.24** (`0.8.24+commit.e11b9ed9`)
   * Expand **Advanced Configurations**: tick **Enable optimization**, runs **200**, EVM version **cancun**.
   * Click **Compile EtherVote.sol**. There should be no errors. (Warnings, if any, are listed in the compiler panel; none are expected.)
   * With optimization off, the contract exceeds the 24 KB size limit, so the optimizer setting is required.
4. Open **Deploy & run transactions**:
   * Environment: **Injected Provider - MetaMask**. Approve the connection in MetaMask; Remix must show `Sepolia (11155111)` and your admin account.
   * Contract: **EtherVote**.
   * Next to **Deploy**, enter `initialOwner` = your administrator wallet address (Step 1.2).
   * Click **Deploy**, review the fee in MetaMask, **Confirm**.
5. When the transaction confirms, Remix lists the contract under *Deployed Contracts*. Record:
   * **Contract address** (copy icon next to the contract).
   * **Deployment transaction hash** (in the Remix terminal, or MetaMask → Activity).
   * Open `https://sepolia.etherscan.io/tx/<hash>` and record the **block number**. This is `CONTRACT_DEPLOY_BLOCK`.
6. Quick check in Remix: expand the deployed contract and click `owner`. It must show your admin address. Click `electionCount`: `0`.
7. **Verify on Etherscan** (recommended, makes the code publicly readable): in Remix enable the **Contract Verification** plugin (Plugin manager), choose Sepolia, paste the address, verify (Etherscan needs a free API key from etherscan.io → API Keys). Alternatively on Etherscan: contract page → *Contract* → *Verify and Publish* → Solidity (Single file), compiler v0.8.24, MIT, optimization **Yes** / 200 runs, EVM **cancun**, paste the source. Constructor arguments: Remix → *Deploy & run* → the deployed contract's transaction details show the ABI-encoded input; or use the ABI-encoded admin address (64 hex chars, left-padded).
8. ABI: already in the repository at `contracts/abi/EtherVote.abi.json` (also copied into the backend and both apps). In Remix, *Solidity compiler* → **ABI** button gives the same content.

## Step 3: Create the MongoDB Atlas database

1. cloud.mongodb.com → **Create** a cluster → **Free** tier (M0) → pick a region near Malaysia (e.g. Singapore) → name `ethervote`.
2. **Security → Database Access → Add New Database User**: authentication *Password*, username `ethervote-api`, click *Autogenerate Secure Password* and save it in your password manager. Role: **Read and write to any database** (or a custom role limited to database `ethervote`).
3. **Security → Network Access → Add IP Address → Allow access from anywhere (0.0.0.0/0)**. Vercel functions do not have fixed IP addresses; access is still protected by the database user password and TLS. (Paid Vercel/Atlas plans can use private networking instead.)
4. **Database → Connect → Drivers → Node.js**: copy the connection string, replace `<password>` with the generated password. This is `MONGODB_URI`. Keep it secret: it goes only into the backend's Vercel settings.
5. Nothing else to create: collections and indexes are created automatically on the backend's first connection.
6. Backups: the free tier has no automated backups. On paid tiers enable *Backup* in the cluster settings. The authoritative vote data is always on the blockchain and can be re-synced.

## Step 4: Deploy the backend on Vercel

1. vercel.com → **Add New… → Project** → import the GitHub repository `EtherVote`.
2. Project name: `ethervote-api`. **Root Directory: `backend`**. Framework preset: *Other*. Leave build settings empty.
3. **Environment Variables** (Production):

   | Name | Value |
   |---|---|
   | `MONGODB_URI` | from Step 3.4 |
   | `MONGODB_DB` | `ethervote` |
   | `RPC_URL` | `https://ethereum-sepolia-rpc.publicnode.com` (or a free Alchemy/Infura Sepolia URL for better reliability; it stays server-side) |
   | `CHAIN_ID` | `11155111` |
   | `CHAIN_NAME` | `Ethereum Sepolia` |
   | `EXPLORER_URL` | `https://sepolia.etherscan.io` |
   | `CONTRACT_ADDRESS` | from Step 2.5 |
   | `CONTRACT_DEPLOY_BLOCK` | from Step 2.5 |
   | `MIN_CONFIRMATIONS` | `2` |
   | `CORS_ORIGINS` | leave a placeholder for now, e.g. `https://example.invalid` (updated in Step 6) |
   | `CRON_SECRET` | any long random string (e.g. from a password generator) |

4. **Deploy**. Open `https://<your-api>.vercel.app/api/health`. Expected: `"ok": true`, `"db": "connected"`, `"rpcChainId": 11155111`. If `ok` is false the JSON says which part failed.
5. Settings → Functions: Node.js version 20.x or 22.x.

## Step 5: Deploy the two apps on Vercel

Repeat twice: once for the voter app, once for the admin app.

| | Voter app | Admin app |
|---|---|---|
| Project name | `ethervote-voter` | `ethervote-admin` |
| Root Directory | `voter-app` | `admin-app` |
| Framework preset | Vite (auto-detected) | Vite (auto-detected) |

Environment variables (both projects; these are public values compiled into the page, never secrets):

| Name | Value |
|---|---|
| `VITE_API_URL` | the backend URL from Step 4, e.g. `https://ethervote-api.vercel.app` (no trailing slash) |
| `VITE_CHAIN_ID` | `11155111` |
| `VITE_CHAIN_NAME` | `Ethereum Sepolia` |
| `VITE_RPC_URL` | `https://ethereum-sepolia-rpc.publicnode.com` (a public RPC; do not put a paid key here) |
| `VITE_EXPLORER_URL` | `https://sepolia.etherscan.io` |
| `VITE_NATIVE_SYMBOL` | `SepoliaETH` |
| `VITE_CONTRACT_ADDRESS` | from Step 2.5 |
| `VITE_MIN_CONFIRMATIONS` | `2` |

Deploy each and note the production URLs (Vercel → project → *Domains*).

## Step 6: Connect them

1. Backend project → Settings → Environment Variables → set `CORS_ORIGINS` to both app URLs, comma-separated, e.g.
   `https://ethervote-voter.vercel.app,https://ethervote-admin.vercel.app`
   (Admin sign-in messages are accepted only from these hosts.)
2. Backend → Deployments → latest → **Redeploy** (env changes apply on the next deployment).
3. Open the admin app → **Connect MetaMask** → **Sign in with wallet**. You should reach the dashboard.
4. Open the voter app: the home page loads; the footer shows the contract address.

## Step 7: Continuous deployment

Each Vercel project redeploys automatically when the `main` branch changes (Vercel's Git integration). Pull requests get preview deployments. GitHub Actions (`.github/workflows/ci.yml`) runs all tests on every push and pull request; merge only when it is green.

## Step 8: Background sync

* `vercel.json` in `backend/` defines a **daily** Vercel Cron job (`/api/cron/sync`, the most frequent schedule the Hobby plan allows); Vercel sends `Authorization: Bearer <CRON_SECRET>`.
* In addition the backend syncs opportunistically on public reads (at most every 15 s), whenever a browser reports a transaction, and when an admin clicks **Sync from blockchain** on the dashboard. Nothing needs to run continuously.

## Changing network later

Deploy the contract on the new network with Remix (Step 2), then change `CHAIN_ID`, `CHAIN_NAME`, `RPC_URL`, `EXPLORER_URL`, `CONTRACT_ADDRESS`, `CONTRACT_DEPLOY_BLOCK` (backend) and the matching `VITE_*` values (both apps), use a new `MONGODB_DB` name, and redeploy. No code changes.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `/api/health` shows `db: disconnected` | Check `MONGODB_URI` password and Atlas Network Access |
| Admin sign-in: "domain is not allowed" | `CORS_ORIGINS` must contain the exact admin URL; redeploy backend |
| Admin sign-in: "not an administrator" | The connected MetaMask account is not the owner/an admin on this contract |
| "Network mismatch" banner | Switch MetaMask to Sepolia (button in the banner) |
| Sync errors mentioning block range | Lower `SYNC_BLOCK_CHUNK` (e.g. 500) or use an Alchemy/Infura RPC |
| Votes confirmed on-chain but not in the dashboard | Click *Sync from blockchain*; check `CONTRACT_DEPLOY_BLOCK` is correct |
