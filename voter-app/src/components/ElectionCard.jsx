import { Link } from "react-router-dom";
import { fmtDate, MODE_LABEL, votingPhase } from "../lib/format.js";
import { StatusBadge } from "./ui.jsx";

export default function ElectionCard({ e, now }) {
  const phase = votingPhase(e, e.sessions, now);
  const canVote = phase === "ACTIVE";
  return (
    <Link to={`/elections/${e.electionId}`} className="card group flex flex-col overflow-hidden transition hover:border-brand-600 hover:shadow-md">
      {e.imageUrl ? (
        <img src={e.imageUrl} alt="" className="h-36 w-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <div className="flex h-24 items-center bg-gradient-to-r from-brand-800 to-brand-600 px-5 text-sm font-medium text-white/90">{e.category || "Election"}</div>
      )}
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-semibold text-slate-900 group-hover:text-brand-800">{e.title}</h3>
          <StatusBadge status={phase === "DRAFT" ? e.status : phase} />
        </div>
        <p className="line-clamp-2 text-sm text-slate-600">{e.description}</p>
        <dl className="mt-auto grid grid-cols-2 gap-x-4 gap-y-2 text-xs text-slate-600">
          <div>
            <dt className="text-slate-400">Election ID</dt>
            <dd className="font-medium text-slate-800">#{e.electionId}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Candidates</dt>
            <dd className="font-medium text-slate-800">{e.activeCandidateCount}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Starts</dt>
            <dd>{fmtDate(e.startTime)}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Ends</dt>
            <dd>{fmtDate(e.endTime)}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-slate-400">Eligibility</dt>
            <dd>{MODE_LABEL[e.eligibilityMode]}</dd>
          </div>
        </dl>
        <div className={`rounded-md px-3 py-2 text-center text-sm font-medium ${canVote ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600"}`}>
          {canVote ? "Voting open: vote now" : phase === "UPCOMING" ? "Not open yet" : phase === "OPEN_NO_SESSION" ? "Waiting for a voting session" : phase === "PAUSED" ? "Voting paused" : "View details and results"}
        </div>
      </div>
    </Link>
  );
}
