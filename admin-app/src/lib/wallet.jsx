/**
 * MetaMask wallet integration (EIP-1193). EtherVote never asks for passwords, seed phrases or
 * private keys, and has no built-in or custodial wallet: every signature happens in MetaMask.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { BrowserProvider } from "ethers";
import { chainIdHex, config } from "./config.js";

const WalletContext = createContext(null);

function getEthereum() {
  if (typeof window === "undefined") return null;
  const eth = window.ethereum;
  if (!eth) return null;
  // Prefer MetaMask when several wallet extensions inject providers.
  if (Array.isArray(eth.providers)) return eth.providers.find((p) => p.isMetaMask) || eth.providers[0];
  return eth;
}

export function WalletProvider({ children }) {
  const [account, setAccount] = useState(null);
  const [chainId, setChainId] = useState(null);
  const [error, setError] = useState(null);
  const [connecting, setConnecting] = useState(false);
  const ethereum = getEthereum();

  useEffect(() => {
    if (!ethereum) return;
    let alive = true;
    ethereum.request({ method: "eth_accounts" }).then((a) => alive && setAccount(a[0] || null)).catch(() => {});
    ethereum.request({ method: "eth_chainId" }).then((c) => alive && setChainId(parseInt(c, 16))).catch(() => {});
    const onAccounts = (a) => setAccount(a[0] || null);
    const onChain = (c) => setChainId(parseInt(c, 16));
    ethereum.on?.("accountsChanged", onAccounts);
    ethereum.on?.("chainChanged", onChain);
    return () => {
      alive = false;
      ethereum.removeListener?.("accountsChanged", onAccounts);
      ethereum.removeListener?.("chainChanged", onChain);
    };
  }, [ethereum]);

  const connect = useCallback(async () => {
    setError(null);
    if (!ethereum) {
      setError("MetaMask was not detected. Install the MetaMask browser extension (or open this site in the MetaMask mobile browser).");
      return null;
    }
    setConnecting(true);
    try {
      const accounts = await ethereum.request({ method: "eth_requestAccounts" });
      setAccount(accounts[0] || null);
      const c = await ethereum.request({ method: "eth_chainId" });
      setChainId(parseInt(c, 16));
      return accounts[0];
    } catch (err) {
      setError(err.code === 4001 ? "Connection request was rejected in MetaMask." : err.message);
      return null;
    } finally {
      setConnecting(false);
    }
  }, [ethereum]);

  const switchNetwork = useCallback(async () => {
    if (!ethereum) return;
    setError(null);
    try {
      await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: chainIdHex }] });
    } catch (err) {
      if (err.code === 4902 || err?.data?.originalError?.code === 4902) {
        try {
          await ethereum.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: chainIdHex,
                chainName: config.chainName,
                nativeCurrency: { name: config.nativeSymbol, symbol: config.nativeSymbol, decimals: 18 },
                rpcUrls: [config.rpcUrl],
                blockExplorerUrls: [config.explorerUrl],
              },
            ],
          });
        } catch (e2) {
          setError(e2.message);
        }
      } else if (err.code === 4001) {
        setError("Network switch was rejected in MetaMask.");
      } else {
        setError(err.message);
      }
    }
  }, [ethereum]);

  const getSigner = useCallback(async () => {
    if (!ethereum) throw new Error("MetaMask is not available");
    const provider = new BrowserProvider(ethereum, "any");
    const net = await provider.getNetwork();
    if (Number(net.chainId) !== config.chainId) throw new Error(`Switch MetaMask to ${config.chainName} first.`);
    return provider.getSigner();
  }, [ethereum]);

  const value = useMemo(
    () => ({
      hasMetaMask: !!ethereum,
      account,
      chainId,
      wrongNetwork: !!account && chainId !== null && chainId !== config.chainId,
      connecting,
      error,
      setError,
      connect,
      switchNetwork,
      getSigner,
    }),
    [ethereum, account, chainId, connecting, error, connect, switchNetwork, getSigner]
  );
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside WalletProvider");
  return ctx;
}
