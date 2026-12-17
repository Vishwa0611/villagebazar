"use client";
import { useState } from "react";
import { api, uploadFile } from "@/lib/client";
import { useShop } from "@/components/shop/useShop";
import { Alert, Badge, Btn, Card, Field, Input, Loading } from "@/components/ui";

export default function ShopProfile() {
  const me = useShop();
  const [p, setP] = useState({ legalName: "", mobile: "", email: "", upiId: "", accountHolder: "", bankAccountNumber: "", ifsc: "", pan: "" });
  const [s, setS] = useState<{ opensAt?: string; closesAt?: string; minOrderAmount?: string; deliveryRadiusKm?: string; description?: string }>({});
  const [msg, setMsg] = useState<{ k: "error" | "success"; t: string } | null>(null);
  const [busy, setBusy] = useState("");
  if (me.loading || !me.data) return <Loading />;
  const { shop, vendor, paymentAccount: acc, documents } = me.data;
  const run = async (k: string, fn: () => Promise<string | void>) => { setBusy(k); setMsg(null); try { const t = await fn(); setMsg({ k: "success", t: t ?? "Saved" }); await me.reload(); } catch (e) { setMsg({ k: "error", t: (e as Error).message }); } finally { setBusy(""); } };
  const sp = (k: keyof typeof p) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value });
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-extrabold">Shop profile & payments</h1>
      {msg && <Alert kind={msg.k}>{msg.t}</Alert>}

      <Card className="space-y-3">
        <h2 className="font-bold">💳 Online payment account <Badge s={vendor.status} /></h2>
        <p className="text-sm text-slate-600">To receive online (UPI) orders your bank account must be verified by our payment partner. Customer payments are split automatically: your share goes to your bank, the platform commission to us. Entering a UPI ID alone does not enable this.</p>
        {vendor.rejectionReason && <Alert>Rejected: {vendor.rejectionReason}</Alert>}
        {vendor.status !== "ACTIVE" && vendor.requirements.length > 0 && <Alert kind="warn"><b>Still required:</b><ul className="ml-4 list-disc">{vendor.requirements.map((r) => <li key={r}>{r}</li>)}</ul></Alert>}
        {vendor.status === "ACTIVE" && <Alert kind="success">Your payment account is ACTIVE. Customers can pay online.</Alert>}
        {acc && <div className="rounded-xl bg-slate-50 p-3 text-sm">Account ••••{acc.bankLast4} · IFSC {acc.ifsc} · {acc.accountHolder}<br />Bank {acc.bankVerified ? "✓ verified" : "⏳ pending"} · UPI {acc.upiId ? (acc.upiVerified ? `✓ ${acc.upiId}` : `⏳ ${acc.upiId}`) : "not provided"} · KYC {acc.kycStatus}</div>}
        {acc && <Btn size="sm" variant="secondary" loading={busy === "sync"} onClick={() => run("sync", async () => { const r = await api<{ status: string }>("shop/payment-account/sync", { body: {} }); return `Status: ${r.status}`; })}>Refresh status</Btn>}
        <details open={!acc}><summary className="cursor-pointer font-semibold text-emerald-700">{acc ? "Update bank / UPI details (restarts verification)" : "Add bank / UPI details"}</summary>
          <div className="mt-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Legal owner name"><Input value={p.legalName} onChange={sp("legalName")} /></Field><Field label="Registered mobile"><Input inputMode="numeric" maxLength={10} value={p.mobile} onChange={sp("mobile")} /></Field></div>
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Email"><Input type="email" value={p.email} onChange={sp("email")} /></Field><Field label="UPI ID (optional)"><Input value={p.upiId} onChange={sp("upiId")} placeholder="name@bank" /></Field></div>
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Account holder name"><Input value={p.accountHolder} onChange={sp("accountHolder")} /></Field><Field label="Bank account number"><Input inputMode="numeric" value={p.bankAccountNumber} onChange={sp("bankAccountNumber")} /></Field></div>
            <div className="grid gap-3 sm:grid-cols-2"><Field label="IFSC code"><Input value={p.ifsc} onChange={(e) => setP({ ...p, ifsc: e.target.value.toUpperCase() })} maxLength={11} /></Field><Field label="PAN (for KYC)"><Input value={p.pan} onChange={(e) => setP({ ...p, pan: e.target.value.toUpperCase() })} maxLength={10} /></Field></div>
            <Btn loading={busy === "pay"} disabled={!p.legalName || p.mobile.length !== 10 || !p.accountHolder || !p.bankAccountNumber || !p.ifsc} onClick={() => run("pay", async () => { const r = await api<{ status: string }>("shop/payment-account", { body: { ...p, email: p.email || undefined, upiId: p.upiId || undefined, pan: p.pan || undefined } }); return `Submitted. Status: ${r.status.replace(/_/g, " ")}`; })}>Submit for verification</Btn>
            <div className="text-xs text-slate-500">Bank account numbers are stored encrypted.</div>
          </div>
        </details>
      </Card>

      <Card className="space-y-3">
        <h2 className="font-bold">🏪 Shop settings</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Opens at"><Input type="time" defaultValue={shop.opensAt} onChange={(e) => setS({ ...s, opensAt: e.target.value })} /></Field>
          <Field label="Closes at"><Input type="time" defaultValue={shop.closesAt} onChange={(e) => setS({ ...s, closesAt: e.target.value })} /></Field>
          <Field label="Minimum order (₹)"><Input type="number" min="0" defaultValue={Number(shop.minOrderAmount)} onChange={(e) => setS({ ...s, minOrderAmount: e.target.value })} /></Field>
          <Field label="Delivery radius (km)"><Input type="number" min="0.5" max="25" step="0.5" defaultValue={shop.deliveryRadiusKm} onChange={(e) => setS({ ...s, deliveryRadiusKm: e.target.value })} /></Field>
        </div>
        <Field label="Description"><Input defaultValue={shop.description ?? ""} onChange={(e) => setS({ ...s, description: e.target.value })} /></Field>
        <Btn loading={busy === "shop"} onClick={() => run("shop", async () => { await api("shop/me", { method: "PATCH", body: { ...(s.opensAt ? { opensAt: s.opensAt } : {}), ...(s.closesAt ? { closesAt: s.closesAt } : {}), ...(s.minOrderAmount ? { minOrderAmount: Number(s.minOrderAmount) } : {}), ...(s.deliveryRadiusKm ? { deliveryRadiusKm: Number(s.deliveryRadiusKm) } : {}), ...(s.description !== undefined ? { description: s.description } : {}) } }); })}>Save settings</Btn>
      </Card>

      <Card className="space-y-2">
        <h2 className="font-bold">📄 Verification documents</h2>
        {documents.map((d) => <div key={d.id} className="flex justify-between text-sm"><span>{d.type}</span><Badge s={d.status} /></div>)}
        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { const file = e.target.files?.[0]; if (file) void run("doc", async () => { const fileUrl = await uploadFile(file, "document"); await api("shop/documents", { body: { type: "Additional document", fileUrl } }); return "Document uploaded"; }); }} />
      </Card>
    </div>
  );
}
