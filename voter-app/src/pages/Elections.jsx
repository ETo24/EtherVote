import { useState } from "react";
import ElectionCard from "../components/ElectionCard.jsx";
import { Alert, EmptyState, Loading } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { votingPhase } from "../lib/format.js";
import { useAsync, useNow } from "../lib/hooks.js";

const FILTERS = [
  ["all", "All", () => true],
  ["upcoming", "Upcoming", (p) => p === "UPCOMING"],
  ["active", "Active", (p) => ["ACTIVE", "OPEN_NO_SESSION", "PAUSED"].includes(p)],
  ["closed", "Closed", (p) => p === "CLOSED" || p === "ENDED"],
  ["finalized", "Finalized", (p) => p === "FINALIZED"],
];

export default function Elections() {
  const now = useNow(1000);
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const { data, error, loading, reload } = useAsync(() => api("/elections"), []);
  const fn = FILTERS.find((f) => f[0] === filter)[2];
  const items = (data?.elections || []).filter((e) => fn(votingPhase(e, e.sessions, now)) && (!q || `${e.title} ${e.description} ${e.category} ${e.electionId}`.toLowerCase().includes(q.toLowerCase())));

  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Elections</h1>
          <p className="text-sm text-slate-600">Status comes from the smart contract; descriptions come from the EtherVote database.</p>
        </div>
        <input className="input sm:max-w-xs" placeholder="Search elections…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search elections" />
      </div>
      <div className="mt-5 flex flex-wrap gap-2" role="tablist">
        {FILTERS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`rounded-full px-4 py-1.5 text-sm font-medium ${filter === k ? "bg-brand-700 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}>
            {label}
          </button>
        ))}
        <button className="ml-auto text-sm text-brand-700 hover:underline" onClick={reload}>
          Refresh
        </button>
      </div>
      <div className="mt-6">
        {loading && !data ? (
          <Loading />
        ) : error ? (
          <Alert kind="error" title="Could not load elections">
            {error.message}
          </Alert>
        ) : items.length ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((e) => (
              <ElectionCard key={e.electionId} e={e} now={now} />
            ))}
          </div>
        ) : (
          <EmptyState title="No elections match this filter." />
        )}
      </div>
    </div>
  );
}
