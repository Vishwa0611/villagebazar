import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PortalShell } from "@/components/PortalShell";

export const metadata: Metadata = { title: "Shopkeeper Portal", robots: { index: false } };

export default function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <PortalShell title="Shop Portal" roles={["SHOPKEEPER"]} as="shop" nav={[["/shop", "🏠", "Dashboard"], ["/shop/orders", "📦", "Orders"], ["/shop/products", "🛍️", "Products"], ["/shop/finance", "💰", "Finance"], ["/shop/profile", "⚙️", "Profile"]]}>
      {children}
    </PortalShell>
  );
}
