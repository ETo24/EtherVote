import { Link } from "react-router-dom";
import { Alert, Countdown, EmptyState, Loading, StatusBadge } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { fmtDate } from "../lib/format.js";
import { useAsync, useNow } from "../lib/hooks.js";

export default function SessionsPage() {
  const now = useNow(1000);
  const { data, error, loading, reload } = useAsync(() => api("/admin/sessions"), []);
  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-bold">Voting sessions</h1>
          <p className="text-sm text-slate-500">All sessions across all elections. Create sessions from an election's Sessions tab.</p>
        </div>
        <button className="btn-secondary" onClick={reload}>Refresh</button>
      </div>
      {loading && !data ? <Loading /> : error ? <Alert kind="error">{error.message}</Alert> : data.sessions.length === 0 ? <EmptyState title="No sessions yet." /> : (
        <div className="card overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Session</th><th className="px-4 py-3">Election</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Window</th><th className="px-4 py-3">Timing</th><th className="px-4 py-3 text-right">Votes</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.sessions.map((s) => {
                const st = new Date(s.startTime).getTime();
                const en = new Date(s.endTime).getTime();
                return (
                  <tr key={s.sessionId}>
                    <td className="px-4 py-3"><Link className="font-medium text-brand-700 hover:underline" to={`/sessions/${s.sessionId}`}>{s.title}</Link><div className="text-xs text-slate-400">#{s.sessionId}</div></td>
                    <td className="px-4 py-3"><Link className="text-brand-700 hover:underline" to={`/elections/${s.electionId}?tab=sessions`}>#{s.electionId}</Link></td>
                    <td className="px-4 py-3"><StatusBadge status={s.status} /></td>
                    <td className="px-4 py-3 text-xs">{fmtDate(s.startTime)}<br />{fmtDate(s.endTime)}</td>
                    <td className="px-4 py-3 text-xs">{now < st ? <Countdown to={s.startTime} now={now} prefix="Opens in" /> : now < en ? <Countdown to={s.endTime} now={now} prefix="Closes in" /> : "Ended"}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{s.votes}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
