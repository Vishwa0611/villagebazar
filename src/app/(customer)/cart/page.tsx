"use client";
import Link from "next/link";
import { api, useApi } from "@/lib/client";
import { useApp } from "@/components/providers";
import { Alert, Btn, Card, Empty, Loading, money } from "@/components/ui";
import type { CartData } from "@/components/customer/types";
import { CartLines, Totals } from "@/components/customer/CartParts";

export default function CartPage() {
  const { user, authLoading, t, refreshCart } = useApp();
  const addr = useApi<{ addresses: { id: string; isDefault: boolean }[] }>(user ? "addresses" : null);
  const def = addr.data?.addresses.find((a) => a.isDefault)?.id ?? addr.data?.addresses[0]?.id;
  const { data, loading, reload } = useApi<{ cart: CartData }>(user ? `cart${def ? `?addressId=${def}` : ""}` : null);
  if (authLoading || (user && (loading || addr.loading))) return <Loading />;
  if (!user) return <Empty icon="🔒"><p>Please log in to see your cart.</p><Link href="/login?next=/cart"><Btn className="mt-3">{t("Login")}</Btn></Link></Empty>;
  const cart = data?.cart;
  if (!cart || cart.empty) return <Empty icon="🛒"><p>{t("Your cart is empty")}</p><Link href="/"><Btn className="mt-3">Start shopping</Btn></Link></Empty>;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-extrabold">{t("Cart")} · {cart.shop.name}</h1>
      <CartLines cart={cart} onChange={reload} />
      <Card><Totals cart={cart} showFeeHint={!def} /></Card>
      {cart.problems.map((p) => <Alert key={p} kind="warn">{p}</Alert>)}
      <div className="flex gap-2">
        <Btn variant="ghost" onClick={async () => { await api("cart", { method: "DELETE" }); await refreshCart(); await reload(); }}>Clear cart</Btn>
        <Link href="/checkout" className="flex-1"><Btn size="lg" className="w-full">Checkout · {money(cart.amounts.total)}</Btn></Link>
      </div>
      <p className="text-xs text-slate-500">One order can contain products from one shop only.</p>
    </div>
  );
}
