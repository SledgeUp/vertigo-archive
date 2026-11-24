"use client";
import { browserAuth } from "./auth-browser";
import { request } from "@vertigo/consumer-contracts";
export type Provider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, fn: (value: unknown) => void) => void;
  removeListener?: (event: string, fn: (value: unknown) => void) => void;
  disconnect?: () => Promise<void>;
};
export type WalletChoice = { id: string; name: string; provider: Provider };
let mobileProvider: Provider | undefined;
export function discoverWallets(
  onChange: (wallets: WalletChoice[]) => void,
): () => void {
  const choices = new Map<string, WalletChoice>();
  const announce = (event: Event) => {
    const detail = (
      event as CustomEvent<{
        info: { uuid: string; name: string };
        provider: Provider;
      }>
    ).detail;
    if (!detail?.info?.uuid || !detail.provider?.request) return;
    choices.set(detail.info.uuid, {
      id: detail.info.uuid,
      name: detail.info.name,
      provider: detail.provider,
    });
    onChange([...choices.values()]);
  };
  window.addEventListener("eip6963:announceProvider", announce);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  const timeout = window.setTimeout(() => {
    const provider = (window as Window & { ethereum?: Provider }).ethereum;
    if (provider && choices.size === 0) {
      choices.set("injected", {
        id: "injected",
        name: "Browser wallet",
        provider,
      });
      onChange([...choices.values()]);
    }
  }, 350);
  return () => {
    window.clearTimeout(timeout);
    window.removeEventListener("eip6963:announceProvider", announce);
  };
}
export const mobileConfigured =
  !!process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;
export async function mobileWallet(): Promise<Provider> {
  const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;
  if (!projectId)
    throw new Error("Mobile wallet connection is not configured.");
  if (!mobileProvider) {
    const { EthereumProvider } = await import(
      "@walletconnect/ethereum-provider"
    );
    const provider = await EthereumProvider.init({
      projectId,
      chains: [84532],
      showQrModal: true,
      metadata: {
        name: "Vertigo",
        description: "Predict together",
        url: window.location.origin,
        icons: [],
      },
    });
    if (!provider.session) await provider.connect();
    mobileProvider = provider as unknown as Provider;
  }
  return mobileProvider;
}
export async function disconnectMobile() {
  if (mobileProvider?.disconnect)
    await mobileProvider.disconnect().catch(() => {});
  mobileProvider = undefined;
}
export async function loginWallet(provider: Provider) {
  const auth = browserAuth();
  // Supabase verifies the EIP-4361 signature; a wallet connection alone is not login.
  const { error } = await auth.auth.signInWithWeb3({
    chain: "ethereum",
    statement: "Sign in to Vertigo. This does not authorize any transaction.",
    wallet: provider as never,
  });
  if (error) throw new Error(error.message);
}
export async function linkFundingWallet(provider: Provider) {
  const accounts = (await provider.request({
    method: "eth_requestAccounts",
  })) as string[];
  const address = accounts[0];
  if (!address) throw new Error("Select an account in your wallet.");
  const chain = await provider.request({ method: "eth_chainId" });
  if (chain !== "0x14a34") {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0x14a34" }],
    });
    if ((await provider.request({ method: "eth_chainId" })) !== "0x14a34")
      throw new Error("Switch to Base Sepolia first.");
  }
  const challenge = await request<{ id: string; message: string }>(
    "/wallets/challenge",
    {
      method: "POST",
      body: JSON.stringify({ namespace: "eip155", network: "84532", address }),
    },
  );
  const { stringToHex } = await import("viem");
  const signature = await provider.request({
    method: "personal_sign",
    params: [stringToHex(challenge.message), address],
  });
  await request("/wallets/verify", {
    method: "POST",
    body: JSON.stringify({ challengeId: challenge.id, signature }),
  });
}
