import { useState } from "react";
import VerificationResult from "../components/VerificationResult.jsx";
import { Alert, EmptyState, Loading, Modal, StatusBadge } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { fmtDate, shortHash } from "../lib/format.js";
import { useAsync } from "../lib/hooks.js";

const STATUSES = ["", "INTEGRITY_VERIFIED", "TAMPERING_DETECTED", "NO_COMMITMENT_FOUND", "VERIFICATION_PENDING", "VERIFICATION_ERROR"];

export default function IntegrityPage() {
  const [f, setF] = useState({ electionId: "", sessionId: "", status: "", target: "" });
  const [detail, setDetail] = useState(null);
  const [dlErr, setDlErr] = useState(null);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== "")).toString();
  const { data, error, loading, reload } = useAsync(() => api(`/admin/integrity/logs?${qs}`), [qs]);

  async function download(format) {
    setDlErr(null);
    try {
      const res = await api(`/admin/integrity/report?format=${format}&limit=1000&${qs}`, { raw: true });
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `ethervote-verification-report.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Revoke later: revoking right after click() can cancel the download in Firefox and Safari.
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    } catch (ex) {
      setDlErr(ex.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Integrity monitor</h1>
          <p className="text-sm text-slate-500">Every verification run, comparing recalculated SHA-256 digests of off-chain records with commitments read from the blockchain.</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={() => download("csv")}>Download CSV</button>
          <button className="btn-secondary" onClick={() => download("json")}>Download JSON</button>
        </div>
      </div>
      {dlErr && <Alert kind="error">{dlErr}</Alert>}
      <div className="card grid gap-3 p-4 sm:grid-cols-5">
        <input className="input" placeholder="Election ID" value={f.electionId} onChange={(e) => setF({ ...f, electionId: e.target.value.replace(/\D/g, "") })} aria-label="Election ID" />
        <input className="input" placeholder="Session ID (0 = all)" value={f.sessionId} onChange={(e) => setF({ ...f, sessionId: e.target.value.replace(/\D/g, "") })} aria-label="Session ID" />
        <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Status">
          {STATUSES.map((s) => <option key={s} value={s}>{s || "Any status"}</option>)}
        </select>
        <select className="input" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} aria-label="Target">
          <option value="">Production + simulation</option>
          <option value="PRODUCTION">Production records</option>
          <option value="SIMULATION">Simulations</option>
        </select>
        <button className="btn-secondary" onClick={reload}>Refresh</button>
      </div>
      {loading && !data ? <Loading /> : error ? <Alert kind="error">{error.message}</Alert> : data.logs.length === 0 ? <EmptyState title="No verification logs match." /> : (
        <div className="card overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
              <tr><th className="px-3 py-3">Time</th><th className="px-3 py-3">Election</th><th className="px-3 py-3">Session</th><th className="px-3 py-3">Target</th><th className="px-3 py-3">Version</th><th className="px-3 py-3 text-right">Records</th><th className="px-3 py-3">On-chain hash</th><th className="px-3 py-3">Calculated hash</th><th className="px-3 py-3">Status</th><th className="px-3 py-3" /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.logs.map((l) => (
                <tr key={l._id}>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{fmtDate(l.verifiedAt)}</td>
                  <td className="px-3 py-2">#{l.electionId}</td>
                  <td className="px-3 py-2">{l.sessionId || "all"}</td>
                  <td className="px-3 py-2 text-xs">{l.target}</td>
                  <td className="px-3 py-2">{l.commitmentVersion ? `v${l.commitmentVersion}` : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{l.recordsChecked}</td>
                  <td className="mono px-3 py-2">{shortHash(l.onChainHash)}</td>
                  <td className="mono px-3 py-2">{shortHash(l.calculatedHash)}</td>
                  <td className="px-3 py-2"><StatusBadge status={l.status} /></td>
                  <td className="px-3 py-2 text-right"><button className="btn-secondary btn-sm" onClick={() => setDetail(l)}>Details</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={!!detail} onClose={() => setDetail(null)} title="Verification details" wide>
        <VerificationResult log={detail} simulation={detail?.target === "SIMULATION"} />
      </Modal>
    </div>
  );
}
