import { config } from "../lib/config.js";
import { shortAddr } from "../lib/format.js";
import { useWallet } from "../lib/wallet.jsx";

export function WalletButton() {
  const w = useWallet();
  if (!w.account) {
    return (
      <button className="btn-primary" onClick={w.connect} disabled={w.connecting}>
        {w.connecting ? "Connecting…" : "Connect MetaMask"}
      </button>
    );
  }
  return (
    <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm">
      <span className={`h-2 w-2 rounded-full ${w.wrongNetwork ? "bg-amber-500" : "bg-emerald-500"}`} aria-hidden />
      <span className="font-mono" title={w.account}>
        {shortAddr(w.account)}
      </span>
    </div>
  );
}

export function NetworkBanner() {
  const w = useWallet();
  return (
    <>
      {w.wrongNetwork && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
          MetaMask is on chain {w.chainId}. EtherVote uses <strong>{config.chainName}</strong> (chain {config.chainId}).{" "}
          <button className="font-semibold underline" onClick={w.switchNetwork}>
            Switch network
          </button>
        </div>
      )}
      {w.error && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-center text-sm text-red-900">
          {w.error}{" "}
          <button className="ml-2 underline" onClick={() => w.setError(null)}>
            Dismiss
          </button>
        </div>
      )}
    </>
  );
}
