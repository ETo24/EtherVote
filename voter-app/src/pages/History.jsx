import { Link } from "react-router-dom";
import { Alert, EmptyState, Loading, StatusBadge, TxLink } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { config } from "../lib/config.js";
import { readContract } from "../lib/contract.js";
import { fmtDate } from "../lib/format.js";
import { useAsync } from "../lib/hooks.js";
import { useWallet } from "../lib/wallet.jsx";

async function loadHistory(account) {
  const [history, list] = await Promise.all([api(`/voters/${account}/history`), api("/elections")]);
  const c = readContract();
  // Cross-check every election directly on-chain, so a vote is shown even if the database missed it.
  const onChain = await Promise.all(
    list.elections.map(async (e) => ({ electionId: e.electionId, title: e.title, voted: await c.hasVoted(e.electionId, account).catch(() => null) }))
  );
  return { history, onChain };
}

export default function History() {
  const w = useWallet();
  const { data, error, loading, reload } = useAsync(() => (w.account ? loadHistory(w.account) : null), [w.account]);

  if (!w.account) {
    return (
      <div className="mx-auto max-w-xl text-center">
        <h1 className="text-2xl font-bold">My votes</h1>
        <p className="mt-2 text-slate-600">Connect MetaMask to see the votes cast by your wallet.</p>
        <button className="btn-primary mt-5" onClick={w.connect}>
          Connect MetaMask
        </button>
      </div>
    );
  }
  if (loading && !data) return <Loading label="Loading your voting history…" />;
  if (error) return <Alert kind="error" title="Could not load history">{error.message}</Alert>;

  const votes = data?.history.votes || [];
  const recorded = new Set(votes.map((v) => v.electionId));
  const unrecorded = (data?.onChain || []).filter((o) => o.voted && !recorded.has(o.electionId));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">My votes</h1>
          <p className="font-mono text-xs text-slate-500">{w.account}</p>
        </div>
        <button className="btn-secondary" onClick={reload}>
          Refresh
        </button>
      </div>
      <Alert kind="info">
        Votes are public blockchain transactions on {config.chainName}. Anyone can look up a wallet address on a block explorer and see which
        candidate it voted for. EtherVote does not provide a secret ballot.
      </Alert>
      {votes.length === 0 && unrecorded.length === 0 ? (
        <EmptyState title="This wallet has not voted in any EtherVote election yet." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Election</th>
                <th className="px-4 py-3">Candidate</th>
                <th className="px-4 py-3">Voted at</th>
                <th className="px-4 py-3">Transaction</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">On-chain check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {votes.map((v) => {
                const chain = data.onChain.find((o) => o.electionId === v.electionId);
                return (
                  <tr key={v.txHash}>
                    <td className="px-4 py-3">
                      <Link className="font-medium text-brand-700 hover:underline" to={`/elections/${v.electionId}`}>
                        {v.electionTitle}
                      </Link>
                      <div className="text-xs text-slate-400">#{v.electionId} · session #{v.sessionId}</div>
                    </td>
                    <td className="px-4 py-3">{v.candidateName || `#${v.candidateId}`}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{fmtDate(v.votedAt)}</td>
                    <td className="px-4 py-3">
                      <TxLink hash={v.txHash} />
                      <div className="text-xs text-slate-400">block {v.blockNumber}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={v.status} />
                    </td>
                    <td className="px-4 py-3 text-xs">{chain?.voted === true ? "✓ hasVoted = true" : chain?.voted === false ? "✕ not found on-chain" : "—"}</td>
                  </tr>
                );
              })}
              {unrecorded.map((o) => (
                <tr key={o.electionId}>
                  <td className="px-4 py-3">
                    <Link className="font-medium text-brand-700 hover:underline" to={`/elections/${o.electionId}`}>
                      {o.title}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-slate-400" colSpan={3}>
                    Vote found on-chain; EtherVote has not recorded it yet (it syncs automatically).
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status="CONFIRMED" />
                  </td>
                  <td className="px-4 py-3 text-xs">✓ hasVoted = true</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data?.history.otherTransactions?.length > 0 && (
        <div className="card p-5">
          <h2 className="font-semibold">Other transactions from this wallet</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {data.history.otherTransactions.map((t) => (
              <li key={t.txHash} className="flex flex-wrap items-center gap-3">
                <StatusBadge status={t.status} /> <TxLink hash={t.txHash} /> <span className="text-slate-500">{t.kind}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
