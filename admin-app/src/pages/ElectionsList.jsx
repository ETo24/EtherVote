import { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, EmptyState, Loading, StatusBadge } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { fmtDate, MODE_LABEL } from "../lib/format.js";
import { useAsync } from "../lib/hooks.js";

const STATUSES = ["ALL", "DRAFT", "SCHEDULED", "OPEN", "PAUSED", "CLOSED", "FINALIZED"];

export default function ElectionsList() {
  const [status, setStatus] = useState("ALL");
  const { data, error, loading, reload } = useAsync(() => api(`/elections?includeDrafts=true${status !== "ALL" ? `&status=${status}` : ""}`), [status]);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-bold">Elections</h1>
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={reload}>
            Refresh
          </button>
          <Link to="/elections/new" className="btn-primary">
            New election
          </Link>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={`rounded-full px-3 py-1 text-xs font-medium ${status === s ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>
            {s}
          </button>
        ))}
      </div>
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <Alert kind="error">{error.message}</Alert>
      ) : data.elections.length === 0 ? (
        <EmptyState title="No elections yet.">Create the first election to get started.</EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Title</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Window</th>
                <th className="px-4 py-3">Eligibility</th>
                <th className="px-4 py-3 text-right">Candidates</th>
                <th className="px-4 py-3 text-right">Sessions</th>
                <th className="px-4 py-3 text-right">Votes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.elections.map((e) => (
                <tr key={e.electionId} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono">#{e.electionId}</td>
                  <td className="px-4 py-3">
                    <Link to={`/elections/${e.electionId}`} className="font-medium text-brand-700 hover:underline">
                      {e.title}
                    </Link>
                    <div className="text-xs text-slate-500">{e.category}</div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={e.status} />
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {fmtDate(e.startTime, e.timezone)}
                    <br />
                    {fmtDate(e.endTime, e.timezone)}
                  </td>
                  <td className="px-4 py-3 text-xs">{MODE_LABEL[e.eligibilityMode]}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{e.activeCandidateCount}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{e.sessionCount}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{e.totalVotes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
