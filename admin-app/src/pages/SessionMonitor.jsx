import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { SessionControls } from "../components/election/Sessions.jsx";
import { Alert, AddressLink, Countdown, Loading, Stat, StatusBadge, TxLink } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { fmtDate } from "../lib/format.js";
import { useAsync, useNow } from "../lib/hooks.js";

export default function SessionMonitor() {
  const { id } = useParams();
  const now = useNow(1000);
  const { data, error, loading, reload } = useAsync(() => api(`/sessions/${id}`), [id]);
  useEffect(() => {
    const t = setInterval(reload, 20000);
    return () => clearInterval(t);
  }, [reload]);
  if (loading && !data) return <Loading />;
  if (error) return <Alert kind="error">{error.message}</Alert>;
  const s = data.session;
  const st = new Date(s.startTime).getTime();
  const en = new Date(s.endTime).getTime();
  return (
    <div className="space-y-5">
      <Link to={`/elections/${s.electionId}?tab=sessions`} className="text-sm text-brand-700 hover:underline">← Election #{s.electionId}</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{s.title}</h1>
        <StatusBadge status={s.status} />
        <span className="font-mono text-sm text-slate-500">session #{s.sessionId}</span>
        <span className="ml-auto text-xs text-slate-500">Auto-refreshes every 20 s</span>
      </div>
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
        <div>
          {fmtDate(s.startTime)} → {fmtDate(s.endTime)}
          <div className="text-xs text-slate-500">{now < st ? <Countdown to={s.startTime} now={now} prefix="Opens in" /> : now < en ? <Countdown to={s.endTime} now={now} prefix="Closes in" /> : "Session window has ended"}</div>
        </div>
        <SessionControls session={s} onDone={reload} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Confirmed votes (on-chain)" value={data.stats.confirmedVotes} hint={`${data.stats.offChainRecords} off-chain records`} />
        <Stat label="Unique wallets" value={data.stats.uniqueWallets} />
        <Stat label="Failed transactions" value={data.stats.failedTransactions} />
        <div className="card p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">Integrity</div>
          <div className="mt-2">{data.integrity ? <><StatusBadge status={data.integrity.status} /><div className="mt-1 text-xs text-slate-500">v{data.integrity.commitmentVersion} · {fmtDate(data.integrity.verifiedAt)}</div></> : <span className="text-sm text-slate-500">Not verified yet</span>}</div>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-3 font-semibold">Recent confirmed votes</h2>
          {data.recentVotes.length === 0 ? <p className="text-sm text-slate-500">No votes yet.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {data.recentVotes.map((v) => (
                <li key={v.txHash} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <AddressLink address={v.voter} /> <span className="text-xs text-slate-500">candidate #{v.candidateId} · block {v.blockNumber}</span> <TxLink hash={v.txHash} />
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card p-5">
          <h2 className="mb-3 font-semibold">Failed transactions</h2>
          {data.failedTransactions.length === 0 ? <p className="text-sm text-slate-500">None reported.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">
              {data.failedTransactions.map((t) => (
                <li key={t.txHash} className="flex flex-wrap items-center justify-between gap-2 py-2"><AddressLink address={t.from} /> <span className="text-xs text-slate-500">{t.kind}</span> <TxLink hash={t.txHash} /></li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
