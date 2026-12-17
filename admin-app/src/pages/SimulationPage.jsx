import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import VerificationResult from "../components/VerificationResult.jsx";
import { Alert, EmptyState, Loading, Spinner, StatusBadge } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { VOTE_RECORD_FIELDS } from "../lib/canonical.js";
import { fmtDate } from "../lib/format.js";
import { useAsync } from "../lib/hooks.js";

function Banner() {
  return (
    <Alert kind="warning" title="Controlled tampering simulation">
      Changes here are applied only to an <strong>isolated copy</strong> of the committed records (the <code>tampersimulations</code> collection). Production
      vote records are never modified. Verification still uses the <strong>real on-chain SHA-256 commitment</strong>, so a mismatch is a genuine hash
      mismatch. This is a demonstration, not an actual attack.
    </Alert>
  );
}

function Launcher() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [electionId, setElectionId] = useState(params.get("electionId") || "");
  const [version, setVersion] = useState("");
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const elections = useAsync(() => api("/elections?includeDrafts=true"), []);
  const commitments = useAsync(() => (electionId ? api(`/elections/${electionId}/commitments`) : null), [electionId]);
  const sims = useAsync(() => api("/admin/simulations"), []);

  async function create() {
    setErr(null);
    setBusy(true);
    try {
      const s = await api("/admin/simulations", { method: "POST", body: { electionId: Number(electionId), ...(version ? { version: Number(version) } : {}) } });
      nav(`/simulation/${s._id}`);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Tampering simulation</h1>
      <Banner />
      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Start a new simulation</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="el">Election</label>
            <select id="el" className="input" value={electionId} onChange={(e) => { setElectionId(e.target.value); setVersion(""); }}>
              <option value="">Select…</option>
              {elections.data?.elections.filter((e) => e.commitmentCount > 0).map((e) => <option key={e.electionId} value={e.electionId}>#{e.electionId} {e.title}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="ver">Commitment</label>
            <select id="ver" className="input" value={version} onChange={(e) => setVersion(e.target.value)} disabled={!commitments.data}>
              <option value="">Latest</option>
              {commitments.data?.commitments.map((c) => <option key={c.version} value={c.version}>v{c.version} · {c.recordCount} records · {c.sessionId ? `session #${c.sessionId}` : "all"}</option>)}
            </select>
          </div>
          <div className="flex items-end">
            <button className="btn-primary w-full" onClick={create} disabled={!electionId || busy}>{busy ? <Spinner /> : "Create isolated copy"}</button>
          </div>
        </div>
        <p className="text-xs text-slate-500">Only elections with at least one anchored commitment are listed. Anchor one from the election's Integrity tab.</p>
        {err && <Alert kind="error">{err}</Alert>}
      </section>
      <section className="card p-5">
        <h2 className="mb-3 font-semibold">Previous simulations</h2>
        {sims.loading && !sims.data ? <Loading /> : sims.data?.simulations.length ? (
          <ul className="divide-y divide-slate-100 text-sm">
            {sims.data.simulations.map((s) => (
              <li key={s._id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link to={`/simulation/${s._id}`} className="text-brand-700 hover:underline">{s.title}</Link>
                <span className="flex items-center gap-2 text-xs text-slate-500">{s.modifications.length} change(s) · {fmtDate(s.createdAt)} {s.lastStatus && <StatusBadge status={s.lastStatus} />}</span>
              </li>
            ))}
          </ul>
        ) : <EmptyState title="No simulations yet." />}
      </section>
    </div>
  );
}

function Workbench({ id }) {
  const { data: sim, error, loading, reload } = useAsync(() => api(`/admin/simulations/${id}`), [id]);
  const [form, setForm] = useState({ recordIndex: 0, field: "candidateId", value: "" });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [current, setCurrent] = useState(null);
  useEffect(() => setCurrent(sim), [sim]);

  async function call(path, body) {
    setErr(null);
    setBusy(true);
    try {
      const r = await api(`/admin/simulations/${id}/${path}`, { method: "POST", body });
      if (path === "verify") {
        setResult(r.verification);
        setCurrent(r.simulation);
      } else {
        setCurrent(r);
        setResult(null);
      }
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading && !sim) return <Loading />;
  if (error) return <Alert kind="error">{error.message}</Alert>;
  const s = current || sim;
  const original = s.originalRecords;
  const working = s.workingRecords;
  const changed = (i, f) => original[i] && working[i] && String(original[i][f]) !== String(working[i][f]);

  return (
    <div className="space-y-5">
      <Link to="/simulation" className="text-sm text-brand-700 hover:underline">← Simulations</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-bold">{s.title}</h1>
        <span className="rounded bg-purple-100 px-2 py-0.5 text-xs font-semibold text-purple-800">SIMULATION</span>
        <button className="ml-auto text-sm text-brand-700 hover:underline" onClick={reload}>Reload</button>
      </div>
      <Banner />
      <div className="card grid gap-3 p-4 text-sm sm:grid-cols-4">
        <div><div className="text-xs text-slate-500">Election</div>#{s.electionId}</div>
        <div><div className="text-xs text-slate-500">Commitment</div>v{s.commitmentVersion} · {s.sessionId ? `session #${s.sessionId}` : "all sessions"}</div>
        <div><div className="text-xs text-slate-500">Records</div>{working.length} (original {original.length})</div>
        <div className="sm:col-span-4"><div className="text-xs text-slate-500">Original on-chain SHA-256 commitment</div><span className="mono">{s.commitmentHash}</span></div>
      </div>

      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">1 · Simulate an unauthorized modification</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label className="label" htmlFor="ri">Record #</label>
            <select id="ri" className="input" value={form.recordIndex} onChange={(e) => setForm({ ...form, recordIndex: Number(e.target.value) })}>
              {working.map((r, i) => <option key={i} value={i}>{i} · {String(r.voter).slice(0, 10)}…</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="fld">Field</label>
            <select id="fld" className="input" value={form.field} onChange={(e) => setForm({ ...form, field: e.target.value })}>
              {VOTE_RECORD_FIELDS.map((f) => <option key={f}>{f}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="val">New value</label>
            <input id="val" className="input" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder={working[form.recordIndex] ? String(working[form.recordIndex][form.field]) : ""} />
          </div>
          <div className="flex items-end">
            <button className="btn-danger w-full" disabled={busy || !working.length} onClick={() => call("tamper", { action: "MODIFY_FIELD", recordIndex: form.recordIndex, field: form.field, value: form.value })}>Modify field</button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary btn-sm" disabled={busy || !working.length} onClick={() => call("tamper", { action: "DELETE_RECORD", recordIndex: form.recordIndex })}>Delete selected record</button>
          <button className="btn-secondary btn-sm" disabled={busy} onClick={() => call("tamper", { action: "INSERT_RECORD" })}>Insert a fabricated record</button>
          <button className="btn-secondary btn-sm" disabled={busy} onClick={() => call("reset")}>Reset to original (unchanged)</button>
        </div>
      </section>

      <section className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">2 · Re-run SHA-256 verification against the blockchain</h2>
          <button className="btn-primary" disabled={busy} onClick={() => call("verify")}>{busy ? <Spinner /> : "Verify now"}</button>
        </div>
        {err && <Alert kind="error">{err}</Alert>}
        {result ? <VerificationResult log={result} simulation /> : <p className="text-sm text-slate-500">Run a verification to compare the recalculated digest with the on-chain commitment.</p>}
      </section>

      <section className="card p-5">
        <h2 className="mb-3 font-semibold">Records: original vs. current copy</h2>
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead className="text-left uppercase text-slate-500"><tr><th className="py-2 pr-3">#</th>{VOTE_RECORD_FIELDS.map((f) => <th key={f} className="pr-3">{f}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {working.map((r, i) => (
                <tr key={i}>
                  <td className="py-1.5 pr-3">{i}</td>
                  {VOTE_RECORD_FIELDS.map((f) => (
                    <td key={f} className={`pr-3 break-all ${changed(i, f) ? "bg-red-50 font-semibold text-red-700" : ""}`} title={changed(i, f) ? `original: ${original[i][f]}` : ""}>
                      {String(r[f]).length > 14 ? `${String(r[f]).slice(0, 10)}…` : String(r[f])}
                      {changed(i, f) && <div className="font-normal text-slate-400 line-through">{String(original[i][f]).slice(0, 12)}</div>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-3 font-semibold">Modification log</h2>
        {s.modifications.length === 0 ? <p className="text-sm text-slate-500">No modifications. The copy is identical to the committed records.</p> : (
          <ul className="space-y-1 text-xs">
            {s.modifications.map((m, i) => (
              <li key={i} className="font-mono">{fmtDate(m.at)} · {m.action}{m.field ? ` · record ${m.recordIndex}.${m.field}: "${m.before}" → "${m.after}"` : m.recordIndex !== undefined && m.action !== "RESET" ? ` · record ${m.recordIndex}` : ""}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function SimulationPage() {
  const { id } = useParams();
  return id ? <Workbench id={id} /> : <Launcher />;
}
