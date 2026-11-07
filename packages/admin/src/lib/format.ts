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
/** The operator works in India: every admin date and time is shown in IST (Asia/Kolkata). */
const istDateTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const istTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});
export function when(seconds: number) {
  return seconds ? `${istDateTime.format(new Date(seconds * 1000))} IST` : "—";
}
export const timeIst = (date: Date) => `${istTime.format(date)} IST`;
