import { useState } from "react";
import { Alert, AddressLink, EmptyState, Loading, TxLink } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { fmtDate } from "../lib/format.js";
import { useAsync } from "../lib/hooks.js";

export default function ActivityPage() {
  const [source, setSource] = useState("");
  const { data, error, loading, reload } = useAsync(() => api(`/admin/activity?limit=300${source ? `&source=${source}` : ""}`), [source]);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Administrative activity log</h1>
      <p className="text-sm text-slate-500">CHAIN entries come from contract events (who did what on-chain). API entries are backend actions such as sign-ins, drafts, verifications and simulations.</p>
      <div className="flex gap-2">
        {["", "CHAIN", "API"].map((s) => <button key={s} onClick={() => setSource(s)} className={`rounded-full px-3 py-1 text-xs font-medium ${source === s ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}>{s || "All"}</button>)}
        <button className="ml-auto text-sm text-brand-700 hover:underline" onClick={reload}>Refresh</button>
      </div>
      {loading && !data ? <Loading /> : error ? <Alert kind="error">{error.message}</Alert> : data.activity.length === 0 ? <EmptyState title="No activity yet." /> : (
        <div className="card overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-3 py-3">Time</th><th className="px-3 py-3">Action</th><th className="px-3 py-3">Source</th><th className="px-3 py-3">Actor</th><th className="px-3 py-3">Election</th><th className="px-3 py-3">Tx</th><th className="px-3 py-3">Details</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.activity.map((a) => (
                <tr key={a._id}>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{fmtDate(a.createdAt)}</td>
                  <td className="px-3 py-2 font-medium">{a.action}</td>
                  <td className="px-3 py-2 text-xs">{a.source}</td>
                  <td className="px-3 py-2"><AddressLink address={a.actor} /></td>
                  <td className="px-3 py-2">{a.electionId ? `#${a.electionId}` : "—"}</td>
                  <td className="px-3 py-2"><TxLink hash={a.txHash} /></td>
                  <td className="mono max-w-xs px-3 py-2 text-slate-500">{a.details ? JSON.stringify(a.details) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
