import { Alert, Loading, StatusBadge } from "../ui.jsx";
import { HBarChart } from "../charts.jsx";
import { api } from "../../lib/api.js";
import { fmtDate } from "../../lib/format.js";
import { useAsync } from "../../lib/hooks.js";

export default function Results({ election: e }) {
  const { data, error, loading, reload } = useAsync(() => api(`/elections/${e.electionId}/results`), [e.electionId]);
  if (loading && !data) return <Loading label="Reading results from the contract…" />;
  if (error) return <Alert kind="error">{error.message}</Alert>;
  const rows = [...data.candidates].sort((a, b) => b.votes - a.votes);
  function download() {
    const blob = new Blob([JSON.stringify({ election: { id: e.electionId, title: e.title }, ...data }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ethervote-election-${e.electionId}-results.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoke later: revoking right after click() can cancel the download in Firefox and Safari.
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={data.resultType === "FINAL" ? "FINALIZED" : "PENDING"} />
        <span className="text-sm text-slate-600">{data.resultType === "FINAL" ? "Final results" : "Preliminary results (election not finalized)"} · read {fmtDate(data.readAt)}</span>
        <button className="btn-secondary btn-sm ml-auto" onClick={reload}>Refresh</button>
        <button className="btn-secondary btn-sm" onClick={download}>Download summary (JSON)</button>
      </div>
      {!data.offChainInSync && <Alert kind="warning">Off-chain records ({data.offChainRecordTotal}) do not match the on-chain counts ({data.totalVotes} votes). Run a sync, then an integrity verification if they still differ; the on-chain count is authoritative.</Alert>}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-4 font-semibold">Votes by candidate</h2>
          <HBarChart data={rows.map((c) => ({ label: c.name, value: c.votes }))} valueLabel="votes" />
        </section>
        <section className="card overflow-x-auto p-5">
          <table className="min-w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-2">Candidate</th><th className="text-right">Votes</th><th className="text-right">%</th><th className="text-right">Off-chain records</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((c) => (
                <tr key={c.candidateId}><td className="py-2">{c.name} <span className="text-xs text-slate-400">#{c.candidateId}{!c.active && " · removed"}</span></td><td className="text-right tabular-nums">{c.votes}</td><td className="text-right tabular-nums">{c.percentage}%</td><td className="text-right tabular-nums text-slate-500">{c.offChainRecords}</td></tr>
              ))}
              <tr className="font-semibold"><td className="py-2">Total confirmed participation</td><td className="text-right">{data.totalVotes}</td><td /><td className="text-right text-slate-500">{data.offChainRecordTotal}</td></tr>
            </tbody>
          </table>
          <p className="mt-3 text-xs text-slate-500">{data.source}. Administrators cannot edit vote totals.</p>
        </section>
      </div>
    </div>
  );
}
