import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Vertigo",
  description: "Make predictions with the people you know.",
  referrer: "no-referrer",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
