/**
 * Independent verification of a transaction hash reported by a browser.
 * The backend fetches the receipt itself, checks it targets the configured EtherVote contract,
 * succeeded, and has enough confirmations, then processes its events. Nothing in the request
 * body other than the hash is trusted.
 */
import { config } from "../config/env.js";
import { chain, iface } from "../config/chain.js";
import { BlockchainTransaction, Vote } from "../models/index.js";
import { badRequest, notFound } from "../utils/errors.js";
import { lower } from "../utils/format.js";
import { processLogs } from "./eventProcessor.js";

function decodeCall(data) {
  try {
    const p = iface.parseTransaction({ data });
    if (!p) return {};
    const out = { fn: p.name };
    p.fragment.inputs.forEach((inp, i) => {
      if (inp.name === "electionId") out.electionId = Number(p.args[i]);
      if (inp.name === "sessionId") out.sessionId = Number(p.args[i]);
    });
    return out;
  } catch {
    return {};
  }
}

/**
 * Is this transaction an EtherVote call? Normally `tx.to` is the contract. Smart-account wallets
 * (e.g. MetaMask Smart Account / EIP-7702) instead send the transaction to a wallet contract such
 * as a DelegationManager, which then calls EtherVote, so `tx.to` is a different address. Those
 * transactions are accepted when the contract address appears in the calldata (before mining) or
 * when the receipt contains logs emitted by the EtherVote contract (after mining). Only those
 * logs are ever processed, so a transaction cannot inject records for another contract.
 */
function targetsContract(tx, receipt, contractAddr) {
  if (lower(tx.to) === contractAddr) return true;
  if (receipt?.logs?.some((l) => lower(l.address) === contractAddr)) return true;
  return typeof tx.data === "string" && tx.data.toLowerCase().includes(contractAddr.slice(2));
}

export async function confirmTransaction(txHashRaw) {
  const txHash = lower(txHashRaw);
  if (!/^0x[0-9a-f]{64}$/.test(txHash || "")) throw badRequest("Invalid transaction hash");
  const { provider } = chain();
  const contractAddr = config.contractAddress.toLowerCase();

  const tx = await provider.getTransaction(txHash);
  if (!tx) throw notFound("Transaction not found on the configured network");
  if (tx.chainId !== undefined && Number(tx.chainId) !== config.chainId) throw badRequest("Transaction is on a different chain");
  const receipt = await provider.getTransactionReceipt(txHash);
  if (!targetsContract(tx, receipt, contractAddr)) throw badRequest("Transaction was not sent to the EtherVote contract");
  const direct = lower(tx.to) === contractAddr;
  // For a smart-account transaction the outer calldata belongs to the wallet; take the function from the events instead.
  const call = direct ? decodeCall(tx.data) : {};

  if (!receipt) {
    await BlockchainTransaction.updateOne(
      { txHash },
      {
        $setOnInsert: { status: "PENDING", kind: call.fn, from: lower(tx.from), to: contractAddr },
        $set: { reportedAt: new Date(), electionId: call.electionId, sessionId: call.sessionId },
      },
      { upsert: true }
    );
    return { status: "PENDING", confirmations: 0, required: config.minConfirmations, function: call.fn };
  }

  if (receipt.status === 0) {
    await BlockchainTransaction.updateOne(
      { txHash },
      {
        $set: {
          status: "FAILED",
          kind: call.fn,
          from: lower(receipt.from),
          to: contractAddr,
          blockNumber: receipt.blockNumber,
          gasUsed: receipt.gasUsed.toString(),
          electionId: call.electionId,
          sessionId: call.sessionId,
          reportedAt: new Date(),
        },
      },
      { upsert: true }
    );
    return { status: "FAILED", blockNumber: receipt.blockNumber, function: call.fn };
  }

  const confirmations = await receipt.confirmations();
  if (confirmations < config.minConfirmations) {
    await BlockchainTransaction.updateOne(
      { txHash },
      { $setOnInsert: { status: "PENDING", kind: call.fn, from: lower(receipt.from), to: contractAddr }, $set: { reportedAt: new Date() } },
      { upsert: true }
    );
    return { status: "PENDING", confirmations, required: config.minConfirmations, blockNumber: receipt.blockNumber, function: call.fn };
  }

  const result = await processLogs(receipt.logs);
  if (!direct) {
    const first = result.processed[0];
    if (first) Object.assign(call, { fn: first.name, electionId: first.args?.electionId != null ? Number(first.args.electionId) : undefined });
  }
  await BlockchainTransaction.updateOne(
    { txHash },
    {
      $set: {
        status: "CONFIRMED",
        from: lower(receipt.from),
        to: contractAddr,
        blockNumber: receipt.blockNumber,
        gasUsed: receipt.gasUsed.toString(),
        reportedAt: new Date(),
        ...(call.electionId ? { electionId: call.electionId } : {}),
      },
    },
    { upsert: true }
  );
  const votes = await Vote.find({ txHash }).lean();
  const block = await provider.getBlock(receipt.blockNumber);
  return {
    status: "CONFIRMED",
    confirmations,
    blockNumber: receipt.blockNumber,
    blockTimestamp: Number(block?.timestamp ?? 0),
    function: call.fn,
    events: result.processed.map((p) => ({ name: p.name, logIndex: p.logIndex, args: p.args })),
    votes,
  };
}
