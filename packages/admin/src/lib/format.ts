import { formatUnits, isAddress, parseUnits, type Address } from "viem";
import { COLLATERAL_DECIMALS } from "./config";

export const usdc = (raw: bigint) =>
  Number(formatUnits(raw, COLLATERAL_DECIMALS)).toLocaleString(undefined, { maximumFractionDigits: 2 });
export const parseUsdc = (value: string) => parseUnits(value.trim() || "0", COLLATERAL_DECIMALS);
export const pct = (wad: bigint | null) => (wad === null ? "—" : `${(Number(wad) / 1e16).toFixed(1)}%`);
export const short = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;
export const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const outcomeLabel = (outcome: number) => (["No", "Yes", "Void"][outcome] ?? "?");
export const stateLabel = (state: number) => (["Open", "Closed", "Resolved"][state] ?? "?");
export function asAddress(value: string): Address {
  const trimmed = value.trim();
  if (!isAddress(trimmed)) throw new Error(`Not an address: ${trimmed || "(empty)"}`);
  return trimmed as Address;
}
export function when(seconds: number) {
  return seconds ? new Date(seconds * 1000).toLocaleString() : "—";
}
