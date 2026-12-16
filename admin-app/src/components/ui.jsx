import { useEffect } from "react";
import { addrUrl, fmtDuration, shortAddr, shortHash, txUrl } from "../lib/format.js";

const STATUS_STYLES = {
  DRAFT: "bg-slate-100 text-slate-700 ring-slate-300",
  SCHEDULED: "bg-sky-50 text-sky-800 ring-sky-200",
  UPCOMING: "bg-sky-50 text-sky-800 ring-sky-200",
  OPEN: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  ACTIVE: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  OPEN_NO_SESSION: "bg-amber-50 text-amber-800 ring-amber-200",
  PAUSED: "bg-amber-50 text-amber-800 ring-amber-200",
  ENDED: "bg-slate-100 text-slate-700 ring-slate-300",
  CLOSED: "bg-slate-200 text-slate-800 ring-slate-300",
  FINALIZED: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  CONFIRMED: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  PENDING: "bg-amber-50 text-amber-800 ring-amber-200",
  FAILED: "bg-red-50 text-red-800 ring-red-200",
  INTEGRITY_VERIFIED: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  TAMPERING_DETECTED: "bg-red-50 text-red-800 ring-red-200",
  NO_COMMITMENT_FOUND: "bg-slate-100 text-slate-700 ring-slate-300",
  VERIFICATION_PENDING: "bg-amber-50 text-amber-800 ring-amber-200",
  VERIFICATION_ERROR: "bg-orange-50 text-orange-800 ring-orange-200",
  ANCHORED: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  PREPARED: "bg-amber-50 text-amber-800 ring-amber-200",
};
const LABELS = { OPEN_NO_SESSION: "OPEN · NO ACTIVE SESSION", ACTIVE: "VOTING ACTIVE", UPCOMING: "UPCOMING" };

export function StatusBadge({ status, className = "" }) {
  if (!status) return null;
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${STATUS_STYLES[status] || STATUS_STYLES.DRAFT} ${className}`}>
      {(LABELS[status] || status).replaceAll("_", " ")}
    </span>
  );
}

export function Spinner({ className = "h-4 w-4" }) {
  return <span className={`inline-block animate-spin rounded-full border-2 border-current border-r-transparent ${className}`} role="status" aria-label="Loading" />;
}

export function Loading({ label = "Loading…" }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-slate-500">
      <Spinner className="h-5 w-5" /> {label}
    </div>
  );
}

export function Alert({ kind = "info", title, children, className = "" }) {
  const styles = {
    info: "border-sky-200 bg-sky-50 text-sky-900",
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
    warning: "border-amber-200 bg-amber-50 text-amber-900",
    error: "border-red-200 bg-red-50 text-red-900",
  };
  return (
    <div className={`rounded-lg border p-4 text-sm ${styles[kind]} ${className}`} role={kind === "error" ? "alert" : "status"}>
      {title && <div className="mb-1 font-semibold">{title}</div>}
      {children}
    </div>
  );
}

export function EmptyState({ title, children }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <div className="font-medium text-slate-800">{title}</div>
      {children && <div className="mt-1 text-sm text-slate-500">{children}</div>}
    </div>
  );
}

export function TxLink({ hash, short = true }) {
  if (!hash) return <span className="text-slate-400">—</span>;
  return (
    <a href={txUrl(hash)} target="_blank" rel="noreferrer" className="mono text-brand-700 underline decoration-dotted hover:text-brand-900">
      {short ? shortHash(hash) : hash}
    </a>
  );
}

export function AddressLink({ address, short = true }) {
  if (!address) return <span className="text-slate-400">—</span>;
  return (
    <a href={addrUrl(address)} target="_blank" rel="noreferrer" className="mono text-brand-700 underline decoration-dotted hover:text-brand-900">
      {short ? shortAddr(address) : address}
    </a>
  );
}

export function Countdown({ to, now, prefix }) {
  const ms = new Date(to).getTime() - now;
  return (
    <span className="tabular-nums">
      {prefix} {fmtDuration(ms)}
    </span>
  );
}

export function Modal({ open, onClose, title, children, footer, wide = false }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white shadow-xl sm:rounded-2xl ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold">{title}</h2>
          {onClose && (
            <button onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Close">
              ✕
            </button>
          )}
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Stat({ label, value, hint }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function Field({ label, children }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children}</dd>
    </div>
  );
}
