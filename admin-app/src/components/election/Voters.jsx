import { useState } from "react";
import ConfirmButton from "../ConfirmButton.jsx";
import { Alert, AddressLink, EmptyState, Loading, TxLink } from "../ui.jsx";
import { api } from "../../lib/api.js";
import { useAsync } from "../../lib/hooks.js";
import { useTx } from "../../lib/tx.jsx";

export default function Voters({ election: e, reload: reloadElection }) {
  const tx = useTx();
  const [search, setSearch] = useState("");
  const [text, setText] = useState("");
  const [preview, setPreview] = useState(null);
  const [err, setErr] = useState(null);
  const list = useAsync(() => api(`/admin/voters?electionId=${e.electionId}${search ? `&search=${encodeURIComponent(search)}` : ""}`), [e.electionId, search]);
  const canRegister = !["CLOSED", "FINALIZED"].includes(e.status);
  const canRevoke = ["DRAFT", "SCHEDULED"].includes(e.status);

  if (e.eligibilityMode !== "REGISTERED_WALLET") {
    return <Alert kind="info" title="Open wallet voting">This election accepts any wallet (one vote each), so no voter registration is needed. The eligibility mode can be changed while the election is a DRAFT.</Alert>;
  }

  async function validate() {
    setErr(null);
    try {
      setPreview(await api("/admin/voters/validate", { method: "POST", body: { text, electionId: e.electionId } }));
    } catch (ex) {
      setErr(ex.message);
    }
  }
  async function onFile(ev) {
    const file = ev.target.files?.[0];
    if (!file) return;
    if (file.size > 200_000) return setErr("File is too large (max 200 KB).");
    setText(await file.text());
    setPreview(null);
  }
  async function register() {
    const res = await tx.runSteps(
      `Register ${preview.toRegister.length} wallet(s)`,
      preview.batches.map((b, i) => ({ label: `Batch ${i + 1} of ${preview.batches.length} (${b.length} wallets)`, action: (c) => c.registerVoters(e.electionId, b) }))
    );
    if (res.ok) {
      setText("");
      setPreview(null);
    }
    list.reload();
    reloadElection();
  }
  async function revoke(address) {
    const r = await tx.run(`Revoke ${address}`, (c) => c.revokeVoters(e.electionId, [address]));
    if (r) {
      list.reload();
      reloadElection();
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <section className="card space-y-3 p-5 lg:col-span-2">
        <h2 className="font-semibold">Register wallets</h2>
        {!canRegister ? (
          <Alert kind="info">Registration is closed because the election is {e.status}.</Alert>
        ) : (
          <>
            <p className="text-sm text-slate-600">Paste addresses (one per line, or separated by commas/spaces), or import a .csv / .txt file. Addresses are validated and de-duplicated, then registered on-chain in batches of up to 200.</p>
            <textarea className="input min-h-32 font-mono text-xs" value={text} onChange={(ev) => { setText(ev.target.value); setPreview(null); }} placeholder="0x…" />
            <div className="flex flex-wrap items-center gap-2">
              <label className="btn-secondary btn-sm cursor-pointer">
                Import file
                <input type="file" accept=".csv,.txt,text/plain,text/csv" className="hidden" onChange={onFile} />
              </label>
              <button className="btn-secondary btn-sm" onClick={validate} disabled={!text.trim()}>Validate</button>
            </div>
            {err && <Alert kind="error">{err}</Alert>}
            {preview && (
              <div className="space-y-2 text-sm">
                <p><strong>{preview.toRegister.length}</strong> to register · {preview.alreadyRegistered.length} already registered · {preview.duplicates} duplicates · {preview.invalid.length} invalid</p>
                {preview.invalid.length > 0 && <Alert kind="warning" title="Invalid entries (skipped)"><span className="mono">{preview.invalid.slice(0, 20).join(", ")}{preview.invalid.length > 20 ? " …" : ""}</span></Alert>}
                <button className="btn-primary" disabled={!preview.toRegister.length || tx.busy} onClick={register}>
                  Register on-chain ({preview.batches.length} transaction{preview.batches.length === 1 ? "" : "s"})
                </button>
              </div>
            )}
          </>
        )}
      </section>
      <section className="card space-y-3 p-5 lg:col-span-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Eligible wallets ({e.registeredVoterCount} on-chain)</h2>
          <input className="input max-w-xs" placeholder="Search 0x…" value={search} onChange={(ev) => setSearch(ev.target.value.trim())} aria-label="Search wallets" />
        </div>
        {list.loading && !list.data ? <Loading /> : list.error ? <Alert kind="error">{list.error.message}</Alert> : list.data.voters.length === 0 ? <EmptyState title="No registered wallets." /> : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-2">Wallet</th><th>Registered in</th><th>Voted</th><th /></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {list.data.voters.map((v) => (
                  <tr key={v.address}>
                    <td className="py-2"><AddressLink address={v.address} short={false} /></td>
                    <td><TxLink hash={v.registeredTxHash} /></td>
                    <td>{v.hasVoted ? "✓" : "—"}</td>
                    <td className="text-right">{canRevoke && <ConfirmButton className="btn-secondary btn-sm" label="Revoke" message={`Revoke eligibility for ${v.address}?`} onConfirm={() => revoke(v.address)} danger />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!canRevoke && <p className="text-xs text-slate-500">Revocation is only allowed before the election opens (DRAFT or SCHEDULED).</p>}
      </section>
    </div>
  );
}
