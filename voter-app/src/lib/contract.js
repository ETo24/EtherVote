import { Contract, Interface, JsonRpcProvider } from "ethers";
import abi from "../abi/EtherVote.abi.json";
import { config } from "./config.js";

export const iface = new Interface(abi);
export const STATUS = ["DRAFT", "SCHEDULED", "OPEN", "PAUSED", "CLOSED", "FINALIZED"];
export const MODES = ["OPEN_WALLET", "REGISTERED_WALLET"];

let readProvider;
export function getReadProvider() {
  readProvider ??= new JsonRpcProvider(config.rpcUrl, config.chainId, { staticNetwork: true });
  return readProvider;
}

/** Read-only contract (public RPC), works without a wallet. */
export function readContract() {
  return new Contract(config.contractAddress, abi, getReadProvider());
}

/** Contract bound to the MetaMask signer, for transactions. */
export function writeContract(signer) {
  return new Contract(config.contractAddress, abi, signer);
}

const FRIENDLY = {
  NotOwner: "Only the contract owner can do this.",
  NotPendingOwner: "Only the nominated new owner can accept ownership.",
  NotAdmin: "This wallet is not an EtherVote administrator.",
  ZeroAddress: "The zero address is not allowed.",
  AlreadyAdmin: "That wallet is already an administrator.",
  NotAnAdmin: "That wallet is not an administrator.",
  ElectionNotFound: "Election not found.",
  SessionNotFound: "Voting session not found.",
  CandidateNotFound: "Candidate not found or no longer active.",
  InvalidStatus: "This action is not allowed in the current status.",
  InvalidTimeWindow: "The dates are invalid (end must be after start, in the future, and sessions must fit inside the election).",
  InvalidHash: "Missing metadata hash.",
  TooManyCandidates: "Candidate limit reached.",
  NotEnoughCandidates: "At least two active candidates are required.",
  BatchTooLarge: "Too many addresses in one transaction (max 200).",
  VotingNotOpen: "The election is not open for voting.",
  SessionNotOpen: "The voting session is not open.",
  OutsideVotingWindow: "Outside the permitted voting period.",
  NotEligible: "This wallet is not registered for this election.",
  AlreadyVoted: "This wallet has already voted in this election.",
  SessionElectionMismatch: "That session belongs to another election.",
  InvalidCommitmentScope: "Invalid commitment scope.",
};

/** Converts ethers / MetaMask errors into a readable sentence. */
export function explainError(err) {
  if (!err) return "Unknown error";
  if (err.code === "ACTION_REJECTED" || err.code === 4001 || err?.info?.error?.code === 4001) return "You rejected the request in MetaMask.";
  const data = err.data || err?.info?.error?.data || err?.error?.data || err?.revert?.data;
  const hex = typeof data === "string" ? data : data?.data;
  if (typeof hex === "string" && hex.startsWith("0x") && hex.length >= 10) {
    try {
      const parsed = iface.parseError(hex);
      if (parsed) return FRIENDLY[parsed.name] || parsed.name;
    } catch {
      /* not ours */
    }
  }
  if (err.revert?.name) return FRIENDLY[err.revert.name] || err.revert.name;
  if (err.code === "INSUFFICIENT_FUNDS") return `Not enough ${config.nativeSymbol} to pay the transaction fee.`;
  if (err.code === "NETWORK_ERROR") return "Network error. Check that MetaMask is on the correct network.";
  return err.shortMessage || err.reason || err.message || String(err);
}
