import { config, isTestnet } from "../lib/config.js";

export default function About() {
  return (
    <article className="prose-sm mx-auto max-w-3xl space-y-6 text-slate-700">
      <h1 className="text-2xl font-bold text-slate-900">How EtherVote works</h1>
      <section className="card space-y-2 p-5">
        <h2 className="font-semibold text-slate-900">1. Your wallet is your voter identity</h2>
        <p>
          You connect with MetaMask. EtherVote never asks for a password, seed phrase or private key and never holds a wallet for you. Every vote
          is a transaction you approve in MetaMask on {config.chainName}.
        </p>
      </section>
      <section className="card space-y-2 p-5">
        <h2 className="font-semibold text-slate-900">2. The smart contract enforces the rules</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>One vote per wallet per election, no matter how many voting sessions the election has.</li>
          <li>Votes are accepted only while the election and the chosen session are both open, and only inside their time windows.</li>
          <li>For registered-wallet elections, only wallets the administrator registered on-chain can vote.</li>
          <li>Results are counted by the contract itself; nobody can edit vote totals.</li>
        </ul>
      </section>
      <section className="card space-y-2 p-5">
        <h2 className="font-semibold text-slate-900">3. Off-chain records are protected by SHA-256 commitments</h2>
        <p>
          After the blockchain confirms your vote, EtherVote stores a copy of the vote record in its database. Administrators periodically compute
          a SHA-256 fingerprint of those records and anchor it on the blockchain. If anyone later changes a stored record, recomputing the
          fingerprint no longer matches the on-chain value and the system reports <strong>TAMPERING_DETECTED</strong>.
        </p>
      </section>
      <section className="card space-y-2 border-amber-200 bg-amber-50 p-5">
        <h2 className="font-semibold text-amber-900">Privacy: votes are public</h2>
        <p className="text-amber-900">
          EtherVote uses a public blockchain. Your wallet address and the candidate you choose are visible to anyone who inspects the transaction.
          This system does <strong>not</strong> provide a secret or anonymous ballot. Use a wallet you are comfortable having linked to your vote.
        </p>
      </section>
      {isTestnet && (
        <section className="card space-y-2 p-5">
          <h2 className="font-semibold text-slate-900">Test network</h2>
          <p>
            This deployment runs on {config.chainName}, a public test network. You need a small amount of free test {config.nativeSymbol} from a
            faucet to pay transaction fees. Test-network elections are for demonstrations and are not production-grade elections.
          </p>
        </section>
      )}
    </article>
  );
}
