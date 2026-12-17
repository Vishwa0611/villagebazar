"use client";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { Alert, Badge, Btn, Card, Empty, Input, Loading, fmtDate, money } from "@/components/ui";

type T = { id: string; type: string; subject: string; message: string; createdAt: string; userName: string | null; userPhone: string; userRole: string; orderId: string | null; settlement: { id: string; amount: string; status: string } | null };

export default function AdminDisputes() {
  const [status, setStatus] = useState("OPEN");
  const { data, loading, reload } = useApi<{ tickets: (T & { resolution?: string })[] }>(`admin/tickets?status=${status}`);
  const [note, setNote] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const resolve = async (id: string, settlementAction?: string, outcome: "RESOLVED" | "REJECTED" = "RESOLVED") => {
    const resolution = note[id];
    if (!resolution || resolution.length < 3) { setErr("Write a resolution note first"); return; }
    setErr("");
    try { await api(`admin/tickets/${id}/resolve`, { body: { resolution, outcome, settlementAction } }); await reload(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold">Support & payment disputes</h1>
      <div className="flex gap-1">{["OPEN", "RESOLVED", "REJECTED"].map((s) => <button key={s} onClick={() => setStatus(s)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${status === s ? "bg-slate-900 text-white" : "bg-slate-200"}`}>{s}</button>)}</div>
      {err && <Alert>{err}</Alert>}
      {loading && <Loading />}
      {data && !data.tickets.length && <Empty icon="✅">Nothing here.</Empty>}
      {data?.tickets.map((t) => (
        <Card key={t.id} className="space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><div className="font-bold">{t.subject}</div><div className="text-xs text-slate-500">{t.userName} ({t.userRole.replace("_", " ")}) · {t.userPhone} · {fmtDate(t.createdAt)}</div></div><Badge s={t.type === "DRIVER_SETTLEMENT_DISPUTE" ? "DISPUTED" : status} /></div>
          <p className="text-sm">{t.message}</p>
          {t.settlement && <div className="rounded-lg bg-amber-50 p-2 text-sm">Disputed settlement: <b>{money(t.settlement.amount)}</b> · status <Badge s={t.settlement.status} /></div>}
          {status !== "OPEN" && t.resolution && <div className="rounded-lg bg-slate-50 p-2 text-sm">Resolution: {t.resolution}</div>}
          {status === "OPEN" && <>
            <Input placeholder="Resolution note (visible to the user, saved in audit log)" value={note[t.id] ?? ""} onChange={(e) => setNote({ ...note, [t.id]: e.target.value })} />
            <div className="flex flex-wrap gap-2">
              {t.settlement ? <>
                <Btn size="sm" onClick={() => resolve(t.id, "CONFIRM_PAID")}>✓ Payment verified in bank statement</Btn>
                <Btn size="sm" variant="secondary" onClick={() => resolve(t.id, "WAIVE")}>Waive dues</Btn>
                <Btn size="sm" variant="danger" onClick={() => resolve(t.id, "REJECT", "REJECTED")}>Reject dispute</Btn>
              </> : <><Btn size="sm" onClick={() => resolve(t.id)}>Mark resolved</Btn><Btn size="sm" variant="danger" onClick={() => resolve(t.id, undefined, "REJECTED")}>Reject</Btn></>}
            </div>
            {t.settlement && <div className="text-xs text-slate-500">Only confirm after checking the real UPI/bank credit. A screenshot alone is not proof.</div>}
          </>}
        </Card>
      ))}
    </div>
  );
}
