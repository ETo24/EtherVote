import { useState } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { NetworkBanner } from "./components/WalletBar.jsx";
import { useAuth } from "./lib/auth.jsx";
import { config, contractConfigured, isTestnet } from "./lib/config.js";
import { shortAddr } from "./lib/format.js";
import SignIn from "./pages/SignIn.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import ElectionsList from "./pages/ElectionsList.jsx";
import CreateElection from "./pages/CreateElection.jsx";
import ElectionDetail from "./pages/ElectionDetail.jsx";
import SessionsPage from "./pages/SessionsPage.jsx";
import SessionMonitor from "./pages/SessionMonitor.jsx";
import IntegrityPage from "./pages/IntegrityPage.jsx";
import SimulationPage from "./pages/SimulationPage.jsx";
import TransactionsPage from "./pages/TransactionsPage.jsx";
import ActivityPage from "./pages/ActivityPage.jsx";
import AdminsPage from "./pages/AdminsPage.jsx";
import SettingsPage from "./pages/SettingsPage.jsx";

const NAV = [
  ["/", "Dashboard", true],
  ["/elections", "Elections"],
  ["/sessions", "Voting sessions"],
  ["/integrity", "Integrity monitor"],
  ["/simulation", "Tampering simulation"],
  ["/transactions", "Transactions"],
  ["/activity", "Activity log"],
  ["/admins", "Administrators"],
  ["/settings", "Network & system"],
];

export default function App() {
  const auth = useAuth();
  const [menu, setMenu] = useState(false);
  if (!auth.session) return <SignIn />;
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <aside className={`${menu ? "block" : "hidden"} w-full shrink-0 bg-slate-900 text-slate-200 lg:block lg:min-h-screen lg:w-64`}>
        <div className="hidden items-center gap-2 px-5 py-5 font-semibold text-white lg:flex">
          <img src="/favicon.svg" alt="" className="h-7 w-7" /> EtherVote Admin
        </div>
        <nav className="space-y-0.5 px-3 pb-4" aria-label="Admin">
          {NAV.map(([to, label, end]) => (
            <NavLink key={to} to={to} end={end} onClick={() => setMenu(false)} className={({ isActive }) => `block rounded-md px-3 py-2 text-sm ${isActive ? "bg-slate-700 font-medium text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white"}`}>
              {label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-3 px-4 py-3 lg:px-8">
            <div className="flex items-center gap-2">
              <button className="btn-secondary btn-sm lg:hidden" onClick={() => setMenu((m) => !m)} aria-label="Menu" aria-expanded={menu}>
                ☰
              </button>
              <span className="font-semibold lg:hidden">EtherVote Admin</span>
              <span className="hidden text-sm text-slate-500 sm:inline">
                {config.chainName} {isTestnet && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">testnet</span>}
              </span>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-xs" title={auth.session.address}>
                {shortAddr(auth.session.address)} {auth.isOwner ? "· owner" : "· admin"}
              </span>
              <button className="btn-secondary btn-sm" onClick={auth.signOut}>
                Sign out
              </button>
            </div>
          </div>
          <NetworkBanner />
          {!contractConfigured && <div className="bg-red-50 px-4 py-2 text-sm text-red-900">VITE_CONTRACT_ADDRESS is not configured.</div>}
        </header>
        <main className="flex-1 px-4 py-6 lg:px-8">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/elections" element={<ElectionsList />} />
            <Route path="/elections/new" element={<CreateElection />} />
            <Route path="/elections/:id" element={<ElectionDetail />} />
            <Route path="/sessions" element={<SessionsPage />} />
            <Route path="/sessions/:id" element={<SessionMonitor />} />
            <Route path="/integrity" element={<IntegrityPage />} />
            <Route path="/simulation" element={<SimulationPage />} />
            <Route path="/simulation/:id" element={<SimulationPage />} />
            <Route path="/transactions" element={<TransactionsPage />} />
            <Route path="/activity" element={<ActivityPage />} />
            <Route path="/admins" element={<AdminsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<div className="py-20 text-center text-slate-500">Page not found.</div>} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
