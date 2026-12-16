import { useState } from "react";
import ConfirmButton from "../ConfirmButton.jsx";
import { Alert, AddressLink, Field, Modal, TxLink } from "../ui.jsx";
import { api } from "../../lib/api.js";
import { fmtDate, MODE_LABEL } from "../../lib/format.js";
import { dateToZonedInput, timeZones, toUnix, zonedInputToDate } from "../../lib/time.js";
import { useTx } from "../../lib/tx.jsx";

const ACTIONS = [
  { fn: "scheduleElection", label: "Schedule (lock configuration)", from: ["DRAFT"], msg: "Scheduling locks the election configuration and candidates. At least two active candidates are required. You can unschedule before it opens." },
  { fn: "unscheduleElection", label: "Unschedule (back to draft)", from: ["SCHEDULED"], msg: "Return the election to DRAFT so its configuration can be edited." },
  { fn: "openElection", label: "Open election", from: ["SCHEDULED"], msg: "Open the election. This only works once the start time has been reached. Voters still need an OPEN session to vote." },
  { fn: "pauseElection", label: "Pause", from: ["OPEN"], msg: "Pause the election. The contract rejects all votes while paused." },
  { fn: "resumeElection", label: "Resume", from: ["PAUSED"], msg: "Resume voting (only before the end time)." },
  { fn: "closeElection", label: "Close election", from: ["OPEN", "PAUSED"], msg: "Close the election permanently. No further votes can ever be accepted.", danger: true },
  { fn: "finalizeElection", label: "Finalize results", from: ["CLOSED"], msg: "Finalize the election. Results become FINAL.", danger: true },
];

export default function Overview({ election: e, candidates, reload }) {
  const tx = useTx();
  const [edit, setEdit] = useState(null);
  const now = Date.now();
  const startReached = now >= new Date(e.startTime).getTime();

  async function act(a) {
    const r = await tx.run(`${a.label} · election #${e.electionId}`, (c) => c[a.fn](e.electionId));
    if (r) reload();
  }

  async function saveEdit() {
    const start = zonedInputToDate(edit.start, edit.timezone);
    const end = zonedInputToDate(edit.end, edit.timezone);
    const r = await tx.run("Update election configuration", async (c) => {
      const d = await api("/admin/drafts", { method: "POST", body: { kind: "election", data: { title: edit.title, description: edit.description, category: edit.category, timezone: edit.timezone, imageUrl: edit.imageUrl } } });
      return c.updateElection(e.electionId, d.hash, toUnix(start), toUnix(end), Number(edit.mode));
    });
    if (r) {
      setEdit(null);
      reload();
    }
  }

  const available = ACTIONS.filter((a) => a.from.includes(e.status));
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <section className="card space-y-4 p-5 lg:col-span-2">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Configuration</h2>
          {e.status === "DRAFT" && (
            <button
              className="btn-secondary btn-sm"
              onClick={() => setEdit({ title: e.title, description: e.description, category: e.category, timezone: e.timezone, imageUrl: e.imageUrl, start: dateToZonedInput(e.startTime, e.timezone), end: dateToZonedInput(e.endTime, e.timezone), mode: e.eligibilityMode === "REGISTERED_WALLET" ? "1" : "0" })}
            >
              Edit
            </button>
          )}
        </div>
        <p className="whitespace-pre-line text-sm text-slate-700">{e.description}</p>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Field label="Category">{e.category || "—"}</Field>
          <Field label="Time zone">{e.timezone}</Field>
          <Field label="Start">{fmtDate(e.startTime, e.timezone)}</Field>
          <Field label="End">{fmtDate(e.endTime, e.timezone)}</Field>
          <Field label="Eligibility (on-chain)">{MODE_LABEL[e.eligibilityMode]}</Field>
          <Field label="Candidates (active / issued)">
            {e.activeCandidateCount} / {e.candidateCount}
          </Field>
          <Field label="Sessions">{e.sessionCount}</Field>
          <Field label="Confirmed votes (on-chain)">{e.totalVotes}</Field>
          <Field label="Registered wallets">{e.registeredVoterCount}</Field>
          <Field label="Integrity commitments">{e.commitmentCount}</Field>
          <Field label="Created by">
            <AddressLink address={e.createdBy} />
          </Field>
          <Field label="Creation transaction">
            <TxLink hash={e.createdTxHash} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Metadata SHA-256 (stored on-chain)">
              <span className="mono">{e.metadataHash}</span>
            </Field>
          </div>
        </dl>
        {!e.hasMetadata && <Alert kind="warning">No off-chain metadata matches this election's on-chain metadata hash.</Alert>}
      </section>
      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Lifecycle</h2>
        <ol className="flex flex-wrap gap-1 text-[11px] font-semibold">
          {["DRAFT", "SCHEDULED", "OPEN", "PAUSED", "CLOSED", "FINALIZED"].map((s) => (
            <li key={s} className={`rounded px-2 py-1 ${s === e.status ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-500"}`}>
              {s}
            </li>
          ))}
        </ol>
        {e.status === "DRAFT" && e.activeCandidateCount < 2 && <Alert kind="warning">Add at least two candidates before scheduling.</Alert>}
        {e.status === "SCHEDULED" && !startReached && <Alert kind="info">The election can be opened from {fmtDate(e.startTime, e.timezone)}.</Alert>}
        <div className="flex flex-col gap-2">
          {available.map((a) => (
            <ConfirmButton
              key={a.fn}
              label={a.label}
              message={a.msg}
              danger={a.danger}
              className={a.danger ? "btn-danger" : "btn-primary"}
              disabled={tx.busy || (a.fn === "scheduleElection" && candidates.filter((c) => c.active).length < 2) || (a.fn === "openElection" && !startReached)}
              onConfirm={() => act(a)}
            />
          ))}
          {available.length === 0 && <p className="text-sm text-slate-500">No further lifecycle actions.</p>}
        </div>
        <p className="text-xs text-slate-500">Every action is a smart-contract transaction. The contract rejects invalid transitions regardless of what this page shows.</p>
      </section>

      <Modal open={!!edit} onClose={() => setEdit(null)} title="Edit election (DRAFT only)" wide footer={<><button className="btn-secondary" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary" onClick={saveEdit}>Save on-chain</button></>}>
        {edit && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><label className="label">Title</label><input className="input" value={edit.title} onChange={(ev) => setEdit({ ...edit, title: ev.target.value })} /></div>
            <div className="sm:col-span-2"><label className="label">Description</label><textarea className="input min-h-24" value={edit.description} onChange={(ev) => setEdit({ ...edit, description: ev.target.value })} /></div>
            <div><label className="label">Category</label><input className="input" value={edit.category} onChange={(ev) => setEdit({ ...edit, category: ev.target.value })} /></div>
            <div><label className="label">Image URL</label><input className="input" value={edit.imageUrl} onChange={(ev) => setEdit({ ...edit, imageUrl: ev.target.value })} /></div>
            <div><label className="label">Time zone</label><select className="input" value={edit.timezone} onChange={(ev) => setEdit({ ...edit, timezone: ev.target.value })}>{timeZones().map((z) => <option key={z}>{z}</option>)}</select></div>
            <div><label className="label">Eligibility</label><select className="input" value={edit.mode} onChange={(ev) => setEdit({ ...edit, mode: ev.target.value })}><option value="0">Open wallet voting</option><option value="1">Registered wallets only</option></select></div>
            <div><label className="label">Start</label><input type="datetime-local" className="input" value={edit.start} onChange={(ev) => setEdit({ ...edit, start: ev.target.value })} /></div>
            <div><label className="label">End</label><input type="datetime-local" className="input" value={edit.end} onChange={(ev) => setEdit({ ...edit, end: ev.target.value })} /></div>
          </div>
        )}
      </Modal>
    </div>
  );
}
