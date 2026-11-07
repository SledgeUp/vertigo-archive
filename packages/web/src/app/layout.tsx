import { Feedback } from "../components/Feedback";
import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "@vertigo/design/tokens.css";
import "@vertigo/design/base.css";
import "./globals.css";

const sans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  variable: "--font-plex-sans",
});
const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-plex-mono",
});

export const metadata: Metadata = {
  title: "Vertigo — Prediction markets for every squad",
  description:
    "Survey squad prediction markets around the world, combine up to three events and see every payout before you commit. Settled through 1inch Aqua on Sepolia.",
};

export const viewport: Viewport = {
  themeColor: "#060708",
  colorScheme: "dark",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <Feedback>{children}</Feedback>
      </body>
    </html>
  );
}
