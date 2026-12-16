import { useState } from "react";
import { Alert, AddressLink, EmptyState, Loading, StatusBadge, TxLink } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { fmtDate } from "../lib/format.js";
import { useAsync } from "../lib/hooks.js";

export default function TransactionsPage() {
  const [status, setStatus] = useState("");
  const [electionId, setElectionId] = useState("");
  const qs = new URLSearchParams(Object.entries({ status, electionId }).filter(([, v]) => v)).toString();
  const { data, error, loading, reload } = useAsync(() => api(`/admin/transactions?${qs}`), [qs]);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Blockchain transactions</h1>
      <p className="text-sm text-slate-500">Transactions to the EtherVote contract that the backend verified from receipts or discovered through chain sync. A vote counts only when CONFIRMED.</p>
      <div className="card flex flex-wrap gap-3 p-4">
        <select className="input max-w-48" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Any status</option><option>CONFIRMED</option><option>PENDING</option><option>FAILED</option></select>
        <input className="input max-w-40" placeholder="Election ID" value={electionId} onChange={(e) => setElectionId(e.target.value.replace(/\D/g, ""))} aria-label="Election ID" />
        <button className="btn-secondary" onClick={reload}>Refresh</button>
      </div>
      {loading && !data ? <Loading /> : error ? <Alert kind="error">{error.message}</Alert> : data.transactions.length === 0 ? <EmptyState title="No transactions." /> : (
        <div className="card overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-3 py-3">Tx</th><th className="px-3 py-3">Type</th><th className="px-3 py-3">From</th><th className="px-3 py-3">Election</th><th className="px-3 py-3">Block</th><th className="px-3 py-3">Time</th><th className="px-3 py-3">Status</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.transactions.map((t) => (
                <tr key={t.txHash}>
                  <td className="px-3 py-2"><TxLink hash={t.txHash} /></td>
                  <td className="px-3 py-2 text-xs">{t.kind}</td>
                  <td className="px-3 py-2"><AddressLink address={t.from} /></td>
                  <td className="px-3 py-2">{t.electionId ? `#${t.electionId}` : "—"}</td>
                  <td className="px-3 py-2 tabular-nums">{t.blockNumber ?? "—"}</td>
                  <td className="px-3 py-2 text-xs">{t.blockTimestamp ? fmtDate(new Date(t.blockTimestamp * 1000)) : fmtDate(t.createdAt)}</td>
                  <td className="px-3 py-2"><StatusBadge status={t.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
