import { useState } from "react";
import { Link } from "react-router-dom";
import ConfirmButton from "../ConfirmButton.jsx";
import { Alert, Countdown, EmptyState, Modal, StatusBadge } from "../ui.jsx";
import { api } from "../../lib/api.js";
import { fmtDate } from "../../lib/format.js";
import { useNow } from "../../lib/hooks.js";
import { dateToZonedInput, toUnix, zonedInputToDate } from "../../lib/time.js";
import { useTx } from "../../lib/tx.jsx";

export const SESSION_ACTIONS = [
  { fn: "scheduleSession", label: "Schedule", from: ["DRAFT"], msg: "Schedule this session. Its times become fixed." },
  { fn: "openSession", label: "Open", from: ["SCHEDULED"], msg: "Open the session. Requires the election to be OPEN and the session start time to have been reached." },
  { fn: "pauseSession", label: "Pause", from: ["OPEN"], msg: "Pause the session. The contract rejects votes in this session while paused." },
  { fn: "resumeSession", label: "Resume", from: ["PAUSED"], msg: "Resume the session." },
  { fn: "closeSession", label: "Close", from: ["SCHEDULED", "OPEN", "PAUSED"], msg: "Close the session permanently.", danger: true },
  { fn: "finalizeSession", label: "Finalize", from: ["CLOSED"], msg: "Finalize the session.", danger: true },
];

export function SessionControls({ session, onDone }) {
  const tx = useTx();
  const acts = SESSION_ACTIONS.filter((a) => a.from.includes(session.status));
  return (
    <div className="flex flex-wrap gap-2">
      {acts.map((a) => (
        <ConfirmButton
          key={a.fn}
          label={a.label}
          message={a.msg}
          danger={a.danger}
          className={`${a.danger ? "btn-danger" : "btn-secondary"} btn-sm`}
          disabled={tx.busy}
          onConfirm={async () => {
            const r = await tx.run(`${a.label} session #${session.sessionId}`, (c) => c[a.fn](session.sessionId));
            if (r) onDone?.();
          }}
        />
      ))}
    </div>
  );
}

export default function Sessions({ election: e, sessions, reload }) {
  const tx = useTx();
  const now = useNow(1000);
  const [form, setForm] = useState(null);
  const canCreate = !["CLOSED", "FINALIZED"].includes(e.status);

  async function save() {
    const start = zonedInputToDate(form.start, e.timezone);
    const end = zonedInputToDate(form.end, e.timezone);
    const r = await tx.run(form.sessionId ? `Update session #${form.sessionId}` : `Create session: ${form.title}`, async (c) => {
      const d = await api("/admin/drafts", { method: "POST", body: { kind: "session", data: { electionId: e.electionId, title: form.title, description: form.description } } });
      return form.sessionId ? c.updateSession(form.sessionId, d.hash, toUnix(start), toUnix(end)) : c.createSession(e.electionId, d.hash, toUnix(start), toUnix(end));
    });
    if (r) {
      setForm(null);
      reload();
    }
  }

  return (
    <div className="space-y-4">
      <Alert kind="info">
        A wallet can vote <strong>once per election</strong>, during any OPEN session. Opening another session never resets anyone's vote. Voting needs both the
        election and the session to be OPEN, inside both time windows; the smart contract enforces this, not the database.
      </Alert>
      {canCreate && (
        <button className="btn-primary" onClick={() => setForm({ title: "", description: "", start: dateToZonedInput(e.startTime, e.timezone), end: dateToZonedInput(e.endTime, e.timezone) })}>
          + New session
        </button>
      )}
      {sessions.length === 0 ? (
        <EmptyState title="No voting sessions yet." />
      ) : (
        <div className="space-y-3">
          {sessions.map((s) => {
            const st = new Date(s.startTime).getTime();
            const en = new Date(s.endTime).getTime();
            return (
              <div key={s.sessionId} className="card flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Link to={`/sessions/${s.sessionId}`} className="font-semibold text-brand-700 hover:underline">{s.title}</Link>
                    <span className="text-xs text-slate-400">#{s.sessionId}</span>
                    <StatusBadge status={s.status} />
                  </div>
                  <div className="text-xs text-slate-500">{fmtDate(s.startTime, e.timezone)} → {fmtDate(s.endTime, e.timezone)} · {s.votes} vote(s)</div>
                  <div className="text-xs text-slate-500">
                    {now < st && <Countdown to={s.startTime} now={now} prefix="Opens in" />}
                    {now >= st && now < en && <Countdown to={s.endTime} now={now} prefix="Window closes in" />}
                    {now >= en && "Window ended"}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {s.status === "DRAFT" && <button className="btn-secondary btn-sm" onClick={() => setForm({ sessionId: s.sessionId, title: s.title, description: s.description, start: dateToZonedInput(s.startTime, e.timezone), end: dateToZonedInput(s.endTime, e.timezone) })}>Edit</button>}
                  <SessionControls session={s} onDone={reload} />
                  <Link to={`/sessions/${s.sessionId}`} className="btn-secondary btn-sm">Monitor</Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.sessionId ? "Edit session" : "New voting session"} footer={<><button className="btn-secondary" onClick={() => setForm(null)}>Cancel</button><button className="btn-primary" disabled={!form?.title?.trim()} onClick={save}>Save on-chain</button></>}>
        {form && (
          <div className="space-y-3">
            <div><label className="label">Title</label><input className="input" value={form.title} onChange={(ev) => setForm({ ...form, title: ev.target.value })} /></div>
            <div><label className="label">Description</label><textarea className="input" value={form.description} onChange={(ev) => setForm({ ...form, description: ev.target.value })} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="label">Opens ({e.timezone})</label><input type="datetime-local" className="input" value={form.start} onChange={(ev) => setForm({ ...form, start: ev.target.value })} /></div>
              <div><label className="label">Closes ({e.timezone})</label><input type="datetime-local" className="input" value={form.end} onChange={(ev) => setForm({ ...form, end: ev.target.value })} /></div>
            </div>
            <p className="text-xs text-slate-500">Must be inside the election window ({fmtDate(e.startTime, e.timezone)} → {fmtDate(e.endTime, e.timezone)}).</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
