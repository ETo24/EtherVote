import { useState } from "react";
import { Link } from "react-router-dom";
import VerificationResult from "../VerificationResult.jsx";
import { Alert, EmptyState, Field, Loading, Modal, Spinner, TxLink } from "../ui.jsx";
import { api } from "../../lib/api.js";
import { sha256Hex } from "../../lib/canonical.js";
import { config } from "../../lib/config.js";
import { fmtDate, shortAddr } from "../../lib/format.js";
import { useAsync } from "../../lib/hooks.js";
import { useTx } from "../../lib/tx.jsx";

export default function Integrity({ election: e, sessions, reload: reloadElection }) {
  const tx = useTx();
  const commitments = useAsync(() => api(`/elections/${e.electionId}/commitments`), [e.electionId]);
  const [scope, setScope] = useState(0);
  const [prep, setPrep] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [result, setResult] = useState(null);

  async function prepare() {
    setErr(null);
    setBusy(true);
    try {
      const p = await api("/admin/integrity/prepare", { method: "POST", body: { electionId: e.electionId, sessionId: Number(scope) } });
      // Independent check in this browser: recompute SHA-256 over the canonical document and
      // confirm the document describes exactly what will be signed.
      const browserHash = sha256Hex(p.canonicalDocument);
      const doc = JSON.parse(p.canonicalDocument);
      const consistent =
        browserHash === p.sha256Hash &&
        doc.electionId === String(e.electionId) &&
        doc.sessionId === String(Number(scope)) &&
        doc.recordCount === String(p.recordCount) &&
        doc.upToBlock === String(p.upToBlock) &&
        doc.chainId === String(config.chainId) &&
        doc.contract === config.contractAddress.toLowerCase();
      setPrep({ ...p, browserHash, consistent });
    } catch (ex) {
      setErr(ex.details?.discrepancies ? `${ex.message} (${ex.details.discrepancies.length} discrepancy item(s); run a verification to see them)` : ex.message);
    } finally {
      setBusy(false);
    }
  }

  async function anchor() {
    const [eid, sid, hash, count, upTo] = prep.contractCall.args;
    setPrep(null);
    const r = await tx.run(`Anchor SHA-256 commitment for election #${eid}`, (c) => c.submitCommitment(eid, sid, hash, count, upTo));
    if (r) {
      commitments.reload();
      reloadElection();
    }
  }

  async function verify(version) {
    setErr(null);
    setResult({ loading: true, version });
    try {
      setResult({ log: await api("/admin/integrity/verify", { method: "POST", body: { electionId: e.electionId, version } }) });
    } catch (ex) {
      setResult(null);
      setErr(ex.message);
    }
  }

  return (
    <div className="space-y-6">
      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Create an integrity commitment</h2>
        <p className="text-sm text-slate-600">
          The backend first syncs the chain and checks every stored vote record against the on-chain VoteCast events. It then builds the canonical
          document, computes its SHA-256 digest, and this browser recomputes the digest independently. You review it and sign the
          <code className="mx-1 rounded bg-slate-100 px-1">submitCommitment</code> transaction in MetaMask. No signing key exists on the server.
        </p>
        <p className="text-xs text-slate-500">
          Suggested schedule: after each session closes, after the election closes, and at any point you want a snapshot. A commitment protects only the
          records that existed up to its block.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label" htmlFor="scope">Scope</label>
            <select id="scope" className="input" value={scope} onChange={(ev) => setScope(ev.target.value)}>
              <option value={0}>Whole election (all sessions)</option>
              {sessions.map((s) => (
                <option key={s.sessionId} value={s.sessionId}>Session #{s.sessionId}: {s.title}</option>
              ))}
            </select>
          </div>
          <button className="btn-primary" onClick={prepare} disabled={busy || tx.busy}>
            {busy ? <><Spinner /> Preparing…</> : "Prepare commitment"}
          </button>
        </div>
        {err && <Alert kind="error">{err}</Alert>}
      </section>

      <section className="card p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">On-chain commitments</h2>
          <button className="text-sm text-brand-700 hover:underline" onClick={commitments.reload}>Refresh</button>
        </div>
        {commitments.loading && !commitments.data ? <Loading /> : commitments.error ? <Alert kind="error">{commitments.error.message}</Alert> : commitments.data.commitments.length === 0 ? <EmptyState title="No commitments anchored yet." /> : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-2">Version</th><th>Scope</th><th>SHA-256</th><th className="text-right">Records</th><th className="text-right">Up to block</th><th>Anchored</th><th>Tx</th><th /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {commitments.data.commitments.map((c) => (
                  <tr key={c.version}>
                    <td className="py-2 font-semibold">v{c.version}</td>
                    <td>{c.sessionId ? `session #${c.sessionId}` : "all"}</td>
                    <td className="mono max-w-56">{c.sha256Hash}</td>
                    <td className="text-right tabular-nums">{c.recordCount}</td>
                    <td className="text-right tabular-nums">{c.upToBlock}</td>
                    <td className="text-xs">{fmtDate(new Date(c.timestamp * 1000))}<br />{shortAddr(c.submittedBy)}</td>
                    <td><TxLink hash={c.txHash} /></td>
                    <td className="text-right"><button className="btn-secondary btn-sm" onClick={() => verify(c.version)} disabled={result?.loading}>Verify</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-secondary btn-sm" onClick={() => verify(undefined)} disabled={result?.loading}>Verify latest commitment</button>
          <Link to={`/simulation?electionId=${e.electionId}`} className="btn-secondary btn-sm">Tampering simulation →</Link>
        </div>
      </section>

      {result?.loading && <Loading label="Recalculating SHA-256 and reading the on-chain commitment…" />}
      {result?.log && (
        <section className="card p-5">
          <h2 className="mb-3 font-semibold">Verification result</h2>
          <VerificationResult log={result.log} />
        </section>
      )}

      <Modal open={!!prep} onClose={() => setPrep(null)} title="Review commitment before signing" wide footer={<><button className="btn-secondary" onClick={() => setPrep(null)}>Cancel</button><button className="btn-primary" disabled={!prep?.consistent} onClick={anchor}>Sign in MetaMask and anchor</button></>}>
        {prep && (
          <div className="space-y-4 text-sm">
            {prep.consistent ? <Alert kind="success">The SHA-256 digest recomputed in this browser matches the backend's digest, and the document matches the transaction arguments.</Alert> : <Alert kind="error">Browser recomputation does NOT match. Do not sign.</Alert>}
            <dl className="grid gap-3 sm:grid-cols-2">
              <Field label="Election / scope">#{e.electionId} · {Number(scope) ? `session #${scope}` : "all sessions"}</Field>
              <Field label="Records covered">{prep.recordCount} (blocks ≤ {prep.upToBlock})</Field>
              <div className="sm:col-span-2"><Field label="Backend SHA-256"><span className="mono">{prep.sha256Hash}</span></Field></div>
              <div className="sm:col-span-2"><Field label="Browser SHA-256"><span className="mono">{prep.browserHash}</span></Field></div>
            </dl>
            <details>
              <summary className="cursor-pointer text-brand-700">Canonical document ({prep.canonicalDocument.length} bytes)</summary>
              <pre className="mt-2 max-h-64 overflow-auto rounded bg-slate-900 p-3 text-[11px] text-slate-100 whitespace-pre-wrap break-all">{prep.canonicalDocument}</pre>
            </details>
          </div>
        )}
      </Modal>
    </div>
  );
}
