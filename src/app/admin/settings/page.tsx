"use client";
import { useState } from "react";
import Link from "next/link";
import { api, useApi } from "@/lib/client";
import { Alert, Btn, Card, Field, Input, Loading, Table, fmtDate } from "@/components/ui";

type S = { commission_global_pct: number; tax_pct: number; delivery_fee_tiers: { upToKm: number; fee: number }[]; driver_share_pct: number; offer_timeout_seconds: number; dispatch_radii_km: number[]; driver_dues_limit: number; gateway_fee_pct: number; platform_name: string; support_phone: string };
type Cat = { id: string; name: string; icon: string; slug: string; active: boolean; commissionPct: string | null };

const NUM: [keyof S, string, string][] = [
  ["commission_global_pct", "Global platform commission (%)", "Charged on the product subtotal unless a shop/category/promo rate applies"],
  ["tax_pct", "Tax on products (%)", "GST etc. Collected for the shopkeeper"],
  ["driver_share_pct", "Driver share of delivery fee (%)", "The rest is the platform's delivery commission"],
  ["offer_timeout_seconds", "Driver offer acceptance time (seconds)", ""],
  ["driver_dues_limit", "Driver dues limit (₹)", "0 = any unpaid dues block new orders"],
  ["gateway_fee_pct", "Estimated gateway fee (%)", "For net revenue reporting only"],
];

export default function AdminSettings() {
  const st = useApi<{ settings: S }>("admin/settings");
  const cats = useApi<{ categories: Cat[] }>("admin/categories");
  const logs = useApi<{ logs: { id: string; action: string; actorRole: string | null; entity: string | null; entityId: string | null; createdAt: string; meta: unknown }[] }>("admin/audit-logs");
  const [vals, setVals] = useState<Record<string, string>>({});
  const [tiers, setTiers] = useState<string | null>(null);
  const [radii, setRadii] = useState<string | null>(null);
  const [nc, setNc] = useState({ name: "", nameHi: "", icon: "🛒", commissionPct: "" });
  const [msg, setMsg] = useState<{ k: "error" | "success"; t: string } | null>(null);
  const save = async (key: string, value: unknown) => { setMsg(null); try { await api("admin/settings", { method: "PUT", body: { key, value } }); setMsg({ k: "success", t: "Saved" }); await st.reload(); } catch (e) { setMsg({ k: "error", t: (e as Error).message }); } };
  if (st.loading || !st.data) return <Loading />;
  const s = st.data.settings;
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-extrabold">Settings</h1><Link href="/admin/users" className="font-semibold text-emerald-700">User management →</Link></div>
      {msg && <Alert kind={msg.k}>{msg.t}</Alert>}
      <Card className="space-y-3"><h2 className="font-bold">Commission, fees & rules</h2>
        {NUM.map(([k, label, hint]) => (
          <div key={k} className="flex flex-wrap items-end gap-2"><div className="min-w-48 flex-1"><Field label={label} hint={hint}><Input type="number" step="0.1" value={vals[k] ?? String(s[k])} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} /></Field></div>
            <Btn size="sm" disabled={vals[k] === undefined} onClick={() => save(k, Number(vals[k]))}>Save</Btn></div>
        ))}
        <p className="text-xs text-slate-500">Rate precedence on every order: active promo rate → shop-specific rate → category rate → global rate. Rates are locked into each order when it is placed.</p>
      </Card>
      <Card className="space-y-2"><h2 className="font-bold">Delivery fee by distance</h2>
        <p className="text-xs text-slate-500">One tier per line: <code>up to km, fee ₹</code>. Orders beyond the last tier cannot be delivered.</p>
        <textarea className="w-full rounded-xl border p-2 font-mono text-sm" rows={5} value={tiers ?? s.delivery_fee_tiers.map((t) => `${t.upToKm}, ${t.fee}`).join("\n")} onChange={(e) => setTiers(e.target.value)} />
        <Btn size="sm" disabled={tiers === null} onClick={() => save("delivery_fee_tiers", (tiers ?? "").split("\n").filter(Boolean).map((l) => { const [a, b] = l.split(",").map((x) => Number(x.trim())); return { upToKm: a, fee: b }; }))}>Save tiers</Btn>
        <Field label="Driver search radii in km (comma separated, expanding)"><Input value={radii ?? s.dispatch_radii_km.join(", ")} onChange={(e) => setRadii(e.target.value)} /></Field>
        <Btn size="sm" disabled={radii === null} onClick={() => save("dispatch_radii_km", (radii ?? "").split(",").map((x) => Number(x.trim())).filter(Boolean))}>Save radii</Btn>
      </Card>
      <Card className="space-y-3"><h2 className="font-bold">Categories</h2>
        <Table head={["Category", "Commission %", "Active", ""]}>
          {cats.data?.categories.map((c) => <tr key={c.id}><td>{c.icon} {c.name}</td><td>{c.commissionPct ?? "global"}</td><td>{c.active ? "Yes" : "No"}</td>
            <td className="flex gap-1"><Btn size="sm" variant="ghost" onClick={async () => { await api(`admin/categories/${c.id}`, { method: "PATCH", body: { active: !c.active } }); await cats.reload(); }}>{c.active ? "Disable" : "Enable"}</Btn>
              <Btn size="sm" variant="ghost" onClick={async () => { const v = prompt("Category commission % (empty = use global)", c.commissionPct ?? ""); if (v === null) return; await api(`admin/categories/${c.id}`, { method: "PATCH", body: { commissionPct: v === "" ? null : Number(v) } }); await cats.reload(); }}>Set commission</Btn></td></tr>)}
        </Table>
        <div className="grid gap-2 sm:grid-cols-5"><Input placeholder="Name" value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} /><Input placeholder="हिंदी नाम" value={nc.nameHi} onChange={(e) => setNc({ ...nc, nameHi: e.target.value })} /><Input placeholder="Icon" maxLength={4} value={nc.icon} onChange={(e) => setNc({ ...nc, icon: e.target.value })} /><Input placeholder="Commission %" type="number" value={nc.commissionPct} onChange={(e) => setNc({ ...nc, commissionPct: e.target.value })} />
          <Btn disabled={nc.name.length < 2} onClick={async () => { try { await api("admin/categories", { body: { name: nc.name, nameHi: nc.nameHi || undefined, icon: nc.icon, commissionPct: nc.commissionPct === "" ? null : Number(nc.commissionPct) } }); setNc({ name: "", nameHi: "", icon: "🛒", commissionPct: "" }); await cats.reload(); } catch (e) { setMsg({ k: "error", t: (e as Error).message }); } }}>Add category</Btn></div>
      </Card>
      <h2 className="font-bold">Audit log</h2>
      <Table head={["When", "Actor", "Action", "Entity"]}>{logs.data?.logs.map((l) => <tr key={l.id}><td>{fmtDate(l.createdAt)}</td><td>{l.actorRole}</td><td className="font-mono text-xs">{l.action}</td><td className="text-xs">{l.entity} {l.entityId?.slice(0, 8)}</td></tr>)}</Table>
    </div>
  );
}
