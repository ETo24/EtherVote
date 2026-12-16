import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Alert, AddressLink, Countdown, Field, Loading, Modal, Spinner, StatusBadge, TxLink } from "../components/ui.jsx";
import { api, confirmWithBackend } from "../lib/api.js";
import { config } from "../lib/config.js";
import { explainError, readContract, writeContract } from "../lib/contract.js";
import { blockUrl, fmtDate, MODE_LABEL, votingPhase } from "../lib/format.js";
import { useAsync, useNow } from "../lib/hooks.js";
import { useWallet } from "../lib/wallet.jsx";

const STEPS = [
  ["sign", "Approve the transaction in MetaMask"],
  ["submitted", "Transaction submitted to the network"],
  ["mined", `Waiting for ${config.minConfirmations} block confirmation(s)`],
  ["backend", "EtherVote verifies the transaction and VoteCast event"],
  ["done", "Vote confirmed"],
];

function Results({ electionId, status, refreshKey }) {
  const { data, error, loading, reload } = useAsync(() => api(`/elections/${electionId}/results`), [electionId, refreshKey]);
  if (loading && !data) return <Loading label="Reading results from the contract…" />;
  if (error) return <Alert kind="error">{error.message}</Alert>;
  const sorted = [...data.candidates].filter((c) => c.active || c.votes).sort((a, b) => b.votes - a.votes);
  return (
    <div className="card p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Results</h2>
        <div className="flex items-center gap-2">
          <StatusBadge status={data.resultType === "FINAL" ? "FINALIZED" : "PENDING"} />
          <span className="text-xs text-slate-500">{data.resultType === "FINAL" ? "Final results" : "Preliminary: the election is not finalized"}</span>
        </div>
      </div>
      <div className="space-y-3">
        {sorted.map((c) => (
          <div key={c.candidateId}>
            <div className="flex justify-between text-sm">
              <span className="font-medium">
                {c.name} <span className="text-slate-400">#{c.candidateId}</span>
              </span>
              <span className="tabular-nums text-slate-700">
                {c.votes} vote{c.votes === 1 ? "" : "s"} · {c.percentage}%
              </span>
            </div>
            <div className="mt-1 h-2.5 rounded-full bg-slate-100">
              <div className="h-2.5 rounded-full bg-brand-600" style={{ width: `${c.percentage}%` }} />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap justify-between gap-2 text-xs text-slate-500">
        <span>
          Total confirmed votes: <strong className="text-slate-800">{data.totalVotes}</strong>. Counted by the smart contract; pending or failed
          transactions are never counted.
        </span>
        <button className="text-brand-700 hover:underline" onClick={reload}>
          Refresh
        </button>
      </div>
      {status !== "FINALIZED" && <p className="mt-2 text-xs text-slate-500">Read at {fmtDate(data.readAt)}.</p>}
    </div>
  );
}

export default function ElectionPage() {
  const { id } = useParams();
  const w = useWallet();
  const now = useNow(1000);
  const { data, error, loading, reload } = useAsync(() => api(`/elections/${id}`), [id]);
  const [selected, setSelected] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [eligibility, setEligibility] = useState(null);
  const [tx, setTx] = useState(null); // { step, hash, error, receipt, backend }

  const election = data?.election;
  const candidates = (data?.candidates || []).filter((c) => c.active);
  const sessions = data?.sessions || [];
  const phase = votingPhase(election, sessions, now);
  const liveSessions = useMemo(
    () => sessions.filter((s) => s.status === "OPEN" && now >= new Date(s.startTime).getTime() && now < new Date(s.endTime).getTime()),
    [sessions, now]
  );

  useEffect(() => {
    if (liveSessions.length && !liveSessions.some((s) => s.sessionId === sessionId)) setSessionId(liveSessions[0].sessionId);
  }, [liveSessions, sessionId]);

  // Eligibility is read directly from the contract (the contract enforces it again when voting).
  useEffect(() => {
    let alive = true;
    setEligibility(null);
    if (!w.account || !election || !sessionId) return;
    readContract()
      .canVote(election.electionId, sessionId, w.account)
      .then(([ok, reason]) => alive && setEligibility({ ok, reason }))
      .catch((err) => alive && setEligibility({ ok: false, reason: explainError(err) }));
    return () => {
      alive = false;
    };
  }, [w.account, election, sessionId, tx?.step]);

  async function submitVote() {
    setConfirmOpen(false);
    setTx({ step: "sign" });
    try {
      const signer = await w.getSigner();
      const contract = writeContract(signer);
      const sent = await contract.vote(election.electionId, sessionId, selected.candidateId);
      setTx({ step: "submitted", hash: sent.hash });
      setTx((t) => ({ ...t, step: "mined" }));
      const receipt = await sent.wait(config.minConfirmations);
      if (!receipt || receipt.status !== 1) throw new Error("The transaction failed on-chain. No vote was recorded.");
      setTx((t) => ({ ...t, step: "backend", receipt }));
      const backend = await confirmWithBackend(sent.hash, { onUpdate: (u) => setTx((t) => ({ ...t, backendProgress: u })) });
      const block = await readContract().runner.getBlock(receipt.blockNumber);
      setTx((t) => ({ ...t, step: "done", backend, blockTimestamp: Number(block?.timestamp || 0) }));
      reload();
    } catch (err) {
      setTx((t) => ({ ...t, step: "error", error: explainError(err) }));
    }
  }

  if (loading && !data) return <Loading label="Loading election…" />;
  if (error) return <Alert kind="error" title="Could not load the election">{error.message}</Alert>;

  const stepIndex = STEPS.findIndex((s) => s[0] === tx?.step);
  const voteFlowBusy = tx && !["done", "error"].includes(tx.step);

  return (
    <div className="space-y-6">
      <Link to="/elections" className="text-sm text-brand-700 hover:underline">
        ← All elections
      </Link>
      <section className="card overflow-hidden">
        {election.imageUrl && <img src={election.imageUrl} alt="" className="h-48 w-full object-cover" referrerPolicy="no-referrer" />}
        <div className="p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{election.category || "Election"} · ID #{election.electionId}</div>
              <h1 className="mt-1 text-2xl font-bold">{election.title}</h1>
            </div>
            <StatusBadge status={phase === "DRAFT" ? election.status : phase} />
          </div>
          <p className="mt-3 whitespace-pre-line text-slate-700">{election.description}</p>
          <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Opens">{fmtDate(election.startTime, election.timezone)}</Field>
            <Field label="Closes">{fmtDate(election.endTime, election.timezone)}</Field>
            <Field label="Eligibility">{MODE_LABEL[election.eligibilityMode]}</Field>
            <Field label="On-chain status">{election.status}</Field>
          </dl>
          {!election.hasMetadata && (
            <Alert kind="warning" className="mt-4">
              This election exists on-chain but has no matching description in the EtherVote database.
            </Alert>
          )}
        </div>
      </section>

      <section className="card p-5">
        <h2 className="text-lg font-semibold">Voting sessions</h2>
        <p className="text-sm text-slate-600">You may vote once in this election, during any open session. Opening another session does not give anyone a second vote.</p>
        <div className="mt-4 divide-y divide-slate-100">
          {sessions.length === 0 && <p className="py-3 text-sm text-slate-500">No sessions have been created yet.</p>}
          {sessions.map((s) => {
            const st = new Date(s.startTime).getTime();
            const en = new Date(s.endTime).getTime();
            return (
              <div key={s.sessionId} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div>
                  <div className="font-medium">
                    {s.title} <span className="text-slate-400">· session #{s.sessionId}</span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {fmtDate(s.startTime, election.timezone)} → {fmtDate(s.endTime, election.timezone)}
                  </div>
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-600">
                  {now < st && <Countdown to={s.startTime} now={now} prefix="Opens in" />}
                  {now >= st && now < en && s.status === "OPEN" && <Countdown to={s.endTime} now={now} prefix="Closes in" />}
                  <StatusBadge status={s.status} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {phase === "ACTIVE" && (
        <section className="card p-5">
          <h2 className="text-lg font-semibold">Cast your vote</h2>
          {!w.account ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p className="text-sm text-slate-600">Connect MetaMask to check your eligibility and vote.</p>
              <button className="btn-primary" onClick={w.connect}>
                Connect MetaMask
              </button>
            </div>
          ) : w.wrongNetwork ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p className="text-sm text-slate-600">Switch MetaMask to {config.chainName} to vote.</p>
              <button className="btn-primary" onClick={w.switchNetwork}>
                Switch network
              </button>
            </div>
          ) : (
            <>
              {liveSessions.length > 1 && (
                <div className="mt-3 max-w-sm">
                  <label className="label" htmlFor="session">
                    Session
                  </label>
                  <select id="session" className="input" value={sessionId || ""} onChange={(e) => setSessionId(Number(e.target.value))}>
                    {liveSessions.map((s) => (
                      <option key={s.sessionId} value={s.sessionId}>
                        {s.title} (#{s.sessionId})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="mt-3 text-sm">
                {eligibility === null ? (
                  <span className="inline-flex items-center gap-2 text-slate-500">
                    <Spinner /> Checking eligibility on-chain…
                  </span>
                ) : eligibility.ok ? (
                  <Alert kind="success">
                    Wallet <span className="font-mono">{w.account}</span> is eligible to vote in this election.
                  </Alert>
                ) : (
                  <Alert kind="warning" title="You cannot vote in this election">
                    {eligibility.reason}
                  </Alert>
                )}
              </div>
              <fieldset className="mt-5 grid gap-4 sm:grid-cols-2" disabled={!eligibility?.ok || voteFlowBusy}>
                <legend className="sr-only">Candidates</legend>
                {candidates.map((c) => (
                  <label
                    key={c.candidateId}
                    className={`card flex cursor-pointer gap-4 p-4 transition ${selected?.candidateId === c.candidateId ? "border-brand-600 ring-2 ring-brand-600" : "hover:border-slate-300"} ${!eligibility?.ok ? "cursor-not-allowed opacity-60" : ""}`}
                  >
                    <input type="radio" name="candidate" className="mt-1 h-4 w-4 accent-brand-700" checked={selected?.candidateId === c.candidateId} onChange={() => setSelected(c)} />
                    {c.imageUrl && <img src={c.imageUrl} alt="" className="h-16 w-16 rounded-lg object-cover" referrerPolicy="no-referrer" />}
                    <div>
                      <div className="font-semibold">{c.name}</div>
                      <div className="text-xs text-slate-400">Candidate #{c.candidateId}</div>
                      {c.description && <p className="mt-1 text-sm text-slate-600">{c.description}</p>}
                    </div>
                  </label>
                ))}
              </fieldset>
              <div className="mt-5">
                <button className="btn-primary" disabled={!selected || !eligibility?.ok || voteFlowBusy} onClick={() => setConfirmOpen(true)}>
                  Review vote
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {phase !== "ACTIVE" && phase !== "FINALIZED" && phase !== "CLOSED" && (
        <Alert kind="info" title="Voting is not available right now">
          {phase === "UPCOMING" && "This election has not opened yet."}
          {phase === "OPEN_NO_SESSION" && "The election is open but no voting session is active at the moment."}
          {phase === "PAUSED" && "Voting has been paused by the election administrator."}
          {phase === "ENDED" && "The voting period has ended."}
          {phase === "DRAFT" && "This election is still being prepared."}
        </Alert>
      )}

      {tx && (
        <section className="card p-5" aria-live="polite">
          <h2 className="text-lg font-semibold">Vote transaction</h2>
          <ol className="mt-4 space-y-2">
            {STEPS.map(([k, label], i) => {
              const done = tx.step === "done" || (stepIndex > i && tx.step !== "error");
              const active = stepIndex === i;
              return (
                <li key={k} className="flex items-center gap-3 text-sm">
                  <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${done ? "bg-emerald-600 text-white" : active ? "bg-brand-700 text-white" : "bg-slate-200 text-slate-500"}`}>
                    {done ? "✓" : active ? <Spinner className="h-3 w-3" /> : i + 1}
                  </span>
                  <span className={done || active ? "text-slate-900" : "text-slate-400"}>{label}</span>
                </li>
              );
            })}
          </ol>
          {tx.hash && (
            <p className="mt-3 text-sm">
              Transaction hash: <TxLink hash={tx.hash} short={false} />
            </p>
          )}
          {tx.step === "backend" && tx.backendProgress?.status === "PENDING" && (
            <p className="mt-2 text-xs text-slate-500">
              Backend sees {tx.backendProgress.confirmations ?? 0} of {tx.backendProgress.required} confirmations…
            </p>
          )}
          {tx.step === "error" && (
            <Alert kind="error" className="mt-4" title="Vote not recorded">
              {tx.error}
            </Alert>
          )}
          {tx.step === "done" && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <div className="font-semibold text-emerald-900">Your vote is confirmed on {config.chainName}.</div>
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                <Field label="Election">
                  #{election.electionId} · {election.title}
                </Field>
                <Field label="Candidate">
                  #{selected?.candidateId} · {selected?.name}
                </Field>
                <Field label="Wallet">
                  <AddressLink address={w.account} short={false} />
                </Field>
                <Field label="Transaction hash">
                  <TxLink hash={tx.hash} />
                </Field>
                <Field label="Block number">
                  <a className="text-brand-700 underline" href={blockUrl(tx.receipt.blockNumber)} target="_blank" rel="noreferrer">
                    {tx.receipt.blockNumber}
                  </a>
                </Field>
                <Field label="Confirmation status">
                  {tx.backend?.status === "CONFIRMED" ? "Confirmed on-chain and verified by EtherVote" : "Confirmed on-chain; EtherVote verification still pending (it will retry automatically)"}
                </Field>
                <Field label="Submission time">{tx.blockTimestamp ? fmtDate(new Date(tx.blockTimestamp * 1000)) : "—"}</Field>
              </dl>
              <p className="mt-3 text-xs text-emerald-900/80">Your vote and wallet address are publicly visible on the blockchain, like every Ethereum transaction.</p>
            </div>
          )}
        </section>
      )}

      {(election.status === "OPEN" || election.status === "PAUSED" || election.status === "CLOSED" || election.status === "FINALIZED") && (
        <Results electionId={election.electionId} status={election.status} refreshKey={tx?.step === "done" ? tx.hash : ""} />
      )}

      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Confirm your vote"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setConfirmOpen(false)}>
              Go back
            </button>
            <button className="btn-primary" onClick={submitVote}>
              Confirm and open MetaMask
            </button>
          </>
        }
      >
        <dl className="space-y-3 text-sm">
          <Field label="Election">
            #{election.electionId} · {election.title}
          </Field>
          <Field label="Session">#{sessionId}</Field>
          <Field label="Your choice">
            <span className="text-base font-semibold">{selected?.name}</span> <span className="text-slate-400">(candidate #{selected?.candidateId})</span>
          </Field>
          <Field label="Wallet">
            <span className="font-mono text-xs">{w.account}</span>
          </Field>
        </dl>
        <Alert kind="warning" className="mt-4">
          You can vote only once in this election and a vote cannot be changed. Your choice will be publicly visible on the blockchain. MetaMask
          will ask you to pay a small network fee.
        </Alert>
      </Modal>
    </div>
  );
}
