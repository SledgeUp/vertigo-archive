"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  createWalletClient,
  custom,
  type Address,
  type EIP1193Provider,
  type Hex,
  type WalletClient,
} from "viem";
import { chain, publicClient, rpcUrl, walletConnectProjectId } from "./config";

export interface InjectedWallet {
  id: string;
  name: string;
  provider: EIP1193Provider;
}

export interface Activity {
  id: number;
  label: string;
  status: "pending" | "confirmed" | "failed";
  hash?: Hex;
  error?: string;
}

interface WalletState {
  account: Address | null;
  chainId: number | null;
  wallets: InjectedWallet[];
  connecting: boolean;
  activity: Activity[];
  connectInjected(wallet: InjectedWallet): Promise<void>;
  connectWalletConnect(): Promise<void>;
  disconnect(): Promise<void>;
  /** Sends a transaction, waits for the receipt and records it in the activity log. */
  send(label: string, tx: { to: Address; data: Hex; value?: bigint }): Promise<Hex>;
  client(): Promise<WalletClient>;
}

const WalletContext = createContext<WalletState | null>(null);

export function useWallet(): WalletState {
  const value = useContext(WalletContext);
  if (!value) throw new Error("useWallet must be used inside WalletProvider");
  return value;
}

function isProvider(value: unknown): value is EIP1193Provider {
  return !!value && typeof (value as EIP1193Provider).request === "function";
}

/** EIP-6963 discovery with a legacy window.ethereum fallback. No account access until chosen. */
function useInjectedWallets(): InjectedWallet[] {
  const [wallets, setWallets] = useState<InjectedWallet[]>([]);
  useEffect(() => {
    const found: InjectedWallet[] = [];
    const onAnnounce = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (!detail || !isProvider(detail.provider) || typeof detail.info?.name !== "string") return;
      if (found.some((wallet) => wallet.provider === detail.provider)) return;
      found.push({
        id: String(detail.info.uuid ?? found.length),
        name: detail.info.name.slice(0, 60),
        provider: detail.provider,
      });
      setWallets([...found]);
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const legacy = (window as unknown as { ethereum?: unknown }).ethereum;
    const timer = window.setTimeout(() => {
      if (!found.length && isProvider(legacy)) {
        setWallets([{ id: "legacy", name: "Browser wallet", provider: legacy }]);
      }
    }, 300);
    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      window.clearTimeout(timer);
    };
  }, []);
  return wallets;
}

const SEPOLIA_HEX = `0x${chain.id.toString(16)}`;

async function ensureSepolia(provider: EIP1193Provider) {
  const current = (await provider.request({ method: "eth_chainId" })) as string;
  if (parseInt(current, 16) === chain.id) return;
  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: SEPOLIA_HEX }],
    });
  } catch (error) {
    if ((error as { code?: number }).code !== 4902) throw error;
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: SEPOLIA_HEX,
          chainName: "Sepolia",
          nativeCurrency: { name: "Sepolia ETH", symbol: "ETH", decimals: 18 },
          rpcUrls: [rpcUrl],
          blockExplorerUrls: ["https://sepolia.etherscan.io"],
        },
      ],
    });
  }
}

function describe(error: unknown): string {
  const e = error as { shortMessage?: string; message?: string };
  return (e.shortMessage ?? e.message ?? String(error)).split("\n")[0]!.slice(0, 240);
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const wallets = useInjectedWallets();
  const [provider, setProvider] = useState<EIP1193Provider | null>(null);
  const [account, setAccount] = useState<Address | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [activity, setActivity] = useState<Activity[]>([]);

  const attach = useCallback(async (next: EIP1193Provider) => {
    const accounts = (await next.request({ method: "eth_requestAccounts" })) as Address[];
    await ensureSepolia(next);
    setProvider(next);
    setAccount(accounts[0] ?? null);
    setChainId(parseInt((await next.request({ method: "eth_chainId" })) as string, 16));
    const p = next as EIP1193Provider & {
      on?: (event: string, listener: (value: unknown) => void) => void;
    };
    p.on?.("accountsChanged", (value) => setAccount(((value as Address[])[0] ?? null) as Address | null));
    p.on?.("chainChanged", (value) => setChainId(parseInt(value as string, 16)));
  }, []);

  const connectInjected = useCallback(
    async (wallet: InjectedWallet) => {
      setConnecting(true);
      try {
        await attach(wallet.provider);
      } finally {
        setConnecting(false);
      }
    },
    [attach],
  );

  const connectWalletConnect = useCallback(async () => {
    if (!walletConnectProjectId) throw new Error("NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID is not set");
    setConnecting(true);
    try {
      const { EthereumProvider } = await import("@walletconnect/ethereum-provider");
      const wc = await EthereumProvider.init({
        projectId: walletConnectProjectId,
        chains: [chain.id],
        showQrModal: true,
        rpcMap: { [chain.id]: rpcUrl },
        metadata: {
          name: "Vertigo Admin",
          description: "Vertigo god-mode admin portal",
          url: window.location.origin,
          icons: [],
        },
      });
      await wc.enable();
      await attach(wc as unknown as EIP1193Provider);
    } finally {
      setConnecting(false);
    }
  }, [attach]);

  const disconnect = useCallback(async () => {
    const p = provider as (EIP1193Provider & { disconnect?: () => Promise<void> }) | null;
    await p?.disconnect?.().catch(() => undefined);
    setProvider(null);
    setAccount(null);
    setChainId(null);
  }, [provider]);

  const client = useCallback(async () => {
    if (!provider || !account) throw new Error("Connect a wallet first");
    await ensureSepolia(provider);
    return createWalletClient({ account, chain, transport: custom(provider) });
  }, [provider, account]);

  const send = useCallback(
    async (label: string, tx: { to: Address; data: Hex; value?: bigint }) => {
      const id = Date.now() + Math.random();
      setActivity((list) => [{ id, label, status: "pending" as const }, ...list].slice(0, 30));
      const update = (patch: Partial<Activity>) =>
        setActivity((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
      try {
        const wallet = await client();
        const hash = await wallet.sendTransaction({
          account: wallet.account!,
          chain,
          to: tx.to,
          data: tx.data,
          value: tx.value ?? 0n,
        });
        update({ hash });
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error("Transaction reverted");
        update({ status: "confirmed" });
        return hash;
      } catch (error) {
        update({ status: "failed", error: describe(error) });
        throw error;
      }
    },
    [client],
  );

  const value = useMemo<WalletState>(
    () => ({
      account,
      chainId,
      wallets,
      connecting,
      activity,
      connectInjected,
      connectWalletConnect,
      disconnect,
      send,
      client,
    }),
    [account, chainId, wallets, connecting, activity, connectInjected, connectWalletConnect, disconnect, send, client],
  );
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}
