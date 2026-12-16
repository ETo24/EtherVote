// Central, validated configuration. Every value comes from environment variables
// (Vercel project settings in production, backend/.env when running locally).
import { getAddress } from "ethers";

function list(v) {
  return (v || "").split(",").map((s) => s.trim()).filter(Boolean);
}
function int(v, d) {
  const n = parseInt(v ?? "", 10);
  return Number.isFinite(n) ? n : d;
}

function loadConfig() {
  const e = process.env;
  let contractAddress = null;
  if (e.CONTRACT_ADDRESS) {
    try {
      contractAddress = getAddress(e.CONTRACT_ADDRESS.trim());
    } catch {
      throw new Error("CONTRACT_ADDRESS is not a valid Ethereum address");
    }
  }
  const corsOrigins = list(e.CORS_ORIGINS);
  return {
    env: e.NODE_ENV || "development",
    port: int(e.PORT, 4000),
    mongoUri: e.MONGODB_URI || "",
    mongoDbName: e.MONGODB_DB || "ethervote",
    rpcUrl: e.RPC_URL || "",
    chainId: int(e.CHAIN_ID, 11155111),
    chainName: e.CHAIN_NAME || "Ethereum Sepolia",
    explorerUrl: (e.EXPLORER_URL || "https://sepolia.etherscan.io").replace(/\/$/, ""),
    contractAddress,
    deployBlock: int(e.CONTRACT_DEPLOY_BLOCK, 0),
    minConfirmations: Math.max(1, int(e.MIN_CONFIRMATIONS, 2)),
    syncChunk: Math.max(10, int(e.SYNC_BLOCK_CHUNK, 2000)),
    syncMaxChunksPerRequest: Math.max(1, int(e.SYNC_MAX_CHUNKS, 20)),
    corsOrigins,
    // Domains allowed in Sign-In With Ethereum messages. Defaults to the hosts of CORS_ORIGINS.
    siweDomains: list(e.SIWE_DOMAINS).length
      ? list(e.SIWE_DOMAINS)
      : corsOrigins.map((o) => {
          try {
            return new URL(o).host;
          } catch {
            return o;
          }
        }),
    sessionTtlMinutes: Math.max(5, int(e.ADMIN_SESSION_TTL_MINUTES, 120)),
    nonceTtlMinutes: 5,
    cronSecret: e.CRON_SECRET || "",
    rateLimitPerMinute: Math.max(10, int(e.RATE_LIMIT_PER_MINUTE, 300)),
    writeRateLimitPerMinute: Math.max(5, int(e.WRITE_RATE_LIMIT_PER_MINUTE, 30)),
  };
}

export const config = loadConfig();
export function reloadConfig() {
  Object.assign(config, loadConfig());
  return config;
}
