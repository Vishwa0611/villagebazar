"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, openPrivate, useApi } from "@/lib/client";
import { Alert, Badge, Btn, Card, Field, Input, Loading, Table } from "@/components/ui";

type Shop = { id: string; name: string; status: string; ownerName: string; ownerPhone: string; vendorStatus: string; categoryName: string | null; village: string | null; commissionPct: string | null; featured: boolean };
type Detail = {
  shop: Shop & { address: string; rejectReason: string | null; promoCommissionPct: string | null; subscriptionPlan: string | null; subscriptionFee: string };
  documents: { id: string; type: string; fileUrl: string; status: string }[]; simulator: boolean;
  vendor: { status: string; provider: string; requirements: string[]; rejectionReason: string | null } | null;
  paymentAccount: { legalName: string; upiId: string | null; accountHolder: string; bankLast4: string; ifsc: string; pan: string | null; upiVerified: boolean; bankVerified: boolean; kycStatus: string } | null;
};

function Panel({ id, onDone }: { id: string; onDone: () => void }) {
  const d = useApi<Detail>(`admin/shops/${id}`);
  const [msg, setMsg] = useState<{ k: "error" | "success"; t: string } | null>(null);
  const [c, setC] = useState({ commissionPct: "", promoCommissionPct: "", promoDays: "30", promotedDays: "", subscriptionPlan: "", subscriptionFee: "" });
  const run = async (fn: () => Promise<unknown>, ok = "Done") => { setMsg(null); try { await fn(); setMsg({ k: "success", t: ok }); await d.reload(); onDone(); } catch (e) { setMsg({ k: "error", t: (e as Error).message }); } };
  if (!d.data) return <Loading />;
  const { shop, vendor, paymentAccount: a } = d.data;
  const act = (action: string) => { const reason = ["REJECT", "SUSPEND"].includes(action) ? prompt("Reason (shown to the shopkeeper)?") : undefined; if (["REJECT", "SUSPEND"].includes(action) && !reason) return; void run(() => api(`admin/shops/${id}/action`, { body: { action, reason } })); };
  const v = (action: string) => run(() => api(`admin/shops/${id}/vendor`, { body: { action, reason: action === "REJECT" ? prompt("Reason?") ?? "Rejected" : undefined } }));
  return (
    <Card className="space-y-4 border-emerald-400">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">{shop.name} <Badge s={shop.status} /></h2>
        <div className="flex flex-wrap gap-2">{shop.status !== "APPROVED" && <Btn size="sm" onClick={() => act(shop.status === "SUSPENDED" ? "REINSTATE" : "APPROVE")}>{shop.status === "SUSPENDED" ? "Reinstate" : "Approve"}</Btn>}
          {shop.status === "PENDING" && <Btn size="sm" variant="danger" onClick={() => act("REJECT")}>Reject</Btn>}{shop.status === "APPROVED" && <Btn size="sm" variant="danger" onClick={() => act("SUSPEND")}>Suspend</Btn>}</div></div>
      {msg && <Alert kind={msg.k}>{msg.t}</Alert>}
      <div className="text-sm text-slate-600">{shop.address} · Owner {shop.ownerName} ({shop.ownerPhone})</div>
      <div><h3 className="mb-1 font-semibold">Documents</h3>{d.data.documents.length === 0 && <div className="text-sm text-slate-500">None uploaded</div>}
        <div className="flex flex-wrap gap-2">{d.data.documents.map((x) => <Btn key={x.id} size="sm" variant="secondary" onClick={() => openPrivate(x.fileUrl).catch((e) => setMsg({ k: "error", t: e.message }))}>📄 {x.type}</Btn>)}</div></div>
      <div className="rounded-xl bg-slate-50 p-3 text-sm">
        <h3 className="mb-1 font-semibold">Payment verification {vendor && <Badge s={vendor.status} />}</h3>
        {!a ? "Shopkeeper has not submitted payment details." : <>
          <div>{a.legalName} · {a.accountHolder} · A/c ••••{a.bankLast4} · {a.ifsc} · PAN {a.pan ?? "–"} · UPI {a.upiId ?? "–"}</div>
          <div>Bank {a.bankVerified ? "✓" : "✗"} · UPI {a.upiId ? (a.upiVerified ? "✓" : "✗") : "n/a"} · KYC {a.kycStatus} · Provider {vendor?.provider}</div>
          {vendor && vendor.requirements.length > 0 && <div className="text-amber-800">Pending: {vendor.requirements.join("; ")}</div>}
          {d.data.simulator ? <div className="mt-2 flex flex-wrap gap-2"><span className="w-full text-xs text-amber-800">Simulator mode – these buttons stand in for the payment provider&apos;s verification callbacks.</span>
            {["VERIFY_BANK", "VERIFY_UPI", "VERIFY_KYC", "ACTIVATE", "REJECT", "SUSPEND"].map((x) => <Btn key={x} size="sm" variant={x === "ACTIVATE" ? "primary" : "secondary"} onClick={() => v(x)}>{x.replace("_", " ")}</Btn>)}</div>
            : <Btn size="sm" className="mt-2" onClick={() => run(() => api(`admin/shops/${id}/vendor-sync`, { body: {} }), "Synced")}>Sync with provider</Btn>}
        </>}
      </div>
      <div><h3 className="mb-1 font-semibold">Commission & monetisation</h3>
        <p className="mb-2 text-xs text-slate-500">Current: shop rate {shop.commissionPct ?? "– (uses category/global)"}% · promo {shop.promoCommissionPct ?? "–"}% · plan {shop.subscriptionPlan ?? "–"} ₹{shop.subscriptionFee}. Leave blank to keep unchanged.</p>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
          <Field label="Shop commission %"><Input type="number" step="0.1" value={c.commissionPct} onChange={(e) => setC({ ...c, commissionPct: e.target.value })} /></Field>
          <Field label="Promo commission %"><Input type="number" step="0.1" value={c.promoCommissionPct} onChange={(e) => setC({ ...c, promoCommissionPct: e.target.value })} /></Field>
          <Field label="Promo days"><Input type="number" value={c.promoDays} onChange={(e) => setC({ ...c, promoDays: e.target.value })} /></Field>
          <Field label="Promote listing (days)"><Input type="number" value={c.promotedDays} onChange={(e) => setC({ ...c, promotedDays: e.target.value })} /></Field>
          <Field label="Subscription plan"><Input value={c.subscriptionPlan} onChange={(e) => setC({ ...c, subscriptionPlan: e.target.value })} /></Field>
          <Field label="Monthly fee ₹"><Input type="number" value={c.subscriptionFee} onChange={(e) => setC({ ...c, subscriptionFee: e.target.value })} /></Field>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Btn size="sm" onClick={() => run(() => api(`admin/shops/${id}/commission`, { method: "PATCH", body: { ...(c.commissionPct !== "" ? { commissionPct: Number(c.commissionPct) } : {}), ...(c.promoCommissionPct !== "" ? { promoCommissionPct: Number(c.promoCommissionPct), promoDays: Number(c.promoDays) } : {}), ...(c.promotedDays !== "" ? { promotedDays: Number(c.promotedDays) } : {}), ...(c.subscriptionPlan ? { subscriptionPlan: c.subscriptionPlan } : {}), ...(c.subscriptionFee !== "" ? { subscriptionFee: Number(c.subscriptionFee) } : {}) } }), "Saved")}>Save</Btn>
          <Btn size="sm" variant="secondary" onClick={() => run(() => api(`admin/shops/${id}/commission`, { method: "PATCH", body: { commissionPct: null, promoCommissionPct: null } }), "Reset to category/global rate")}>Reset commission</Btn>
          <Btn size="sm" variant="secondary" onClick={() => run(() => api(`admin/shops/${id}/commission`, { method: "PATCH", body: { featured: !shop.featured } }))}>{shop.featured ? "Unfeature" : "Feature shop"}</Btn>
          <Btn size="sm" variant="secondary" onClick={() => run(() => api(`admin/shops/${id}/subscription-charge`, { body: {} }), "Subscription recorded in ledger")}>Record monthly subscription</Btn>
        </div>
      </div>
    </Card>
  );
}

function ShopsInner() {
  const [status, setStatus] = useState(useSearchParams().get("status") ?? "");
  const { data, loading, reload } = useApi<{ shops: Shop[] }>(`admin/shops${status ? `?status=${status}` : ""}`);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold">Shops</h1>
      <div className="flex flex-wrap gap-1">{["", "PENDING", "APPROVED", "REJECTED", "SUSPENDED"].map((s) => <button key={s} onClick={() => setStatus(s)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${status === s ? "bg-slate-900 text-white" : "bg-slate-200"}`}>{s || "All"}</button>)}</div>
      {loading ? <Loading /> : <Table head={["Shop", "Owner", "Category", "Status", "Online payments", "Commission", ""]}>
        {data?.shops.map((s) => <tr key={s.id}><td className="font-semibold">{s.name}<div className="text-xs text-slate-500">{s.village}</div></td><td>{s.ownerName}<div className="text-xs text-slate-500">{s.ownerPhone}</div></td><td>{s.categoryName}</td><td><Badge s={s.status} /></td><td><Badge s={s.vendorStatus} /></td><td>{s.commissionPct ? `${s.commissionPct}%` : "default"}</td><td><Btn size="sm" variant="secondary" onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? "Close" : "Manage"}</Btn></td></tr>)}
      </Table>}
      {open && <Panel key={open} id={open} onDone={reload} />}
    </div>
  );
}
export default function AdminShops() { return <Suspense><ShopsInner /></Suspense>; }
