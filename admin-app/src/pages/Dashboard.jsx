import { Link } from "react-router-dom";
import { DailyTxChart, HBarChart } from "../components/charts.jsx";
import { Alert, Loading, Stat, StatusBadge, TxLink } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { fmtDate, shortAddr } from "../lib/format.js";
import { useAsync } from "../lib/hooks.js";
import { useState } from "react";

const ORDER = ["DRAFT", "SCHEDULED", "OPEN", "PAUSED", "CLOSED", "FINALIZED"];

export default function Dashboard() {
  const { data, error, loading, reload } = useAsync(() => api("/admin/dashboard"), []);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState(null);

  async function sync() {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const r = await api("/admin/sync", { method: "POST" });
      setSyncMsg(r.busy ? "A sync is already running." : `Synced to block ${r.lastBlock}${r.caughtUp ? " (up to date)" : " (more blocks remain; run again)"}; ${r.processedEvents} event(s) processed.`);
      reload();
    } catch (err) {
      setSyncMsg(err.message);
    } finally {
      setSyncing(false);
    }
  }

  if (loading && !data) return <Loading label="Loading dashboard…" />;
  if (error) return <Alert kind="error" title="Could not load the dashboard">{error.message}</Alert>;
  const s = data.elections.byStatus;
  const tx = data.transactions.byStatus;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <p className="text-sm text-slate-500">
            All figures come from MongoDB records synchronized from the blockchain. Last chain sync: {fmtDate(data.sync?.lastSyncAt)} (block {data.sync?.lastBlock}).
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={sync} disabled={syncing}>
            {syncing ? "Syncing…" : "Sync from blockchain"}
          </button>
          <Link to="/elections/new" className="btn-primary">
            New election
          </Link>
        </div>
      </div>
      {syncMsg && <Alert kind="info">{syncMsg}</Alert>}
      {data.sync?.lastError && <Alert kind="warning" title="Last sync error">{data.sync.lastError}</Alert>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Total elections" value={data.elections.total} />
        <Stat label="Active (open)" value={s.OPEN} hint={`${s.PAUSED} paused`} />
        <Stat label="Confirmed votes" value={data.votes.onChainTotal} hint={`${data.votes.offChainConfirmedRecords} off-chain records`} />
        <Stat label="Transactions" value={(tx.CONFIRMED || 0) + (tx.FAILED || 0) + (tx.PENDING || 0)} hint={`${tx.FAILED || 0} failed · ${tx.PENDING || 0} pending`} />
      </div>
      {data.votes.onChainTotal !== data.votes.offChainConfirmedRecords && (
        <Alert kind="warning">
          On-chain vote total ({data.votes.onChainTotal}) differs from stored records ({data.votes.offChainConfirmedRecords}). Run a sync, then an integrity verification.
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-4 font-semibold">Elections by status</h2>
          <HBarChart data={ORDER.map((k) => ({ label: k, value: s[k] }))} valueLabel="elections" />
        </section>
        <section className="card p-5">
          <h2 className="mb-4 font-semibold">Blockchain transactions, last 14 days</h2>
          <DailyTxChart rows={data.transactions.last14Days} />
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Integrity verification status</h2>
            <Link to="/integrity" className="text-sm text-brand-700 hover:underline">
              Open monitor
            </Link>
          </div>
          {data.integrity.length === 0 ? (
            <p className="text-sm text-slate-500">No verification has been run yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {data.integrity.map((v) => (
                <li key={v.electionId} className="flex items-center justify-between py-2">
                  <Link to={`/elections/${v.electionId}?tab=integrity`} className="text-brand-700 hover:underline">
                    Election #{v.electionId}
                  </Link>
                  <span className="flex items-center gap-2 text-xs text-slate-500">
                    v{v.commitmentVersion ?? "—"} · {fmtDate(v.verifiedAt)} <StatusBadge status={v.status} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Recent administrative activity</h2>
            <Link to="/activity" className="text-sm text-brand-700 hover:underline">
              View all
            </Link>
          </div>
          <ul className="divide-y divide-slate-100 text-sm">
            {data.recentActivity.map((a, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-medium">{a.action}</span>
                  {a.electionId ? <span className="text-slate-500"> · election #{a.electionId}</span> : null}
                  <span className="ml-2 rounded bg-slate-100 px-1.5 text-[10px] text-slate-600">{a.source}</span>
                </span>
                <span className="flex items-center gap-2 text-xs text-slate-500">
                  {a.txHash && <TxLink hash={a.txHash} />} {shortAddr(a.actor)} · {fmtDate(a.createdAt)}
                </span>
              </li>
            ))}
            {data.recentActivity.length === 0 && <li className="py-2 text-slate-500">No activity yet.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
