import { getAddress, type Address } from "viem";
import type { BrowserWallet } from "./wallets";
export const WALLET_PREFERENCE = "vertigo:selected-wallet";
export type WalletPreference = { name: string; rdns?: string };
export type WalletSession = { wallet: string; expiresAt: number };
export function selectedWallet(
  wallets: BrowserWallet[],
  preference: WalletPreference | null,
) {
  if (!preference) return null;
  const matches = wallets.filter((w) =>
    preference.rdns ? w.rdns === preference.rdns : w.name === preference.name,
  );
  return matches.length === 1 ? matches[0]! : null;
}
/** Only read already-authorized accounts. Never request access or a signature on reload. */
export async function restoreWallet(
  chosen: BrowserWallet,
  readSession: () => Promise<WalletSession | null>,
  now = Date.now() / 1000,
) {
  const session = await readSession();
  const accounts = await chosen.provider.request({ method: "eth_accounts" });
  if (!Array.isArray(accounts) || !accounts[0]) return null;
  const account = getAddress(accounts[0]);
  const authenticated =
    !!session &&
    session.expiresAt > now &&
    session.wallet.toLowerCase() === account.toLowerCase();
  return {
    account: account as Address,
    authenticated,
    expiresAt: authenticated ? session!.expiresAt : null,
  };
}
