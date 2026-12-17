import { Alert } from "../components/ui.jsx";
import { NetworkBanner } from "../components/WalletBar.jsx";
import { useAuth } from "../lib/auth.jsx";
import { config } from "../lib/config.js";
import { useWallet } from "../lib/wallet.jsx";

export default function SignIn() {
  const w = useWallet();
  const auth = useAuth();
  return (
    <div className="flex min-h-screen flex-col">
      <NetworkBanner />
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="card w-full max-w-md p-8">
          <div className="flex items-center gap-3">
            <img src="/favicon.svg" alt="" className="h-10 w-10" />
            <div>
              <h1 className="text-xl font-bold">EtherVote Admin</h1>
              <p className="text-sm text-slate-500">Administrator console</p>
            </div>
          </div>
          <p className="mt-6 text-sm text-slate-600">
            Sign in with the administrator MetaMask wallet. Access is granted only if the smart contract lists the wallet as its owner or an
            administrator. Signing in costs nothing and never asks for your seed phrase or private key.
          </p>
          <ol className="mt-4 space-y-1 text-sm text-slate-600">
            <li>1. Connect MetaMask {w.account && <span className="text-emerald-700">✓ {w.account.slice(0, 8)}…</span>}</li>
            <li>2. Use {config.chainName} {w.account && !w.wrongNetwork && <span className="text-emerald-700">✓</span>}</li>
            <li>3. Sign a one-time login message</li>
          </ol>
          {!w.hasMetaMask && (
            <Alert kind="warning" className="mt-4">
              MetaMask was not detected in this browser. Install the MetaMask extension, then reload this page.
            </Alert>
          )}
          {auth.error && (
            <Alert kind="error" className="mt-4">
              {auth.error}
            </Alert>
          )}
          <div className="mt-6 flex flex-col gap-2">
            {!w.account ? (
              <button className="btn-primary" onClick={w.connect} disabled={!w.hasMetaMask || w.connecting}>
                Connect MetaMask
              </button>
            ) : w.wrongNetwork ? (
              <button className="btn-primary" onClick={w.switchNetwork}>
                Switch to {config.chainName}
              </button>
            ) : (
              <button className="btn-primary" onClick={auth.signIn} disabled={auth.busy}>
                {auth.busy ? "Waiting for signature…" : "Sign in with wallet"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
