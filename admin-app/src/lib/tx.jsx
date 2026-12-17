/**
 * Runs one or more MetaMask transactions with a visible progress dialog.
 * For each step: build/send the transaction -> wait for confirmations -> ask the backend to verify
 * the receipt and events independently (the backend never trusts the browser's claim).
 */
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { Alert, Modal, Spinner, TxLink } from "../components/ui.jsx";
import { confirmWithBackend } from "./api.js";
import { config } from "./config.js";
import { explainError, writeContract } from "./contract.js";
import { useWallet } from "./wallet.jsx";

const TxContext = createContext(null);

export function TxProvider({ children }) {
  const w = useWallet();
  const [job, setJob] = useState(null); // { title, steps: [{label, state, hash, error, detail}], done, ok }
  const resolver = useRef(null);

  const update = (i, patch) => setJob((j) => ({ ...j, steps: j.steps.map((s, k) => (k === i ? { ...s, ...patch } : s)) }));

  const runSteps = useCallback(
    async (title, steps) => {
      setJob({ title, steps: steps.map((s) => ({ label: s.label, state: "waiting" })), done: false, ok: false });
      const results = [];
      let signer;
      try {
        signer = await w.getSigner();
      } catch (err) {
        setJob((j) => ({ ...j, done: true, ok: false, error: explainError(err) }));
        return { ok: false, results };
      }
      const contract = writeContract(signer);
      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        try {
          update(i, { state: "signing" });
          const tx = await step.action(contract, results);
          if (!tx) {
            update(i, { state: "skipped" });
            results.push(null);
            continue;
          }
          update(i, { state: "mining", hash: tx.hash });
          const receipt = await tx.wait(config.minConfirmations);
          if (!receipt || receipt.status !== 1) throw new Error("Transaction failed on-chain.");
          update(i, { state: "verifying" });
          const backend = await confirmWithBackend(tx.hash);
          if (backend.status !== "CONFIRMED") update(i, { detail: "Confirmed on-chain; backend verification still pending (it will sync automatically)." });
          const r = { hash: tx.hash, receipt, backend };
          results.push(r);
          await step.onConfirmed?.(r, results);
          update(i, { state: "done" });
        } catch (err) {
          update(i, { state: "error", error: explainError(err) });
          setJob((j) => ({ ...j, done: true, ok: false }));
          return { ok: false, results };
        }
      }
      setJob((j) => ({ ...j, done: true, ok: true }));
      return { ok: true, results };
    },
    [w]
  );

  const run = useCallback(async (title, action) => {
    const r = await runSteps(title, [{ label: title, action }]);
    return r.ok ? r.results[0] : null;
  }, [runSteps]);

  const close = () => {
    setJob(null);
    resolver.current?.();
  };

  const icons = { waiting: "○", skipped: "–", done: "✓", error: "✕" };
  return (
    <TxContext.Provider value={{ run, runSteps, busy: !!job && !job.done }}>
      {children}
      <Modal
        open={!!job}
        title={job?.title || ""}
        onClose={job?.done ? close : undefined}
        footer={job?.done ? <button className="btn-primary" onClick={close}>Close</button> : <span className="text-xs text-slate-500">Keep this tab open until all steps finish.</span>}
      >
        {job && (
          <div className="space-y-3">
            {job.error && <Alert kind="error">{job.error}</Alert>}
            <ol className="space-y-3">
              {job.steps.map((s, i) => (
                <li key={i} className="rounded-lg border border-slate-200 p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${s.state === "done" ? "bg-emerald-600 text-white" : s.state === "error" ? "bg-red-600 text-white" : ["signing", "mining", "verifying"].includes(s.state) ? "bg-brand-700 text-white" : "bg-slate-200 text-slate-500"}`}>
                      {["signing", "mining", "verifying"].includes(s.state) ? <Spinner className="h-3 w-3" /> : icons[s.state] || i + 1}
                    </span>
                    <span className="font-medium">{s.label}</span>
                  </div>
                  <div className="mt-1 pl-8 text-xs text-slate-600">
                    {s.state === "signing" && "Approve the transaction in MetaMask…"}
                    {s.state === "mining" && `Waiting for ${config.minConfirmations} confirmation(s)…`}
                    {s.state === "verifying" && "Backend is verifying the transaction receipt and events…"}
                    {s.state === "done" && "Confirmed on-chain and recorded."}
                    {s.state === "skipped" && "Nothing to do."}
                    {s.state === "error" && <span className="text-red-700">{s.error}</span>}
                    {s.hash && (
                      <div className="mt-1">
                        Tx: <TxLink hash={s.hash} />
                      </div>
                    )}
                    {s.detail && <div className="mt-1 text-amber-700">{s.detail}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </Modal>
    </TxContext.Provider>
  );
}

export function useTx() {
  return useContext(TxContext);
}
