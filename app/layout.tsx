import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "ON IT", description: "You text people \"on it\" when you haven't started. Then the group chat posts the receipts." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
