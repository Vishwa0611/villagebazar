import type { ReactNode } from "react";
import { BottomNav, Footer, Header } from "@/components/customer/Header";

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Header />
      <main className="mx-auto min-h-[70vh] max-w-6xl px-3 pb-24 pt-4 md:pb-10">{children}</main>
      <Footer />
      <BottomNav />
    </>
  );
}
