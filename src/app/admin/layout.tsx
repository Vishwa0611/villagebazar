import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PortalShell } from "@/components/PortalShell";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <PortalShell title="Admin" roles={["ADMIN", "SUPER_ADMIN"]} as="admin" nav={[["/admin", "📊", "Dashboard"], ["/admin/shops", "🏪", "Shops"], ["/admin/drivers", "🛵", "Drivers"], ["/admin/orders", "📦", "Orders"], ["/admin/finance", "💰", "Finance"], ["/admin/disputes", "⚖️", "Disputes"], ["/admin/settings", "⚙️", "Settings"]]}>
      {children}
    </PortalShell>
  );
}
