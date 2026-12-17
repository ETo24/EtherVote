/**
 * Administrator sign-in with MetaMask (Sign-In With Ethereum, EIP-4361).
 * No passwords and no JWTs: the backend verifies the signature, consumes the one-time nonce,
 * checks isAdmin() on the smart contract and returns an opaque session token kept in sessionStorage.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, setAuthToken, setOnAuthRejected } from "./api.js";
import { config } from "./config.js";
import { explainError, readContract } from "./contract.js";
import { useWallet } from "./wallet.jsx";

const AuthContext = createContext(null);
const KEY = "ethervote.admin.session";

function buildMessage({ address, nonce, issuedAt, expiresAt }) {
  return [
    `${window.location.host} wants you to sign in with your Ethereum account:`,
    address,
    "",
    "Sign in to the EtherVote administrator console. This request does not trigger a blockchain transaction or cost any fees.",
    "",
    `URI: ${window.location.origin}`,
    "Version: 1",
    `Chain ID: ${config.chainId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
    `Expiration Time: ${expiresAt}`,
  ].join("\n");
}

export function AuthProvider({ children }) {
  const w = useWallet();
  const [session, setSession] = useState(() => {
    try {
      const s = JSON.parse(sessionStorage.getItem(KEY) || "null");
      if (s && new Date(s.expiresAt) > new Date()) {
        setAuthToken(s.token);
        return s;
      }
    } catch {
      /* ignore */
    }
    return null;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [role, setRole] = useState(null);

  const signOut = useCallback(async () => {
    try {
      if (session) await api("/auth/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    sessionStorage.removeItem(KEY);
    setAuthToken(null);
    setSession(null);
    setRole(null);
  }, [session]);

  // Switching MetaMask accounts ends the session for the previous wallet.
  useEffect(() => {
    if (session && w.account && w.account.toLowerCase() !== session.address.toLowerCase()) signOut();
  }, [w.account, session, signOut]);

  // Any admin request rejected with 401/403 (session expired, or admin rights removed on-chain) signs out.
  useEffect(() => {
    setOnAuthRejected(() => {
      signOut();
      setError("Your administrator session ended or this wallet is no longer an administrator. Sign in again.");
    });
    return () => setOnAuthRejected(null);
  }, [signOut]);

  useEffect(() => {
    if (!session) return;
    api("/admin/me")
      .then(setRole)
      .catch((err) => {
        if (err.status === 401 || err.status === 403) signOut();
      });
  }, [session, signOut]);

  const signIn = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const account = w.account || (await w.connect());
      if (!account) throw new Error("Connect MetaMask first.");
      if (w.wrongNetwork) throw new Error(`Switch MetaMask to ${config.chainName} first.`);
      const isAdmin = await readContract().isAdmin(account);
      if (!isAdmin) throw new Error("This wallet is not an administrator on the EtherVote contract.");
      const { nonce } = await api("/auth/nonce");
      const signer = await w.getSigner();
      const address = await signer.getAddress();
      const now = new Date();
      const message = buildMessage({ address, nonce, issuedAt: now.toISOString(), expiresAt: new Date(now.getTime() + 5 * 60_000).toISOString() });
      const signature = await signer.signMessage(message);
      const res = await api("/auth/login", { method: "POST", body: { message, signature } });
      const s = { token: res.token, address: res.address, expiresAt: res.expiresAt };
      sessionStorage.setItem(KEY, JSON.stringify(s));
      setAuthToken(s.token);
      setSession(s);
    } catch (err) {
      setError(explainError(err));
    } finally {
      setBusy(false);
    }
  }, [w]);

  const value = useMemo(() => ({ session, role, busy, error, signIn, signOut, isOwner: !!role?.isOwner }), [session, role, busy, error, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
