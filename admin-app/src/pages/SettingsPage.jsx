import { Alert, Field, Loading } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { config } from "../lib/config.js";
import { fmtDate } from "../lib/format.js";
import { useAsync } from "../lib/hooks.js";

export default function SettingsPage() {
  const health = useAsync(() => api("/health").catch((e) => ({ ok: false, error: e.message })), []);
  const backendCfg = useAsync(() => api("/config"), []);
  const mismatch = backendCfg.data && (backendCfg.data.chainId !== config.chainId || (backendCfg.data.contractAddress || "").toLowerCase() !== config.contractAddress.toLowerCase());
  return (
    <div className="max-w-3xl space-y-5">
      <h1 className="text-2xl font-bold">Network & system</h1>
      {mismatch && <Alert kind="error" title="Configuration mismatch">The admin app and the backend point to different chains or contracts. Check VITE_CONTRACT_ADDRESS / VITE_CHAIN_ID and the backend's CONTRACT_ADDRESS / CHAIN_ID.</Alert>}
      <section className="card p-5">
        <h2 className="mb-3 font-semibold">This admin app</h2>
        <dl className="grid gap-3 sm:grid-cols-2">
          <Field label="Network">{config.chainName} (chain {config.chainId})</Field>
          <Field label="Contract"><span className="mono">{config.contractAddress || "not set"}</span></Field>
          <Field label="Public RPC">{config.rpcUrl}</Field>
          <Field label="API">{config.apiUrl}</Field>
          <Field label="Block explorer">{config.explorerUrl}</Field>
          <Field label="Required confirmations">{config.minConfirmations}</Field>
        </dl>
      </section>
      <section className="card p-5">
        <h2 className="mb-3 font-semibold">Backend health</h2>
        {health.loading && !health.data ? <Loading /> : (
          <dl className="grid gap-3 sm:grid-cols-2">
            <Field label="Status">{health.data.ok ? "✓ healthy" : `✕ unhealthy ${health.data.error || ""}`}</Field>
            <Field label="Database">{health.data.db || "—"}</Field>
            <Field label="RPC chain id">{health.data.chain?.rpcChainId ?? health.data.chain?.error ?? "—"}</Field>
            <Field label="Latest block">{health.data.chain?.latestBlock ?? "—"}</Field>
            <Field label="Synced to block">{health.data.sync?.lastBlock ?? "—"}</Field>
            <Field label="Last sync">{fmtDate(health.data.sync?.lastSyncAt)}</Field>
          </dl>
        )}
      </section>
    </div>
  );
}
