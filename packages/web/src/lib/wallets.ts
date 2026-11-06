import type { EIP1193Provider } from "viem";
export interface BrowserWallet {
  id: string;
  name: string;
  rdns?: string;
  provider: EIP1193Provider;
}
type LegacyProvider = EIP1193Provider & {
  providers?: LegacyProvider[];
  isTrust?: boolean;
  isTrustWallet?: boolean;
  isRabby?: boolean;
  isBraveWallet?: boolean;
  isCoinbaseWallet?: boolean;
  isMetaMask?: boolean;
};
type WalletWindow = EventTarget & { ethereum?: LegacyProvider };
function isProvider(value: unknown): value is EIP1193Provider {
  return !!value && typeof (value as EIP1193Provider).request === "function";
}
/** Observe every announced provider; no account access occurs until user selection. */
export function discoverWallets(
  target: WalletWindow,
  changed: (wallets: BrowserWallet[]) => void,
) {
  const announced: BrowserWallet[] = [];
  const legacy = new Map<EIP1193Provider, BrowserWallet>();
  let nextId = 0;
  function publish() {
    const injected = target.ethereum;
    for (const provider of injected?.providers?.length
      ? injected.providers
      : injected
        ? [injected]
        : []) {
      if (!isProvider(provider) || legacy.has(provider)) continue;
      const name =
        provider.isTrust || provider.isTrustWallet
          ? "Trust Wallet"
          : provider.isRabby
            ? "Rabby"
            : provider.isBraveWallet
              ? "Brave Wallet"
              : provider.isCoinbaseWallet
                ? "Coinbase Wallet"
                : provider.isMetaMask
                  ? "MetaMask"
                  : "Browser wallet";
      legacy.set(provider, { id: `legacy-${nextId++}`, name, provider });
    }
    // Prefer standard announcements. Legacy injection can be a proxy owned by another wallet.
    changed(announced.length ? [...announced] : [...legacy.values()]);
  }
  const announce: EventListener = (event) => {
    const detail = (event as CustomEvent).detail;
    if (
      !detail ||
      !isProvider(detail.provider) ||
      typeof detail.info?.name !== "string" ||
      !detail.info.name.trim()
    )
      return;
    const existing = announced.find(
      (wallet) => wallet.provider === detail.provider,
    );
    if (!existing)
      announced.push({
        id: `announced-${nextId++}`,
        name: detail.info.name.trim().slice(0, 80),
        rdns:
          typeof detail.info.rdns === "string" ? detail.info.rdns : undefined,
        provider: detail.provider,
      });
    publish();
  };
  target.addEventListener("eip6963:announceProvider", announce);
  function refresh() {
    target.dispatchEvent(new Event("eip6963:requestProvider"));
    publish();
  }
  refresh();
  return {
    refresh,
    destroy: () =>
      target.removeEventListener("eip6963:announceProvider", announce),
  };
}
