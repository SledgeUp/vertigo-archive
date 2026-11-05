import { expect, it, vi } from "vitest";
import type { EIP1193Provider } from "viem";
import { discoverWallets, type BrowserWallet } from "./wallets";
function provider() {
  return { request: vi.fn() } as unknown as EIP1193Provider;
}
function announce(target: EventTarget, name: string, p: EIP1193Provider) {
  target.dispatchEvent(
    new CustomEvent("eip6963:announceProvider", {
      detail: { info: { name }, provider: p },
    }),
  );
}
it("discovers multiple wallets even when Trust owns window.ethereum, without requesting accounts", () => {
  const trust = provider(),
    metamask = provider();
  const target = Object.assign(new EventTarget(), { ethereum: trust });
  target.addEventListener("eip6963:requestProvider", () => {
    announce(target, "Trust Wallet", trust);
    announce(target, "MetaMask", metamask);
  });
  let wallets: BrowserWallet[] = [];
  const watcher = discoverWallets(target, (list) => {
    wallets = list;
  });
  expect(wallets.map((w) => w.name)).toEqual(["Trust Wallet", "MetaMask"]);
  expect(wallets[1]?.provider).toBe(metamask);
  expect(trust.request).not.toHaveBeenCalled();
  expect(metamask.request).not.toHaveBeenCalled();
  watcher.refresh();
  expect(wallets).toHaveLength(2);
  watcher.destroy();
});
it("continues discovering wallets injected after page load and cleans up its listener", () => {
  const target = new EventTarget();
  const changes = vi.fn();
  const watcher = discoverWallets(target, changes);
  const rabby = provider();
  announce(target, "Rabby", rabby);
  expect(changes.mock.lastCall?.[0][0].provider).toBe(rabby);
  watcher.destroy();
  changes.mockClear();
  announce(target, "MetaMask", provider());
  expect(changes).not.toHaveBeenCalled();
});
it("supports legacy provider arrays when no standard announcements are available", () => {
  const trust = Object.assign(provider(), { isTrust: true, isMetaMask: true });
  const metamask = Object.assign(provider(), { isMetaMask: true });
  const target = Object.assign(new EventTarget(), {
    ethereum: Object.assign(provider(), {
      providers: [trust, metamask, trust],
    }),
  });
  const changes = vi.fn();
  const watcher = discoverWallets(target, changes);
  expect(changes.mock.lastCall?.[0].map((w: BrowserWallet) => w.name)).toEqual([
    "Trust Wallet",
    "MetaMask",
  ]);
  watcher.destroy();
});
it("ignores malformed announcements and handles an empty browser", () => {
  const target = new EventTarget();
  const changes = vi.fn();
  const watcher = discoverWallets(target, changes);
  expect(changes.mock.lastCall?.[0]).toEqual([]);
  target.dispatchEvent(new Event("eip6963:announceProvider"));
  target.dispatchEvent(
    new CustomEvent("eip6963:announceProvider", {
      detail: { info: { name: "Fake wallet" }, provider: {} },
    }),
  );
  expect(changes.mock.lastCall?.[0]).toEqual([]);
  watcher.destroy();
});
