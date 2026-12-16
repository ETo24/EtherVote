import { Alert, Field, StatusBadge, TxLink } from "./ui.jsx";
import { fmtDate } from "../lib/format.js";

const EXPLAIN = {
  INTEGRITY_VERIFIED: ["success", "The recalculated SHA-256 digest matches the commitment stored on the blockchain. The checked records are unchanged."],
  TAMPERING_DETECTED: ["error", "The recalculated SHA-256 digest does NOT match the on-chain commitment. The off-chain records were modified after the commitment was anchored."],
  NO_COMMITMENT_FOUND: ["info", "No commitment has been anchored on-chain for this election yet."],
  VERIFICATION_PENDING: ["warning", "A commitment was prepared but is not confirmed on-chain yet."],
  VERIFICATION_ERROR: ["warning", "The verification could not be completed."],
};

export default function VerificationResult({ log, simulation = false }) {
  if (!log) return null;
  const [kind, text] = EXPLAIN[log.status] || ["info", ""];
  const match = log.onChainHash && log.calculatedHash && log.onChainHash === log.calculatedHash;
  return (
    <div className="space-y-4">
      <div className={`rounded-xl border-2 p-5 ${log.status === "INTEGRITY_VERIFIED" ? "border-emerald-300 bg-emerald-50" : log.status === "TAMPERING_DETECTED" ? "border-red-300 bg-red-50" : "border-slate-200 bg-white"}`}>
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge status={log.status} className="text-sm" />
          {simulation && <span className="rounded bg-purple-100 px-2 py-0.5 text-xs font-semibold text-purple-800">SIMULATED TAMPERING · ISOLATED COPY</span>}
          <span className="text-xs text-slate-500">{fmtDate(log.verifiedAt)}</span>
        </div>
        <p className="mt-2 text-sm text-slate-800">{text}</p>
        {log.message && <p className="mt-1 text-xs text-slate-600">{log.message}</p>}
      </div>
      {log.onChainHash && (
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <Field label="Election / scope">
            #{log.electionId} · {log.sessionId ? `session #${log.sessionId}` : "all sessions"}
          </Field>
          <Field label="Commitment version">v{log.commitmentVersion} (covers blocks ≤ {log.upToBlock})</Field>
          <Field label="Records checked">
            {log.recordsChecked} (on-chain commitment says {log.onChainRecordCount})
          </Field>
          <Field label="Commitment transaction">
            <TxLink hash={log.commitmentTxHash} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="On-chain SHA-256 commitment">
              <span className="mono">{log.onChainHash}</span>
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Recalculated SHA-256 digest">
              <span className={`mono ${match ? "text-emerald-700" : "text-red-700"}`}>{log.calculatedHash}</span> {match ? "✓ match" : "✕ mismatch"}
            </Field>
          </div>
          {log.onChainRecomputedHash && (
            <div className="sm:col-span-2">
              <Field label="SHA-256 recomputed by the contract (EVM precompile, eth_call)">
                <span className="mono">{log.onChainRecomputedHash}</span> {log.onChainRecomputedHash === log.calculatedHash ? "(agrees with off-chain SHA-256)" : "(differs!)"}
              </Field>
            </div>
          )}
        </dl>
      )}
      {log.discrepancies?.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold">Discrepancy report</h3>
          <div className="overflow-x-auto rounded-lg border border-red-200">
            <table className="min-w-full divide-y divide-red-100 text-xs">
              <thead className="bg-red-50 text-left uppercase tracking-wide text-red-800">
                <tr>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Record</th>
                  <th className="px-3 py-2">Field</th>
                  <th className="px-3 py-2">Expected ({simulation ? "original" : "blockchain"})</th>
                  <th className="px-3 py-2">Found (stored)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-red-50 bg-white">
                {log.discrepancies.map((d, i) => (
                  <tr key={i}>
                    <td className="px-3 py-2 font-semibold">{d.type}</td>
                    <td className="px-3 py-2 font-mono">{d.recordKey ? `${d.recordKey.slice(0, 12)}…:${d.recordKey.split(":")[1]}` : "—"}</td>
                    <td className="px-3 py-2">{d.field || "—"}</td>
                    <td className="px-3 py-2 font-mono break-all">{d.expected ?? d.note ?? ""}</td>
                    <td className="px-3 py-2 font-mono break-all text-red-700">{d.actual ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {log.status === "VERIFICATION_ERROR" && <Alert kind="warning">{log.message}</Alert>}
    </div>
  );
}
