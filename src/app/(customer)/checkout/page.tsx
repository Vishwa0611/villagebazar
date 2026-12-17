"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, useApi } from "@/lib/client";
import { useApp } from "@/components/providers";
import { Alert, Btn, Card, Empty, Field, Input, Loading, Textarea, money } from "@/components/ui";
import { AddressForm } from "@/components/customer/AddressForm";
import { CartLines, Totals } from "@/components/customer/CartParts";
import type { Address, CartData } from "@/components/customer/types";

export default function CheckoutPage() {
  const { user, authLoading, t, refreshCart } = useApp();
  const router = useRouter();
  const addr = useApi<{ addresses: Address[] }>(user ? "addresses" : null);
  const [sel, setSel] = useState<string>("");
  const [adding, setAdding] = useState(false);
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [method, setMethod] = useState<"ONLINE" | "COD">("COD");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (addr.data && !sel && addr.data.addresses.length) {
      const a = addr.data.addresses.find((x) => x.isDefault) ?? addr.data.addresses[0];
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSel(a.id); setPhone(a.contactPhone ?? user?.phone ?? "");
    }
  }, [addr.data, sel, user]);
  const cartQ = useApi<{ cart: CartData }>(user ? `cart${sel ? `?addressId=${sel}` : ""}` : null);

  if (authLoading || addr.loading || cartQ.loading) return <Loading />;
  if (!user) return <Empty icon="🔒"><Link href="/login?next=/checkout"><Btn>{t("Login")}</Btn></Link></Empty>;
  const cart = cartQ.data?.cart;
  if (!cart || cart.empty) return <Empty icon="🛒">{t("Your cart is empty")}</Empty>;
  const addresses = addr.data?.addresses ?? [];

  async function place() {
    setErr(""); setBusy(true);
    try {
      const r = await api<{ orderId: string }>("orders", { body: { addressId: sel, contactPhone: phone, instructions: notes || undefined, paymentMethod: method } });
      await refreshCart();
      router.push(`/orders/${r.orderId}`);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <div className="mx-auto grid max-w-4xl gap-4 md:grid-cols-5">
      <div className="space-y-4 md:col-span-3">
        <h1 className="text-2xl font-extrabold">Checkout</h1>
        <Card className="space-y-3">
          <h2 className="font-bold">1. {t("Delivery address")}</h2>
          {addresses.map((a) => (
            <label key={a.id} className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${sel === a.id ? "border-emerald-600 bg-emerald-50" : ""}`}>
              <input type="radio" name="addr" checked={sel === a.id} onChange={() => { setSel(a.id); setPhone(a.contactPhone ?? phone); }} className="mt-1 h-5 w-5" />
              <div className="text-sm"><b>{a.label}</b><div>{a.line1}{a.landmark && `, ${a.landmark}`}</div><div className="text-slate-500">{[a.village, a.city, a.pincode].filter(Boolean).join(", ")}</div></div>
            </label>
          ))}
          {adding || !addresses.length ? <AddressForm onSaved={async () => { setAdding(false); setSel(""); await addr.reload(); }} /> : <Btn variant="secondary" size="sm" onClick={() => setAdding(true)}>+ {t("Add new address")}</Btn>}
        </Card>
        <Card className="space-y-3">
          <h2 className="font-bold">2. Contact & instructions</h2>
          <Field label="Mobile number for the delivery partner"><Input inputMode="numeric" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} /></Field>
          <Field label="Delivery instructions (optional)"><Textarea rows={2} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Call at the gate, 2nd floor" /></Field>
        </Card>
        <Card className="space-y-2">
          <h2 className="font-bold">3. {t("Payment method")}</h2>
          <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${method === "ONLINE" ? "border-emerald-600 bg-emerald-50" : ""} ${!cart.shop.onlinePayments ? "opacity-50" : ""}`}>
            <input type="radio" name="pm" disabled={!cart.shop.onlinePayments} checked={method === "ONLINE"} onChange={() => setMethod("ONLINE")} className="mt-1 h-5 w-5" />
            <div><b>{t("Online payment (UPI)")}</b><div className="text-xs text-slate-500">Pay with Google Pay, PhonePe, Paytm. Order is confirmed after bank verification.</div>{!cart.shop.onlinePayments && <div className="text-xs font-semibold text-amber-700">This shop has not enabled online payments yet.</div>}</div>
          </label>
          <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${method === "COD" ? "border-emerald-600 bg-emerald-50" : ""}`}>
            <input type="radio" name="pm" checked={method === "COD"} onChange={() => setMethod("COD")} className="mt-1 h-5 w-5" />
            <div><b>{t("Cash on Delivery")}</b><div className="text-xs text-slate-500">Pay {money(cart.amounts.total)} in cash to the delivery partner. Keep exact change.</div></div>
          </label>
        </Card>
      </div>
      <div className="space-y-3 md:col-span-2">
        <Card className="sticky top-32 space-y-3">
          <h2 className="font-bold">{t("Order summary")} · {cart.shop.name}</h2>
          <CartLines cart={cart} onChange={cartQ.reload} />
          <Totals cart={cart} showFeeHint />
          {cart.problems.map((p) => <Alert key={p} kind="warn">{p}</Alert>)}
          {err && <Alert>{err}</Alert>}
          <Btn size="lg" className="w-full" loading={busy} disabled={!cart.canCheckout || phone.length !== 10} onClick={place}>{method === "ONLINE" ? `${t("Pay now")} · ${money(cart.amounts.total)}` : `${t("Place order")} · ${money(cart.amounts.total)}`}</Btn>
        </Card>
      </div>
    </div>
  );
}
