import { useState } from "react";
import { isAddress } from "ethers";
import ConfirmButton from "../components/ConfirmButton.jsx";
import { Alert, AddressLink, Loading } from "../components/ui.jsx";
import { useAuth } from "../lib/auth.jsx";
import { readContract } from "../lib/contract.js";
import { useAsync } from "../lib/hooks.js";
import { useTx } from "../lib/tx.jsx";
import { useWallet } from "../lib/wallet.jsx";

async function load() {
  const c = readContract();
  const [owner, pendingOwner, admins] = await Promise.all([c.owner(), c.pendingOwner(), c.getAdmins()]);
  return { owner, pendingOwner, admins };
}

export default function AdminsPage() {
  const auth = useAuth();
  const w = useWallet();
  const tx = useTx();
  const { data, error, loading, reload } = useAsync(load, []);
  const [addr, setAddr] = useState("");
  const [newOwner, setNewOwner] = useState("");
  if (loading && !data) return <Loading />;
  if (error) return <Alert kind="error">{error.message}</Alert>;
  const isOwner = w.account && data.owner.toLowerCase() === w.account.toLowerCase();
  const isPending = w.account && data.pendingOwner.toLowerCase() === w.account.toLowerCase();
  const run = async (label, fn) => {
    if (await tx.run(label, fn)) reload();
  };

  return (
    <div className="max-w-3xl space-y-5">
      <h1 className="text-2xl font-bold">Administrators</h1>
      <p className="text-sm text-slate-500">Read directly from the smart contract. The owner can appoint additional administrators. Removing an administrator on-chain also revokes their admin console access.</p>
      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Owner</h2>
        <AddressLink address={data.owner} short={false} /> {isOwner && <span className="ml-2 rounded bg-emerald-100 px-1.5 text-xs text-emerald-800">you</span>}
        {data.pendingOwner !== "0x0000000000000000000000000000000000000000" && <Alert kind="info">Ownership transfer pending to <span className="font-mono">{data.pendingOwner}</span>. That wallet must accept it.</Alert>}
        {isPending && <button className="btn-primary" onClick={() => run("Accept ownership", (c) => c.acceptOwnership())}>Accept ownership</button>}
      </section>
      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Additional administrators ({data.admins.length})</h2>
        {data.admins.length === 0 && <p className="text-sm text-slate-500">None. Only the owner can administer elections.</p>}
        <ul className="divide-y divide-slate-100">
          {data.admins.map((a) => (
            <li key={a} className="flex items-center justify-between py-2">
              <AddressLink address={a} short={false} />
              {isOwner && <ConfirmButton className="btn-secondary btn-sm" danger label="Remove" message={`Remove ${a} as administrator?`} onConfirm={() => run(`Remove admin ${a}`, (c) => c.removeAdmin(a))} />}
            </li>
          ))}
        </ul>
        {isOwner ? (
          <div className="flex flex-wrap gap-2">
            <input className="input max-w-md font-mono" placeholder="0x… wallet address" value={addr} onChange={(e) => setAddr(e.target.value.trim())} aria-label="New admin address" />
            <ConfirmButton className="btn-primary" label="Add administrator" disabled={!isAddress(addr)} message={`Grant administrator rights to ${addr}? They will be able to manage all elections and submit commitments.`} onConfirm={() => run(`Add admin ${addr}`, (c) => c.addAdmin(addr))} />
          </div>
        ) : (
          <p className="text-xs text-slate-500">Only the owner can add or remove administrators.</p>
        )}
      </section>
      {isOwner && (
        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">Transfer ownership (two-step)</h2>
          <p className="text-sm text-slate-600">Nominate a new owner. Nothing changes until the nominated wallet signs "Accept ownership" from this page.</p>
          <div className="flex flex-wrap gap-2">
            <input className="input max-w-md font-mono" placeholder="0x… new owner" value={newOwner} onChange={(e) => setNewOwner(e.target.value.trim())} aria-label="New owner address" />
            <ConfirmButton className="btn-danger" danger label="Nominate new owner" disabled={!isAddress(newOwner)} message={`Nominate ${newOwner} as the new owner?`} onConfirm={() => run("Nominate new owner", (c) => c.transferOwnership(newOwner))} />
          </div>
        </section>
      )}
      <p className="text-xs text-slate-400">Signed in as {auth.session.address}.</p>
    </div>
  );
}
