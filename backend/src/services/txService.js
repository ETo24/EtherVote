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

export async function confirmTransaction(txHashRaw) {
  const txHash = lower(txHashRaw);
  if (!/^0x[0-9a-f]{64}$/.test(txHash || "")) throw badRequest("Invalid transaction hash");
  const { provider } = chain();
  const contractAddr = config.contractAddress.toLowerCase();

  const tx = await provider.getTransaction(txHash);
  if (!tx) throw notFound("Transaction not found on the configured network");
  if (lower(tx.to) !== contractAddr) throw badRequest("Transaction was not sent to the EtherVote contract");
  if (tx.chainId !== undefined && Number(tx.chainId) !== config.chainId) throw badRequest("Transaction is on a different chain");
  const call = decodeCall(tx.data);

  const receipt = await provider.getTransactionReceipt(txHash);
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
