import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { config } from "../lib/config.js";
import { iface } from "../lib/contract.js";
import { browserTimeZone, timeZones, toUnix, zonedInputToDate } from "../lib/time.js";
import { useTx } from "../lib/tx.jsx";

const emptyCandidate = () => ({ name: "", description: "", imageUrl: "" });

export default function CreateElection() {
  const nav = useNavigate();
  const tx = useTx();
  const zones = useMemo(timeZones, []);
  const [f, setF] = useState({ title: "", description: "", category: "", timezone: browserTimeZone(), imageUrl: "", start: "", end: "", mode: "0" });
  const [cands, setCands] = useState([emptyCandidate(), emptyCandidate()]);
  const [session, setSession] = useState({ create: true, title: "Main voting session", description: "", start: "", end: "" });
  const [errors, setErrors] = useState([]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  function validate() {
    const errs = [];
    const start = zonedInputToDate(f.start, f.timezone);
    const end = zonedInputToDate(f.end, f.timezone);
    if (f.title.trim().length < 3) errs.push("Title must be at least 3 characters.");
    if (!f.description.trim()) errs.push("Description is required.");
    if (!f.category.trim()) errs.push("Category is required.");
    if (!start || !end) errs.push("Start and end date/time are required.");
    else {
      if (end <= start) errs.push("End must be after start.");
      if (end <= new Date()) errs.push("End must be in the future.");
    }
    if (f.imageUrl && !/^https:\/\//.test(f.imageUrl)) errs.push("Election image URL must start with https://");
    const named = cands.filter((c) => c.name.trim());
    if (named.length < 2) errs.push("At least two candidates are required before the election can be scheduled.");
    if (named.some((c) => c.imageUrl && !/^https:\/\//.test(c.imageUrl))) errs.push("Candidate image URLs must start with https://");
    if (session.create) {
      const ss = zonedInputToDate(session.start, f.timezone);
      const se = zonedInputToDate(session.end, f.timezone);
      if (!session.title.trim()) errs.push("Session title is required.");
      if (!ss || !se) errs.push("Session start and end are required.");
      else if (start && end && (ss < start || se > end || se <= ss)) errs.push("The session must be inside the election window and end after it starts.");
    }
    setErrors(errs);
    return errs.length === 0 ? { start, end } : null;
  }

  async function submit(e) {
    e.preventDefault();
    const v = validate();
    if (!v) return;
    const named = cands.filter((c) => c.name.trim());
    let electionId = null;
    const steps = [
      {
        label: "Create election on-chain",
        action: async (c) => {
          const d = await api("/admin/drafts", { method: "POST", body: { kind: "election", data: { title: f.title, description: f.description, category: f.category, timezone: f.timezone, imageUrl: f.imageUrl } } });
          return c.createElection(d.hash, toUnix(v.start), toUnix(v.end), Number(f.mode));
        },
        onConfirmed: async (r) => {
          for (const log of r.receipt.logs) {
            // Smart-account wallets route the call through other contracts, which emit their own logs.
            if (log.address.toLowerCase() !== config.contractAddress.toLowerCase()) continue;
            try {
              const p = iface.parseLog(log);
              if (p?.name === "ElectionCreated") electionId = Number(p.args.electionId);
            } catch {
              /* other contract */
            }
          }
          if (!electionId) throw new Error("ElectionCreated event not found in the receipt.");
        },
      },
      ...named.map((cand, i) => ({
        label: `Add candidate ${i + 1}: ${cand.name}`,
        action: async (c) => {
          const d = await api("/admin/drafts", { method: "POST", body: { kind: "candidate", data: { electionId, ...cand } } });
          return c.addCandidate(electionId, d.hash);
        },
      })),
    ];
    if (session.create) {
      steps.push({
        label: `Create session: ${session.title}`,
        action: async (c) => {
          const d = await api("/admin/drafts", { method: "POST", body: { kind: "session", data: { electionId, title: session.title, description: session.description } } });
          return c.createSession(electionId, d.hash, toUnix(zonedInputToDate(session.start, f.timezone)), toUnix(zonedInputToDate(session.end, f.timezone)));
        },
      });
    }
    const res = await tx.runSteps("Create election", steps);
    if (electionId) nav(`/elections/${electionId}`, { replace: !res.ok });
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">New election</h1>
        <p className="text-sm text-slate-500">
          Each item below becomes one MetaMask transaction: the election, each candidate, and the optional first session. The election starts in
          DRAFT; schedule and open it from its page once you have checked everything.
        </p>
      </div>
      {errors.length > 0 && (
        <Alert kind="error" title="Please fix the following">
          <ul className="list-disc pl-5">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Alert>
      )}
      <section className="card space-y-4 p-5">
        <h2 className="font-semibold">Election details</h2>
        <div>
          <label className="label" htmlFor="title">Title</label>
          <input id="title" className="input" value={f.title} onChange={set("title")} maxLength={140} required />
        </div>
        <div>
          <label className="label" htmlFor="desc">Description</label>
          <textarea id="desc" className="input min-h-24" value={f.description} onChange={set("description")} maxLength={4000} required />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="cat">Category</label>
            <input id="cat" className="input" value={f.category} onChange={set("category")} placeholder="e.g. Student council" maxLength={80} required />
          </div>
          <div>
            <label className="label" htmlFor="img">Election image URL (optional, https)</label>
            <input id="img" className="input" value={f.imageUrl} onChange={set("imageUrl")} placeholder="https://…" />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="tz">Time zone</label>
            <select id="tz" className="input" value={f.timezone} onChange={set("timezone")}>
              {zones.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="start">Start ({f.timezone})</label>
            <input id="start" type="datetime-local" className="input" value={f.start} onChange={set("start")} required />
          </div>
          <div>
            <label className="label" htmlFor="end">End ({f.timezone})</label>
            <input id="end" type="datetime-local" className="input" value={f.end} onChange={set("end")} required />
          </div>
        </div>
        <fieldset>
          <legend className="label">Voter eligibility (enforced by the smart contract)</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ["0", "Open wallet voting", "Any wallet can vote once."],
              ["1", "Registered wallets only", "Only wallets you register on-chain can vote."],
            ].map(([v, t, d]) => (
              <label key={v} className={`card flex cursor-pointer gap-3 p-3 ${f.mode === v ? "border-brand-600 ring-1 ring-brand-600" : ""}`}>
                <input type="radio" name="mode" value={v} checked={f.mode === v} onChange={set("mode")} className="mt-1 accent-brand-700" />
                <span>
                  <span className="block text-sm font-medium">{t}</span>
                  <span className="block text-xs text-slate-500">{d}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <section className="card space-y-4 p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Candidates</h2>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setCands([...cands, emptyCandidate()])}>
            + Add candidate
          </button>
        </div>
        {cands.map((c, i) => (
          <div key={i} className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[1fr_1fr_auto]">
            <input className="input" placeholder={`Candidate ${i + 1} name`} value={c.name} onChange={(e) => setCands(cands.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} maxLength={120} />
            <input className="input" placeholder="Image URL (optional, https)" value={c.imageUrl} onChange={(e) => setCands(cands.map((x, k) => (k === i ? { ...x, imageUrl: e.target.value } : x)))} />
            <button type="button" className="btn-secondary btn-sm" onClick={() => setCands(cands.filter((_, k) => k !== i))} disabled={cands.length <= 2} aria-label={`Remove candidate ${i + 1}`}>
              Remove
            </button>
            <textarea className="input sm:col-span-3" placeholder="Description / manifesto (optional)" value={c.description} onChange={(e) => setCands(cands.map((x, k) => (k === i ? { ...x, description: e.target.value } : x)))} maxLength={2000} />
          </div>
        ))}
      </section>

      <section className="card space-y-4 p-5">
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" checked={session.create} onChange={(e) => setSession({ ...session, create: e.target.checked })} className="accent-brand-700" />
          Create the first voting session now
        </label>
        {session.create && (
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <label className="label" htmlFor="stitle">Session title</label>
              <input id="stitle" className="input" value={session.title} onChange={(e) => setSession({ ...session, title: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="sstart">Opens ({f.timezone})</label>
              <input id="sstart" type="datetime-local" className="input" value={session.start} onChange={(e) => setSession({ ...session, start: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="send">Closes ({f.timezone})</label>
              <input id="send" type="datetime-local" className="input" value={session.end} onChange={(e) => setSession({ ...session, end: e.target.value })} />
            </div>
            <div className="flex items-end">
              <button type="button" className="btn-secondary btn-sm" onClick={() => setSession({ ...session, start: f.start, end: f.end })}>
                Use election window
              </button>
            </div>
          </div>
        )}
      </section>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={() => nav("/elections")}>
          Cancel
        </button>
        <button type="submit" className="btn-primary" disabled={tx.busy}>
          Create election ({1 + cands.filter((c) => c.name.trim()).length + (session.create ? 1 : 0)} transactions)
        </button>
      </div>
    </form>
  );
}
