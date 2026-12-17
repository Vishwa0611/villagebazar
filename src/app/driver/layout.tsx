import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PortalShell } from "@/components/PortalShell";

export const metadata: Metadata = { title: "Delivery Partner", robots: { index: false } };

export default function DriverLayout({ children }: { children: ReactNode }) {
  return (
    <PortalShell title="Delivery Partner" roles={["DELIVERY_PARTNER"]} as="driver" nav={[["/driver", "🛵", "Deliveries"], ["/driver/wallet", "👛", "Wallet"], ["/driver/history", "🧾", "History"]]}>
      <div className="mx-auto max-w-xl">{children}</div>
    </PortalShell>
  );
}
