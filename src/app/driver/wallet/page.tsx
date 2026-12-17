"use client";
import { useEffect, useState } from "react";
import { api, useApi } from "@/lib/client";
import { Alert, Badge, Btn, Card, Loading, PaymentPanel, Stat, Table, Textarea, fmtDate, money } from "@/components/ui";

type Pay = { id: string; status: string; amount: string; qrImage: string | null; upiIntent: string | null; simulator: boolean; failureReason: string | null };
type W = {
  wallet: { outstandingDues: string; earningsPayable: string; totalEarned: string; totalSettled: string };
  block: { blocked: boolean; reason: string | null };
  transactions: { id: string; type: string; earningAmount: string; duesDelta: string; duesAfter: string; note: string | null; createdAt: string }[];
  settlements: { id: string; amount: string; status: string; receiptNo: string | null; createdAt: string; note: string | null }[];
  cashCollections: { id: string; orderNo: string; totalCollected: string; driverEarning: string; platformDue: string; merchantNet: string; platformDeliveryShare: string; shopCommission: string }[];
  merchantCashToHandOver: { id: string; shopName: string; orderNo: string; amount: string }[];
};

export default function DriverWallet() {
  const w = useApi<W>("driver/wallet", { interval: 15000 });
  const [pay, setPay] = useState<{ settlementId: string; payment: Pay } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [dispute, setDispute] = useState<{ id: string; text: string } | null>(null);
  const st = useApi<{ settlement: { status: string; receiptNo: string | null } }>(pay ? `driver/settlements/${pay.settlementId}` : null, { interval: 3000 });
  const verified = st.data?.settlement.status === "VERIFIED";
  useEffect(() => { if (verified) void w.reload(); }, [verified, w]);
  if (w.loading) return <Loading />;
  if (!w.data) return <Alert>{w.error}</Alert>;
  const d = w.data, dues = Number(d.wallet.outstandingDues);
  async function start() { setBusy(true); setErr(""); try { setPay(await api("driver/settle", { body: {} })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-extrabold">Wallet & settlement</h1>
      <Card className={dues > 0 ? "border-2 border-red-400 bg-red-50" : "border-emerald-300 bg-emerald-50"}>
        <div className="text-sm text-slate-600">Outstanding balance you owe the platform</div>
        <div className="text-4xl font-extrabold">{money(dues)}</div>
        {dues > 0 ? <div className="mt-1 text-sm text-red-700">{d.block.blocked ? `🔒 ${d.block.reason}` : "Pay soon to avoid restriction."}</div> : <div className="mt-1 text-sm text-emerald-700">✅ No dues. You can accept new orders.</div>}
        {dues > 0 && !pay && <Btn size="lg" className="mt-3 w-full" loading={busy} onClick={start}>Pay {money(dues)} via UPI</Btn>}
      </Card>
      {err && <Alert>{err}</Alert>}
      {pay && !verified && <>
        {st.data?.settlement.status === "FAILED" ? <Alert>Payment failed. Start again.</Alert> : <PaymentPanel payment={st.data ? pay.payment : pay.payment} busy={false} onSimulate={async (outcome) => { try { await api("payments/simulate", { body: { paymentId: pay.payment.id, outcome } }); await st.reload(); } catch (e) { setErr((e as Error).message); } }} />}
        <Alert kind="info">Your account unlocks automatically only after the bank/gateway confirms this payment. Screenshots are not accepted.</Alert>
        {st.data?.settlement.status === "FAILED" && <Btn onClick={() => { setPay(null); }}>Try again</Btn>}
      </>}
      {verified && <Alert kind="success">✅ Payment verified. Receipt <b>{st.data?.settlement.receiptNo}</b>. Your account is unlocked. <button className="underline" onClick={() => setPay(null)}>Close</button></Alert>}

      <div className="grid grid-cols-2 gap-2"><Stat label="Total earned" value={money(d.wallet.totalEarned)} /><Stat label="Platform owes you (online orders)" value={money(d.wallet.earningsPayable)} /><Stat label="Total settled" value={money(d.wallet.totalSettled)} /></div>

      {d.merchantCashToHandOver.length > 0 && <Card className="border-amber-300 bg-amber-50"><h2 className="font-bold">🏪 Cash to hand over to shops</h2><p className="mb-2 text-xs">This is the shopkeepers&apos; money, tracked separately from your dues. Give it to the shop at your next pickup.</p>
        {d.merchantCashToHandOver.map((m) => <div key={m.id} className="flex justify-between border-b py-1 text-sm last:border-0"><span>{m.shopName} · #{m.orderNo}</span><b>{money(m.amount)}</b></div>)}</Card>}

      <h2 className="font-bold">Cash collection breakdown (COD)</h2>
      <Table head={["Order", "Collected", "You keep", "Platform due", "Shop cash"]}>
        {d.cashCollections.map((c) => <tr key={c.id}><td>#{c.orderNo}</td><td>{money(c.totalCollected)}</td><td className="font-semibold text-emerald-700">{money(c.driverEarning)}</td><td className="font-semibold text-red-600">{money(c.platformDue)}</td><td>{money(c.merchantNet)}</td></tr>)}
      </Table>

      <h2 className="font-bold">Settlement history & receipts</h2>
      <Table head={["Date", "Amount", "Status", "Receipt", ""]}>
        {d.settlements.map((s) => <tr key={s.id}><td>{fmtDate(s.createdAt)}</td><td>{money(s.amount)}</td><td><Badge s={s.status} /></td><td>{s.receiptNo ?? "–"}</td>
          <td>{["PENDING", "FAILED"].includes(s.status) && <Btn size="sm" variant="ghost" onClick={() => setDispute({ id: s.id, text: "" })}>Dispute</Btn>}</td></tr>)}
      </Table>
      {dispute && <Card className="space-y-2"><h3 className="font-bold">Report a payment problem</h3><p className="text-xs text-slate-600">If you paid but it is not verified, describe it (UPI transaction ID, time). Admin will check the bank record.</p>
        <Textarea rows={3} value={dispute.text} onChange={(e) => setDispute({ ...dispute, text: e.target.value })} />
        <div className="flex gap-2"><Btn disabled={dispute.text.length < 5} onClick={async () => { try { await api("support/tickets", { body: { type: "DRIVER_SETTLEMENT_DISPUTE", subject: "Settlement payment dispute", message: dispute.text, settlementId: dispute.id } }); setDispute(null); await w.reload(); } catch (e) { setErr((e as Error).message); } }}>Submit</Btn><Btn variant="ghost" onClick={() => setDispute(null)}>Cancel</Btn></div></Card>}

      <h2 className="font-bold">Transactions</h2>
      <Table head={["Date", "Type", "Earning", "Dues change", "Dues after"]}>
        {d.transactions.map((t) => <tr key={t.id}><td>{fmtDate(t.createdAt)}</td><td>{t.type.replace(/_/g, " ")}<div className="text-xs text-slate-500">{t.note}</div></td><td>{Number(t.earningAmount) ? money(t.earningAmount) : "–"}</td><td className={Number(t.duesDelta) > 0 ? "text-red-600" : "text-emerald-700"}>{Number(t.duesDelta) ? `${Number(t.duesDelta) > 0 ? "+" : "−"}${money(Math.abs(Number(t.duesDelta)))}` : "–"}</td><td>{money(t.duesAfter)}</td></tr>)}
      </Table>
    </div>
  );
}
