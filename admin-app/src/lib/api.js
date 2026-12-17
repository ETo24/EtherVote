import { config } from "./config.js";

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

let authToken = null;
export function setAuthToken(t) {
  authToken = t;
}

// Called when the backend rejects the admin session (expired, or the wallet lost its admin role on-chain).
let onAuthRejected = null;
export function setOnAuthRejected(fn) {
  onAuthRejected = fn;
}

export async function api(path, { method = "GET", body, raw = false, signal } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  let res;
  try {
    res = await fetch(`${config.apiUrl}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new ApiError(0, "Cannot reach the EtherVote API. Check your connection or try again shortly.");
  }
  if (raw && (res.status === 401 || res.status === 403) && authToken && path.startsWith("/admin")) onAuthRejected?.();
  if (raw) {
    if (!res.ok) throw new ApiError(res.status, `Request failed (${res.status})`);
    return res;
  }
  if ((res.status === 401 || res.status === 403) && authToken && path.startsWith("/admin")) onAuthRejected?.();
  const data = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 202) throw new ApiError(res.status, data.error || `Request failed (${res.status})`, data.details);
  return data;
}

/** Ask the backend to independently verify a transaction; polls until it is CONFIRMED or FAILED. */
export async function confirmWithBackend(txHash, { timeoutMs = 240_000, intervalMs = 4000, onUpdate } = {}) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    try {
      last = await api("/tx/confirm", { method: "POST", body: { txHash } });
      onUpdate?.(last);
      if (last.status === "CONFIRMED" || last.status === "FAILED") return last;
    } catch (err) {
      if (err.status && err.status < 500 && err.status !== 404 && err.status !== 429) throw err;
      onUpdate?.({ status: "RETRYING", error: err.message });
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return last || { status: "PENDING" };
}
