# Deployment record

Real values only. Each row says how it was checked.

## Blockchain

| Item | Value |
|---|---|
| Network | Ethereum Sepolia |
| Chain ID | 11155111 |
| Contract | EtherVote (`contracts/contracts/EtherVote.sol`) |
| Compiler | solc 0.8.24 (shown in the deployed bytecode metadata), optimizer on, EVM cancun |
| Contract address | [`0x28cb7878Ba6B71221966B40328d542F561E945Ad`](https://sepolia.etherscan.io/address/0x28cb7878Ba6B71221966B40328d542F561E945Ad) |
| Deployment transaction | [`0xe70e0a2480512fb94a3ee950a6b1cd200a408d895a3987e542c162a959f9a50d`](https://sepolia.etherscan.io/tx/0xe70e0a2480512fb94a3ee950a6b1cd200a408d895a3987e542c162a959f9a50d) |
| Deployment block (`CONTRACT_DEPLOY_BLOCK`) | 12356663 |
| Deployed at | 2026-12-17 14:38:48 UTC |
| Deployer | `0xf8c1bdaD6CC8B409E71C87Ca1AC30d8fB5da5994` |
| Owner (`initialOwner` constructor argument) | `0xf8c1bdaD6CC8B409E71C87Ca1AC30d8fB5da5994` |
| Source verification | Etherscan, Sourcify, Blockscout, Routescan (per the Remix Contract Verification receipts); Blockscout reports `is_verified: true`, name `EtherVote` |
| Runtime bytecode size | 18,112 bytes, identical to the size of the repository build |
| ABI | `contracts/abi/EtherVote.abi.json` |

Checked on 2026-12-17 through the Blockscout Sepolia API: transaction status `success`, contract creation, created contract equals the address above, constructor argument equals the deployer.

## Services

| Item | Value |
|---|---|
| Backend API URL | https://ethervote-api.vercel.app |
| Health check | https://ethervote-api.vercel.app/api/health (checked 2026-12-17 15:57 UTC: `ok: true`, db connected, RPC chain 11155111, contract `0x28cb…45Ad`, synced to block 12357034) |
| Voter app URL | https://ethervote-voter.vercel.app (loads, shows Sepolia and the contract, election list loaded from the API) |
| Admin app URL | https://ethervote-admin.vercel.app (sign-in page loads; MetaMask sign-in not yet tested) |
| MongoDB Atlas database | `ethervote` (connected, per health check) |

## Additional administrators

| Address | Added in tx |
|---|---|
| | |

## Post-deployment checks

- 2026-12-17: after CORS_ORIGINS was set and the API redeployed, the owner reported signing in to the admin dashboard with MetaMask using the owner wallet, and the voter app's API error banner disappeared.
