import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Vertigo — One pool. Every possibility.",
  description:
    "Prediction positions for your circle. Explore connected events, review every outcome, and build a slip together.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
