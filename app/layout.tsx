import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "ON IT", description: "You told everyone \"on it\". Survive the day." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
