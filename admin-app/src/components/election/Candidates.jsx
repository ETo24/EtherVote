import { useState } from "react";
import ConfirmButton from "../ConfirmButton.jsx";
import { Alert, EmptyState, Modal } from "../ui.jsx";
import { api } from "../../lib/api.js";
import { useTx } from "../../lib/tx.jsx";

export default function Candidates({ election: e, candidates, reload }) {
  const tx = useTx();
  const [form, setForm] = useState(null); // { candidateId?, name, description, imageUrl }
  const editable = e.status === "DRAFT";

  async function save() {
    const label = form.candidateId ? `Update candidate #${form.candidateId}` : `Add candidate ${form.name}`;
    const r = await tx.run(label, async (c) => {
      const d = await api("/admin/drafts", { method: "POST", body: { kind: "candidate", data: { electionId: e.electionId, name: form.name, description: form.description, imageUrl: form.imageUrl } } });
      return form.candidateId ? c.updateCandidate(e.electionId, form.candidateId, d.hash) : c.addCandidate(e.electionId, d.hash);
    });
    if (r) {
      setForm(null);
      reload();
    }
  }
  async function remove(cand) {
    const r = await tx.run(`Remove candidate #${cand.candidateId}`, (c) => c.removeCandidate(e.electionId, cand.candidateId));
    if (r) reload();
  }

  return (
    <div className="space-y-4">
      {!editable && (
        <Alert kind="info">
          Candidates are locked because the election is {e.status}. Candidate identities are fixed on-chain by their SHA-256 metadata hash and cannot be
          changed once voting can begin.
        </Alert>
      )}
      {editable && (
        <button className="btn-primary" onClick={() => setForm({ name: "", description: "", imageUrl: "" })}>
          + Add candidate
        </button>
      )}
      {candidates.length === 0 ? (
        <EmptyState title="No candidates yet." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {candidates.map((c) => (
            <div key={c.candidateId} className={`card flex gap-4 p-4 ${c.active ? "" : "opacity-60"}`}>
              {c.imageUrl ? <img src={c.imageUrl} alt="" className="h-16 w-16 rounded-lg object-cover" referrerPolicy="no-referrer" /> : <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-slate-100 text-lg font-bold text-slate-400">#{c.candidateId}</div>}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{c.name}</span>
                  <span className="text-xs text-slate-400">ID {c.candidateId}</span>
                  {!c.active && <span className="rounded bg-slate-200 px-1.5 text-[10px] font-semibold">REMOVED</span>}
                </div>
                {c.description && <p className="mt-1 text-sm text-slate-600">{c.description}</p>}
                <p className="mono mt-1 text-slate-400" title="SHA-256 of canonical candidate metadata, stored on-chain">{c.metadataHash}</p>
                <p className="mt-1 text-xs text-slate-500">On-chain votes: {c.votes}</p>
                {editable && c.active && (
                  <div className="mt-2 flex gap-2">
                    <button className="btn-secondary btn-sm" onClick={() => setForm({ candidateId: c.candidateId, name: c.name, description: c.description, imageUrl: c.imageUrl })}>
                      Edit
                    </button>
                    <ConfirmButton className="btn-secondary btn-sm" label="Remove" message={`Remove ${c.name}? The candidate ID is never reused.`} onConfirm={() => remove(c)} danger />
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.candidateId ? "Edit candidate" : "Add candidate"} footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Cancel</button><button className="btn-primary" disabled={!form?.name?.trim()} onClick={save}>Save on-chain</button></>}>
        {form && (
          <div className="space-y-3">
            <div><label className="label">Name</label><input className="input" value={form.name} onChange={(ev) => setForm({ ...form, name: ev.target.value })} maxLength={120} /></div>
            <div><label className="label">Description</label><textarea className="input min-h-20" value={form.description} onChange={(ev) => setForm({ ...form, description: ev.target.value })} maxLength={2000} /></div>
            <div><label className="label">Image URL (https, optional)</label><input className="input" value={form.imageUrl} onChange={(ev) => setForm({ ...form, imageUrl: ev.target.value })} /></div>
          </div>
        )}
      </Modal>
    </div>
  );
}
