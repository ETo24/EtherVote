import { useState } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { NetworkBanner, WalletButton } from "./components/WalletBar.jsx";
import { config, contractConfigured, isTestnet } from "./lib/config.js";
import Home from "./pages/Home.jsx";
import Elections from "./pages/Elections.jsx";
import ElectionPage from "./pages/ElectionPage.jsx";
import History from "./pages/History.jsx";
import About from "./pages/About.jsx";

const nav = [
  { to: "/", label: "Home", end: true },
  { to: "/elections", label: "Elections" },
  { to: "/history", label: "My votes" },
  { to: "/about", label: "How it works" },
];

export default function App() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-screen flex-col">
      {isTestnet && (
        <div className="bg-slate-900 px-4 py-1.5 text-center text-xs text-slate-200">
          Test network ({config.chainName}). Votes here are for demonstration and testing, not a production election.
        </div>
      )}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <NavLink to="/" className="flex items-center gap-2 font-semibold text-brand-900">
            <img src="/favicon.svg" alt="" className="h-7 w-7" />
            <span>EtherVote</span>
          </NavLink>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `rounded-md px-3 py-2 text-sm font-medium ${isActive ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:text-slate-900"}`}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <WalletButton />
            <button className="btn-secondary md:hidden" onClick={() => setOpen((o) => !o)} aria-label="Menu" aria-expanded={open}>
              ☰
            </button>
          </div>
        </div>
        {open && (
          <nav className="border-t border-slate-200 px-4 py-2 md:hidden" aria-label="Mobile">
            {nav.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setOpen(false)} className="block rounded-md px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                {n.label}
              </NavLink>
            ))}
          </nav>
        )}
        <NetworkBanner />
      </header>
      {!contractConfigured && (
        <div className="bg-red-50 px-4 py-2 text-center text-sm text-red-900">The contract address is not configured for this deployment (VITE_CONTRACT_ADDRESS).</div>
      )}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/elections" element={<Elections />} />
          <Route path="/elections/:id" element={<ElectionPage />} />
          <Route path="/history" element={<History />} />
          <Route path="/about" element={<About />} />
          <Route path="*" element={<div className="py-20 text-center text-slate-500">Page not found.</div>} />
        </Routes>
      </main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:justify-between">
          <span>EtherVote 2.0 · Votes are public blockchain transactions on {config.chainName}.</span>
          <span>
            Contract:{" "}
            {contractConfigured ? (
              <a className="break-all font-mono underline" href={`${config.explorerUrl}/address/${config.contractAddress}`} target="_blank" rel="noreferrer">
                {config.contractAddress}
              </a>
            ) : (
              "not configured"
            )}
          </span>
        </div>
      </footer>
    </div>
  );
}
