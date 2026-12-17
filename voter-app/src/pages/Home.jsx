import { Link } from "react-router-dom";
import ElectionCard from "../components/ElectionCard.jsx";
import { Alert, EmptyState, Loading } from "../components/ui.jsx";
import { api } from "../lib/api.js";
import { config, isTestnet } from "../lib/config.js";
import { votingPhase } from "../lib/format.js";
import { useAsync, useNow } from "../lib/hooks.js";
import { useWallet } from "../lib/wallet.jsx";

const STEPS = [
  ["Connect MetaMask", "Your wallet is your identity. EtherVote never asks for passwords, seed phrases or private keys."],
  ["Choose an election", "Browse open, upcoming and closed elections. Each one shows its schedule and who may vote."],
  ["Confirm and sign", "Pick one candidate, review your choice, then approve the transaction in MetaMask."],
  ["Verified on-chain", "The smart contract records one vote per wallet per election. The result is publicly verifiable."],
];

function Section({ title, items, now, empty }) {
  return (
    <section className="mt-10">
      <div className="mb-4 flex items-end justify-between">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        <Link to="/elections" className="text-sm font-medium text-brand-700 hover:underline">
          View all
        </Link>
      </div>
      {items.length ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((e) => (
            <ElectionCard key={e.electionId} e={e} now={now} />
          ))}
        </div>
      ) : (
        <EmptyState title={empty} />
      )}
    </section>
  );
}

export default function Home() {
  const w = useWallet();
  const now = useNow(1000);
  const { data, error, loading } = useAsync(() => api("/elections"), []);
  const list = data?.elections || [];
  const active = list.filter((e) => ["ACTIVE", "OPEN_NO_SESSION", "PAUSED"].includes(votingPhase(e, e.sessions, now)));
  const upcoming = list.filter((e) => votingPhase(e, e.sessions, now) === "UPCOMING");
  const closed = list.filter((e) => ["CLOSED", "FINALIZED", "ENDED"].includes(votingPhase(e, e.sessions, now))).slice(0, 3);

  return (
    <div>
      <section className="overflow-hidden rounded-2xl bg-gradient-to-br from-brand-900 via-brand-800 to-brand-700 px-6 py-12 text-white sm:px-10">
        <div className="max-w-2xl">
          <p className="text-sm font-medium uppercase tracking-wider text-brand-100">Blockchain voting</p>
          <h1 className="mt-2 text-3xl font-bold leading-tight sm:text-4xl">Transparent elections you can verify yourself.</h1>
          <p className="mt-4 text-brand-100">
            EtherVote records every vote through an Ethereum smart contract that enforces one vote per wallet per election, and anchors SHA-256
            fingerprints of its off-chain records on-chain so tampering can be detected.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {!w.account ? (
              <button className="btn bg-white text-brand-900 hover:bg-brand-50" onClick={w.connect}>
                Connect MetaMask
              </button>
            ) : (
              <Link to="/elections" className="btn bg-white text-brand-900 hover:bg-brand-50">
                Browse elections
              </Link>
            )}
            <Link to="/about" className="btn border border-white/40 text-white hover:bg-white/10">
              How it works
            </Link>
          </div>
        </div>
      </section>

      <section className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(([t, d], i) => (
          <div key={t} className="card p-5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-800">{i + 1}</div>
            <h3 className="mt-3 font-semibold">{t}</h3>
            <p className="mt-1 text-sm text-slate-600">{d}</p>
          </div>
        ))}
      </section>

      <section className="card mt-6 grid gap-4 p-5 text-sm sm:grid-cols-3">
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500">Supported network</div>
          <div className="mt-1 font-medium">
            {config.chainName} (chain ID {config.chainId})
          </div>
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500">Wallet</div>
          <div className="mt-1 font-medium">MetaMask (browser extension or mobile app browser)</div>
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500">Transaction fees</div>
          <div className="mt-1 font-medium">{isTestnet ? `Paid in free test ${config.nativeSymbol} from a faucet` : `Paid in ${config.nativeSymbol}`}</div>
        </div>
      </section>

      {loading && !data ? (
        <Loading label="Loading elections…" />
      ) : error ? (
        <Alert kind="error" className="mt-10" title="Could not load elections">
          {error.message}
        </Alert>
      ) : (
        <>
          <Section title="Current voting" items={active} now={now} empty="No election is open right now." />
          <Section title="Upcoming elections" items={upcoming} now={now} empty="No upcoming elections are scheduled." />
          <Section title="Recently closed" items={closed} now={now} empty="No closed elections yet." />
        </>
      )}
    </div>
  );
}
