import { Contract, Interface, JsonRpcProvider } from "ethers";
import { readFileSync } from "fs";
import { config } from "./env.js";

export const abi = JSON.parse(readFileSync(new URL("../abi/EtherVote.abi.json", import.meta.url), "utf8"));
export const iface = new Interface(abi);

export const STATUS = ["DRAFT", "SCHEDULED", "OPEN", "PAUSED", "CLOSED", "FINALIZED"];
export const MODES = ["OPEN_WALLET", "REGISTERED_WALLET"];

let cached = null;

/** Read-only access to the chain. The backend never holds a signing key. */
export function chain() {
  if (!config.rpcUrl || !config.contractAddress) {
    throw Object.assign(new Error("Blockchain is not configured (RPC_URL / CONTRACT_ADDRESS)"), { status: 503 });
  }
  const key = `${config.rpcUrl}|${config.contractAddress}|${config.chainId}`;
  if (!cached || cached.key !== key) {
    const provider = new JsonRpcProvider(config.rpcUrl, config.chainId, { staticNetwork: true, batchMaxCount: 10, cacheTimeout: -1 });
    const contract = new Contract(config.contractAddress, abi, provider);
    cached = { key, provider, contract };
  }
  return cached;
}

export function resetChain() {
  cached = null;
}
