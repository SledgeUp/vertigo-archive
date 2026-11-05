import type { Metadata } from "next";
import { WalletProvider } from "../lib/wallet";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vertigo Admin",
  description: "God-mode control for Vertigo engines, events, squads and upgrades on Sepolia.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProvider>{children}</WalletProvider>
      </body>
    </html>
  );
}
