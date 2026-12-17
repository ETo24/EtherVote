import { config } from "./config.js";

export const shortAddr = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const shortHash = (h) => (h ? `${h.slice(0, 10)}…${h.slice(-8)}` : "");
export const txUrl = (h) => `${config.explorerUrl}/tx/${h}`;
export const addrUrl = (a) => `${config.explorerUrl}/address/${a}`;
export const blockUrl = (b) => `${config.explorerUrl}/block/${b}`;

export function fmtDate(d, timeZone) {
  if (!d) return "—";
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone, timeZoneName: "short" }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function fmtDuration(ms) {
  if (ms <= 0) return "now";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d) return `${d}d ${h}h ${m}m`;
  if (h) return `${h}h ${m}m ${sec}s`;
  return `${m}m ${sec}s`;
}

export const MODE_LABEL = { OPEN_WALLET: "Open wallet voting", REGISTERED_WALLET: "Registered wallets only" };

/** Phase that voters care about, derived from the on-chain status plus session windows. */
export function votingPhase(election, sessions = [], now = Date.now()) {
  if (!election) return "UNKNOWN";
  const s = election.status;
  if (s === "FINALIZED") return "FINALIZED";
  if (s === "CLOSED") return "CLOSED";
  if (s === "PAUSED") return "PAUSED";
  const end = new Date(election.endTime).getTime();
  if (s === "OPEN") {
    if (now >= end) return "ENDED";
    const live = sessions.some((x) => x.status === "OPEN" && now >= new Date(x.startTime).getTime() && now < new Date(x.endTime).getTime());
    return live ? "ACTIVE" : "OPEN_NO_SESSION";
  }
  if (s === "SCHEDULED") return "UPCOMING";
  return "DRAFT";
}
