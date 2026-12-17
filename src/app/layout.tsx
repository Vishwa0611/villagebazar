import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "leaflet/dist/leaflet.css";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Village Kart – Shop local, delivered home", template: "%s | Village Kart" },
  description: "Order groceries, vegetables, electronics, mobile accessories and more from trusted shops in your village or town. Fast home delivery, UPI and Cash on Delivery.",
  applicationName: "Village Kart",
  manifest: "/manifest.webmanifest",
};
export const viewport: Viewport = { themeColor: "#059669", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased"><Providers>{children}</Providers></body>
    </html>
  );
}
