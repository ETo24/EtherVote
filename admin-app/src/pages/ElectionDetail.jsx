import { Link, useParams, useSearchParams } from "react-router-dom";
import { Alert, Loading, StatusBadge } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { useAsync } from "../lib/hooks.js";
import Overview from "../components/election/Overview.jsx";
import Candidates from "../components/election/Candidates.jsx";
import Voters from "../components/election/Voters.jsx";
import Sessions from "../components/election/Sessions.jsx";
import Results from "../components/election/Results.jsx";
import Integrity from "../components/election/Integrity.jsx";

const TABS = [
  ["overview", "Overview & lifecycle"],
  ["candidates", "Candidates"],
  ["voters", "Voter eligibility"],
  ["sessions", "Voting sessions"],
  ["results", "Results"],
  ["integrity", "Integrity"],
];

export default function ElectionDetail() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "overview";
  const { data, error, loading, reload } = useAsync(() => api(`/elections/${id}`), [id]);
  if (loading && !data) return <Loading label="Loading election…" />;
  if (error) return <Alert kind="error" title="Could not load election">{error.message}</Alert>;
  const props = { election: data.election, candidates: data.candidates, sessions: data.sessions, reload };
  return (
    <div className="space-y-5">
      <Link to="/elections" className="text-sm text-brand-700 hover:underline">
        ← Elections
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{data.election.title}</h1>
        <StatusBadge status={data.election.status} />
        <span className="font-mono text-sm text-slate-500">#{data.election.electionId}</span>
        <button className="ml-auto text-sm text-brand-700 hover:underline" onClick={reload}>
          Refresh
        </button>
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k })} className={`whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? "border-brand-700 text-brand-800" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === "overview" && <Overview {...props} />}
      {tab === "candidates" && <Candidates {...props} />}
      {tab === "voters" && <Voters {...props} />}
      {tab === "sessions" && <Sessions {...props} />}
      {tab === "results" && <Results {...props} />}
      {tab === "integrity" && <Integrity {...props} />}
    </div>
  );
}
