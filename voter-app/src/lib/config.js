// Public build-time configuration (Vite injects VITE_* variables). No secrets here.
const env = import.meta.env;

export const config = {
  apiUrl: (env.VITE_API_URL || "http://localhost:4000").replace(/\/$/, ""),
  chainId: Number(env.VITE_CHAIN_ID || 11155111),
  chainName: env.VITE_CHAIN_NAME || "Ethereum Sepolia",
  rpcUrl: env.VITE_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
  explorerUrl: (env.VITE_EXPLORER_URL || "https://sepolia.etherscan.io").replace(/\/$/, ""),
  nativeSymbol: env.VITE_NATIVE_SYMBOL || "SepoliaETH",
  contractAddress: env.VITE_CONTRACT_ADDRESS || "",
  minConfirmations: Math.max(1, Number(env.VITE_MIN_CONFIRMATIONS || 2)),
};

export const isTestnet = [11155111, 17000, 560048, 31337, 80002, 84532, 421614, 11155420].includes(config.chainId);
export const chainIdHex = "0x" + config.chainId.toString(16);
export const contractConfigured = /^0x[0-9a-fA-F]{40}$/.test(config.contractAddress);
